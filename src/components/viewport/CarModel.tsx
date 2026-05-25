/**
 * CarModel.tsx — Full car 3D model rendered in React Three Fiber.
 *
 * Coordinate system: SAE → THREE.js Y-up
 *   THREE.x = SAE.x  (forward)
 *   THREE.y = SAE.z  (up)
 *   THREE.z = -SAE.y (right in THREE = left in SAE)
 *
 * Steering model:
 *   – Rack translates ±rackMm along SAE Y (THREE Z = -SAE Y)
 *   – Each tri (inner tie-rod end) moves with the rack
 *   – Wheel-side points (ubj, tro, wc) rotate about the kingpin axis
 *     by the per-corner steer angle fetched from solver metrics (Ackermann)
 */

import { useMemo, useCallback } from 'react'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { useSuspensionStore } from '@/stores/suspensionStore'
import type { HardpointData, Vec3 } from '@/lib/types'

// ---------------------------------------------------------------------------
// Coordinate helpers
// ---------------------------------------------------------------------------

function sae2three(pt: Vec3 | [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(pt[0], pt[2], -pt[1])
}
function sae2threeArr(pt: [number, number, number]): [number, number, number] {
  return [pt[0], pt[2], -pt[1]]
}

/** Clamp a THREE.Vector3 so it never renders below the ground plane (y ≥ 0). */
function clampAboveGround(pt: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(pt.x, Math.max(0, pt.y), pt.z)
}

/**
 * Apply body motion to a CHASSIS-SIDE hardpoint (SAE coordinates).
 * Heave shifts Z up; roll rotates around SAE X axis; pitch rotates around SAE Y.
 * The pivot is at (axleX, 0, 0) — the axle's ground contact line.
 */
function applyBodyMotion(
  ptSAE: [number, number, number],
  bm: { heave_mm: number; roll_deg: number; pitch_deg: number },
  axleXSAE: number,
): [number, number, number] {
  let [x, y, z] = ptSAE

  // Heave: translate chassis up in Z
  z += bm.heave_mm

  // Roll: rotate Y-Z plane around SAE X axis (body rolls laterally)
  if (bm.roll_deg !== 0) {
    const r = (bm.roll_deg * Math.PI) / 180
    const cosR = Math.cos(r), sinR = Math.sin(r)
    const ny = y * cosR - z * sinR
    const nz = y * sinR + z * cosR
    y = ny; z = nz
  }

  // Pitch: rotate X-Z plane around SAE Y axis, centered at axle X position
  if (bm.pitch_deg !== 0) {
    const p = (bm.pitch_deg * Math.PI) / 180
    const cosP = Math.cos(p), sinP = Math.sin(p)
    const relX = x - axleXSAE
    const nRelX = relX * cosP + z * sinP
    const nz    = -relX * sinP + z * cosP
    x = nRelX + axleXSAE
    z = nz
  }

  return [x, y, z]
}

// ---------------------------------------------------------------------------
// IK solver helpers
// ---------------------------------------------------------------------------

/** Squared Euclidean distance between two SAE points */
function dist2(a: [number,number,number], b: [number,number,number]): number {
  return (a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2
}

/** Dot product of two 3-element arrays */
function dot3(a: number[], b: number[]): number {
  return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
}

/**
 * Solve 6×6 linear system J·Δx = f using Gauss-Jordan elimination.
 * Returns null if the system is singular.
 */
function mat6Solve(J: number[][], f: number[]): number[] | null {
  const n = 6
  // Build augmented matrix [J | f]
  const A = J.map((row, i) => [...row, f[i]])
  for (let col = 0; col < n; col++) {
    // Partial pivot
    let maxRow = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row
    }
    ;[A[col], A[maxRow]] = [A[maxRow], A[col]]
    if (Math.abs(A[col][col]) < 1e-12) return null
    // Eliminate all other rows
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = A[row][col] / A[col][col]
      for (let k = col; k <= n; k++) A[row][k] -= factor * A[col][k]
    }
  }
  return A.map((row, i) => row[n] / row[i])
}

/**
 * Newton-Raphson IK: find LBJ and UBJ positions such that all four A-arm
 * lengths AND the upright length are preserved after the chassis moves.
 *
 * 6 variables : [lbj_x, lbj_y, lbj_z, ubj_x, ubj_y, ubj_z]
 * 6 constraints:
 *   f0: dist²(LAF_moved, LBJ) = L_laf_lbj²
 *   f1: dist²(LAR_moved, LBJ) = L_lar_lbj²
 *   f2: dist²(UAF_moved, UBJ) = L_uaf_ubj²
 *   f3: dist²(UAR_moved, UBJ) = L_uar_ubj²
 *   f4: dist²(LBJ, UBJ)      = L_spindle²
 *   f5: LBJ_z = LBJ_nom_z    (wheel stays on ground — pins the 1 remaining DOF)
 *
 * Returns solved {lbj, ubj, tro, wc} (TRO and WC follow by rigid upright transform).
 */
function solveBodyMotionIK(
  hp: HardpointData,
  bm: { heave_mm: number; roll_deg: number; pitch_deg: number },
  axleXSAE: number,
): {
  lbj: [number,number,number]
  ubj: [number,number,number]
  tro: [number,number,number]
  wc:  [number,number,number]
} {
  // If no body motion, return nominal positions immediately
  if (bm.heave_mm === 0 && bm.roll_deg === 0 && bm.pitch_deg === 0) {
    return {
      lbj: hp.lbj as [number,number,number],
      ubj: hp.ubj as [number,number,number],
      tro: hp.tro as [number,number,number],
      wc:  hp.wc  as [number,number,number],
    }
  }

  const nomLBJ = hp.lbj as [number,number,number]
  const nomUBJ = hp.ubj as [number,number,number]
  const nomTRO = hp.tro as [number,number,number]
  const nomWC  = hp.wc  as [number,number,number]

  // Moved chassis-side points
  const lafM = applyBodyMotion(hp.laf as [number,number,number], bm, axleXSAE)
  const larM = applyBodyMotion(hp.lar as [number,number,number], bm, axleXSAE)
  const uafM = applyBodyMotion(hp.uaf as [number,number,number], bm, axleXSAE)
  const uarM = applyBodyMotion(hp.uar as [number,number,number], bm, axleXSAE)

  // Nominal squared lengths (constraint targets)
  const L1sq = dist2(hp.laf as [number,number,number], nomLBJ)
  const L2sq = dist2(hp.lar as [number,number,number], nomLBJ)
  const L3sq = dist2(hp.uaf as [number,number,number], nomUBJ)
  const L4sq = dist2(hp.uar as [number,number,number], nomUBJ)
  const L5sq = dist2(nomLBJ, nomUBJ)
  const lbjZTarget = nomLBJ[2]   // wheel stays at ground height

  // Newton-Raphson starting from nominal wheel-side positions
  let lbj: [number,number,number] = [...nomLBJ]
  let ubj: [number,number,number] = [...nomUBJ]

  for (let iter = 0; iter < 60; iter++) {
    const dlaf = [lbj[0]-lafM[0], lbj[1]-lafM[1], lbj[2]-lafM[2]]
    const dlar = [lbj[0]-larM[0], lbj[1]-larM[1], lbj[2]-larM[2]]
    const duaf = [ubj[0]-uafM[0], ubj[1]-uafM[1], ubj[2]-uafM[2]]
    const duar = [ubj[0]-uarM[0], ubj[1]-uarM[1], ubj[2]-uarM[2]]
    const dlu  = [lbj[0]-ubj[0],  lbj[1]-ubj[1],  lbj[2]-ubj[2]]

    const f = [
      dot3(dlaf, dlaf) - L1sq,
      dot3(dlar, dlar) - L2sq,
      dot3(duaf, duaf) - L3sq,
      dot3(duar, duar) - L4sq,
      dot3(dlu,  dlu)  - L5sq,
      lbj[2] - lbjZTarget,
    ]

    const err = Math.sqrt(f.reduce((s, v) => s + v * v, 0))
    if (err < 1e-4) break

    const J: number[][] = [
      [2*dlaf[0], 2*dlaf[1], 2*dlaf[2],  0,          0,          0         ],
      [2*dlar[0], 2*dlar[1], 2*dlar[2],  0,          0,          0         ],
      [0,          0,          0,         2*duaf[0], 2*duaf[1], 2*duaf[2]  ],
      [0,          0,          0,         2*duar[0], 2*duar[1], 2*duar[2]  ],
      [2*dlu[0],  2*dlu[1],  2*dlu[2],  -2*dlu[0], -2*dlu[1], -2*dlu[2]  ],
      [0,          0,          1,          0,          0,          0         ],
    ]

    const dx = mat6Solve(J, f)
    if (!dx) break   // singular — keep current estimate

    lbj = [lbj[0] - dx[0], lbj[1] - dx[1], lbj[2] - dx[2]]
    ubj = [ubj[0] - dx[3], ubj[1] - dx[4], ubj[2] - dx[5]]
  }

  // Derive TRO and WC by rigid upright transform:
  // Rotate the nominal offsets (relative to LBJ) by the change in KP axis orientation.
  const nomKP = (() => {
    const dx = nomUBJ[0]-nomLBJ[0], dy = nomUBJ[1]-nomLBJ[1], dz = nomUBJ[2]-nomLBJ[2]
    const len = Math.sqrt(dx*dx+dy*dy+dz*dz) || 1
    return [dx/len, dy/len, dz/len] as [number,number,number]
  })()
  const newKP = (() => {
    const dx = ubj[0]-lbj[0], dy = ubj[1]-lbj[1], dz = ubj[2]-lbj[2]
    const len = Math.sqrt(dx*dx+dy*dy+dz*dz) || 1
    return [dx/len, dy/len, dz/len] as [number,number,number]
  })()

  // Quaternion from nomKP → newKP
  const cross = [
    nomKP[1]*newKP[2] - nomKP[2]*newKP[1],
    nomKP[2]*newKP[0] - nomKP[0]*newKP[2],
    nomKP[0]*newKP[1] - nomKP[1]*newKP[0],
  ]
  const cosA = nomKP[0]*newKP[0] + nomKP[1]*newKP[1] + nomKP[2]*newKP[2]
  const sinA = Math.sqrt(cross[0]**2 + cross[1]**2 + cross[2]**2)
  const angle = Math.atan2(sinA, cosA)

  function rotateVec(v: [number,number,number], axis: number[], ang: number): [number,number,number] {
    if (ang < 1e-9) return v
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c
    const [ax, ay, az] = axis
    return [
      v[0]*(t*ax*ax+c)    + v[1]*(t*ax*ay-s*az) + v[2]*(t*ax*az+s*ay),
      v[0]*(t*ax*ay+s*az) + v[1]*(t*ay*ay+c)    + v[2]*(t*ay*az-s*ax),
      v[0]*(t*ax*az-s*ay) + v[1]*(t*ay*az+s*ax) + v[2]*(t*az*az+c),
    ]
  }

  const axisLen = sinA || 1
  const rotAxis = [cross[0]/axisLen, cross[1]/axisLen, cross[2]/axisLen]

  const troRel = [nomTRO[0]-nomLBJ[0], nomTRO[1]-nomLBJ[1], nomTRO[2]-nomLBJ[2]] as [number,number,number]
  const wcRel  = [nomWC[0] -nomLBJ[0], nomWC[1] -nomLBJ[1], nomWC[2] -nomLBJ[2]] as [number,number,number]

  const troRelNew = rotateVec(troRel, rotAxis, angle)
  const wcRelNew  = rotateVec(wcRel,  rotAxis, angle)

  const tro: [number,number,number] = [lbj[0]+troRelNew[0], lbj[1]+troRelNew[1], lbj[2]+troRelNew[2]]
  const wc:  [number,number,number] = [lbj[0]+wcRelNew[0],  lbj[1]+wcRelNew[1],  lbj[2]+wcRelNew[2]]

  return { lbj, ubj, tro, wc }
}

// ---------------------------------------------------------------------------
// Tube between two 3D points (cylinder aligned between start–end)
// ---------------------------------------------------------------------------
function Tube({
  start, end, radius = 8, color = '#eab308', opacity = 1,
}: {
  start: THREE.Vector3; end: THREE.Vector3
  radius?: number; color?: string; opacity?: number
}) {
  const dir = end.clone().sub(start)
  const len = dir.length()
  if (len < 0.1) return null
  const mid  = start.clone().add(end).multiplyScalar(0.5)
  const quat = new THREE.Quaternion()
  quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
  return (
    <mesh position={mid} quaternion={quat}>
      <cylinderGeometry args={[radius, radius, len, 8, 1]} />
      <meshStandardMaterial color={color} roughness={0.5} metalness={0.3}
        transparent={opacity < 1} opacity={opacity} />
    </mesh>
  )
}

// ---------------------------------------------------------------------------
// Flat triangle for the upright / knuckle plate
// ---------------------------------------------------------------------------
function TriPlate({
  a, b, c, color = '#6d28d9', opacity = 0.75,
}: {
  a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3
  color?: string; opacity?: number
}) {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const verts = new Float32Array([
      a.x, a.y, a.z,  b.x, b.y, b.z,  c.x, c.y, c.z,  // front face
      a.x, a.y, a.z,  c.x, c.y, c.z,  b.x, b.y, b.z,  // back face
    ])
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3))
    geo.computeVertexNormals()
    return geo
  }, [a, b, c])

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color={color} roughness={0.4} metalness={0.5}
        transparent opacity={opacity} side={THREE.DoubleSide}
      />
    </mesh>
  )
}

// ---------------------------------------------------------------------------
// Joint sphere (clickable, highlights in sidebar)
// ---------------------------------------------------------------------------
function Joint({
  position, jointKey, side, axle, radius = 14, locked = false,
}: {
  position: THREE.Vector3; jointKey: string
  side: 'left' | 'right'; axle: 'front' | 'rear'
  radius?: number; locked?: boolean
}) {
  const setSelectedJoint = useSuspensionStore((s) => s.setSelectedJoint)
  const selectedJoint    = useSuspensionStore((s) => s.selectedJoint)
  const isSelected = selectedJoint?.joint === jointKey &&
                     selectedJoint?.side  === side     &&
                     selectedJoint?.axle  === axle

  const handleClick = useCallback((e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    setSelectedJoint(isSelected ? null : { axle, side, joint: jointKey as keyof HardpointData })
  }, [isSelected, axle, side, jointKey, setSelectedJoint])

  const color = locked ? '#f59e0b' : isSelected ? '#a855f7' : '#1e1b4b'
  const r = isSelected ? radius * 1.4 : radius

  return (
    <mesh position={position} onClick={handleClick as never}>
      <sphereGeometry args={[r, 16, 16]} />
      <meshStandardMaterial color={color} roughness={0.3} metalness={0.6}
        emissive={isSelected ? '#7c3aed' : locked ? '#92400e' : '#000'}
        emissiveIntensity={isSelected ? 0.5 : 0}
      />
      {isSelected && (
        <mesh>
          <torusGeometry args={[r * 1.7, 2.5, 8, 32]} />
          <meshStandardMaterial color="#a855f7" emissive="#7c3aed" emissiveIntensity={0.7} />
        </mesh>
      )}
    </mesh>
  )
}

// ---------------------------------------------------------------------------
// Wheel assembly
//
// showInternals = false  →  clean visible tire only (no hub/spokes/outer disc)
// showInternals = true   →  full rim detail
// Interior is always capped with a dark disc so it looks solid.
// ---------------------------------------------------------------------------
function WheelAssembly({
  wheelCenterWorld, spinAxis,
  tireRadius, sectionWidth, rimDiameter,
  tireColor = '#1e1b4b', rimColor = '#8b5cf6',
  showInternals = false,
}: {
  wheelCenterWorld: THREE.Vector3
  spinAxis:         THREE.Vector3
  tireRadius:       number
  sectionWidth:     number
  rimDiameter:      number
  tireColor?:       string
  rimColor?:        string
  showInternals?:   boolean
}) {
  const rimRadius = rimDiameter / 2
  const treadW    = sectionWidth * 0.75

  const quat = useMemo(() => {
    const q = new THREE.Quaternion()
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spinAxis.clone().normalize())
    return q
  }, [spinAxis])

  const spokeCount = 5
  const spokeW     = rimRadius * 0.055

  return (
    <group position={wheelCenterWorld} quaternion={quat}>

      {/* ── Tread band ── */}
      <mesh>
        <cylinderGeometry args={[tireRadius, tireRadius, treadW, 48, 1, true]} />
        <meshStandardMaterial color={tireColor} roughness={0.92} metalness={0.02} side={THREE.FrontSide} />
      </mesh>

      {/* ── Sidewalls (rubber ring discs both sides) ── */}
      {[-1, 1].map((sign) => (
        <mesh key={sign} rotation={[-Math.PI / 2, 0, 0]} position={[0, sign * treadW * 0.5, 0]}>
          <ringGeometry args={[rimRadius, tireRadius, 40]} />
          <meshStandardMaterial color={tireColor} roughness={0.88} metalness={0.02} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* ── Rim barrel ── */}
      <mesh>
        <cylinderGeometry args={[rimRadius, rimRadius, sectionWidth * 0.82, 32, 1, true]} />
        <meshStandardMaterial color={rimColor} roughness={0.25} metalness={0.88} side={THREE.FrontSide} />
      </mesh>

      {/* ── Inboard backing cap — only shown when internals visible ── */}
      {showInternals && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -sectionWidth * 0.41, 0]}>
          <circleGeometry args={[rimRadius * 0.98, 32]} />
          <meshStandardMaterial color="#0f0a1e" roughness={0.6} metalness={0.1} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* ── Outboard rim face disc — only shown when internals visible ── */}
      {showInternals && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, sectionWidth * 0.41, 0]}>
          <ringGeometry args={[rimRadius * 0.17, rimRadius, 32]} />
          <meshStandardMaterial color={rimColor} roughness={0.2} metalness={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* ── Rim internals: spokes + hub (toggle) ── */}
      {showInternals && (
        <>
          {Array.from({ length: spokeCount }).map((_, i) => {
            const angle  = (i * 2 * Math.PI) / spokeCount + Math.PI / 2
            const hubR   = rimRadius * 0.18
            const outerR = rimRadius * 0.88
            const s = new THREE.Vector3(Math.cos(angle) * hubR,  0, Math.sin(angle) * hubR)
            const e = new THREE.Vector3(Math.cos(angle) * outerR, 0, Math.sin(angle) * outerR)
            return <Tube key={i} start={s} end={e} radius={spokeW} color={rimColor} />
          })}
          <mesh>
            <cylinderGeometry args={[rimRadius * 0.17, rimRadius * 0.17, sectionWidth * 0.82, 16]} />
            <meshStandardMaterial color="#2e1065" roughness={0.3} metalness={0.95} />
          </mesh>
        </>
      )}

    </group>
  )
}

// ---------------------------------------------------------------------------
// Single corner geometry
// ---------------------------------------------------------------------------
function CornerGeometry({
  hp, side, axle, steerDeg = 0, rackMm = 0, colors, showInternals, bodyMotionProp, axleXSAE = 0,
}: {
  hp:             HardpointData
  side:           'left' | 'right'
  axle:           'front' | 'rear'
  steerDeg?:      number
  rackMm?:        number
  colors:         { lower_arm: string; upper_arm: string; tierod: string; upright: string }
  showInternals:  boolean
  bodyMotionProp: { heave_mm: number; roll_deg: number; pitch_deg: number }
  axleXSAE?:      number
}) {
  const lockedJoints = useSuspensionStore(
    (s) => s.lockedJoints[`${axle}_${side}` as keyof typeof s.lockedJoints]
  )
  const wheelCfg  = useSuspensionStore((s) => s.wheels[axle][side])
  const viewport  = useSuspensionStore((s) => s.viewport)
  const metrics   = useSuspensionStore((s) => axle === 'front' ? s.metrics.front : s.metrics.rear)

  // Use tire_diameter from wheel config (live update when user changes it)
  const tireRadius = wheelCfg.tire_diameter_mm / 2

  // ── Chassis-side fixed points — transformed by body motion ──
  const bm = bodyMotionProp
  const uaf = sae2three(applyBodyMotion(hp.uaf as Vec3, bm, axleXSAE))
  const uar = sae2three(applyBodyMotion(hp.uar as Vec3, bm, axleXSAE))
  const laf = sae2three(applyBodyMotion(hp.laf as Vec3, bm, axleXSAE))
  const lar = sae2three(applyBodyMotion(hp.lar as Vec3, bm, axleXSAE))

  // ── Inner tie-rod end: chassis-side, moves with rack AND body motion ──
  const triBaseWithRack: Vec3 = [hp.tri[0], (hp.tri as Vec3)[1] + rackMm, (hp.tri as Vec3)[2]]
  const triSAE = applyBodyMotion(triBaseWithRack, bm, axleXSAE)
  const tri    = sae2three(triSAE)

  // ── IK-solved wheel-side points — A-arm lengths preserved during body motion ──
  const ikResult = useMemo(
    () => solveBodyMotionIK(hp, bm, axleXSAE),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      hp.laf[0], hp.laf[1], hp.laf[2],
      hp.lar[0], hp.lar[1], hp.lar[2],
      hp.uaf[0], hp.uaf[1], hp.uaf[2],
      hp.uar[0], hp.uar[1], hp.uar[2],
      hp.lbj[0], hp.lbj[1], hp.lbj[2],
      hp.ubj[0], hp.ubj[1], hp.ubj[2],
      hp.tro[0], hp.tro[1], hp.tro[2],
      hp.wc[0],  hp.wc[1],  hp.wc[2],
      bm.heave_mm, bm.roll_deg, bm.pitch_deg,
      axleXSAE,
    ]
  )

  const lbj0 = sae2three(ikResult.lbj)
  const ubj0 = sae2three(ikResult.ubj)
  const tro0 = sae2three(ikResult.tro)
  const wc0  = sae2three(ikResult.wc)

  // ── Kingpin axis ──
  const kpDir = useMemo(
    () => ubj0.clone().sub(lbj0).normalize(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lbj0.x, lbj0.y, lbj0.z, ubj0.x, ubj0.y, ubj0.z],
  )

  const steerRad  = (steerDeg * Math.PI) / 180
  const steerQuat = useMemo(() => {
    const q = new THREE.Quaternion()
    q.setFromAxisAngle(kpDir, steerRad)
    return q
  }, [kpDir, steerRad])

  const rotKP = useCallback(
    (pt: THREE.Vector3) => pt.clone().sub(lbj0).applyQuaternion(steerQuat).add(lbj0),
    [lbj0, steerQuat],
  )

  const ubj = rotKP(ubj0)
  const tro = rotKP(tro0)
  const wc  = rotKP(wc0)

  // ── Spin axis: lateral outboard + camber + steer ──
  const baseSpinAxis = new THREE.Vector3(0, 0, side === 'left' ? -1 : 1)
  const spinAxis = useMemo(() => {
    const camberRad  = (wheelCfg.static_camber_deg * Math.PI) / 180
    const camberSign = side === 'left' ? 1 : -1
    const camberQ    = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      camberSign * camberRad,
    )
    let axis = baseSpinAxis.clone().applyQuaternion(camberQ)
    if (Math.abs(steerRad) >= 1e-6) axis = axis.applyQuaternion(steerQuat)
    return axis.normalize()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steerQuat, side, wheelCfg.static_camber_deg, steerRad])

  const kpMid = lbj0.clone().add(ubj).multiplyScalar(0.5)

  // ── Contact patch position ──
  // Use solver metrics if available, otherwise compute from wheel center
  const cpSAE = metrics
    ? (side === 'left' ? metrics.left.contact_patch : metrics.right.contact_patch)
    : null
  const cpPos = cpSAE
    ? sae2three(cpSAE as Vec3)
    : new THREE.Vector3(wc.x, 0, wc.z)

  return (
    <group>
      {/* ── Upper A-arm ── */}
      <Tube start={uaf} end={ubj} color={colors.upper_arm} radius={6} />
      <Tube start={uar} end={ubj} color={colors.upper_arm} radius={6} />
      <Tube start={uaf} end={uar} color="#c4b5fd" radius={3} opacity={0.6} />

      {/* ── Lower A-arm ── */}
      <Tube start={laf} end={lbj0} color={colors.lower_arm} radius={7} />
      <Tube start={lar} end={lbj0} color={colors.lower_arm} radius={7} />
      <Tube start={laf} end={lar} color="#c4b5fd" radius={3} opacity={0.6} />

      {/* ── Upright / knuckle (LBJ, UBJ, TRO triangle) ── */}
      <TriPlate a={lbj0} b={ubj} c={tro} color={colors.upright} opacity={0.80} />

      {/* ── Spindle (KP midpoint → wheel centre) ── */}
      <Tube start={kpMid} end={wc} color="#7c3aed" radius={8} />

      {/* ── Tie rod ── */}
      <Tube start={tri} end={tro} color={colors.tierod} radius={5} />

      {/* ── Joints ── */}
      {([
        { key: 'uaf', pos: uaf  },
        { key: 'uar', pos: uar  },
        { key: 'ubj', pos: ubj  },
        { key: 'laf', pos: laf  },
        { key: 'lar', pos: lar  },
        { key: 'lbj', pos: lbj0 },
        { key: 'tri', pos: tri  },
        { key: 'tro', pos: tro  },
        { key: 'wc',  pos: wc   },
      ] as const).map(({ key, pos }) => (
        <Joint
          key={key}
          position={pos as THREE.Vector3}
          jointKey={key}
          side={side}
          axle={axle}
          locked={lockedJoints.includes(key)}
        />
      ))}

      {/* ── Wheel assembly ── */}
      <WheelAssembly
        wheelCenterWorld={wc}
        spinAxis={spinAxis}
        tireRadius={tireRadius}
        sectionWidth={wheelCfg.tire_width_mm}
        rimDiameter={wheelCfg.rim_diameter_mm}
        tireColor={wheelCfg.color}
        rimColor="#8b5cf6"
        showInternals={showInternals}
      />

      {/* ── Contact patch ── */}
      {viewport.showContactPatch && (
        <group position={cpPos}>
          {/* Ellipse via scaled unit circle: X = lateral width, Y = longitudinal depth */}
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[wheelCfg.tread_width_mm * 0.5, wheelCfg.tread_width_mm * 0.35, 1]}
          >
            <circleGeometry args={[1, 32]} />
            <meshStandardMaterial
              color="#f59e0b"
              emissive="#d97706"
              emissiveIntensity={0.3}
              transparent opacity={0.55}
              depthWrite={false}
            />
          </mesh>
          {/* Contact patch ring border */}
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[
              wheelCfg.tread_width_mm * 0.45,
              wheelCfg.tread_width_mm * 0.5,
              32,
            ]} />
            <meshStandardMaterial color="#b45309" transparent opacity={0.7} depthWrite={false} />
          </mesh>
        </group>
      )}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Axle geometry — reads per-corner Ackermann steer angles from metrics
// ---------------------------------------------------------------------------
function AxleGeometry({ axle }: { axle: 'front' | 'rear' }) {
  const hardpoints    = useSuspensionStore((s) => s.hardpoints)
  const metrics       = useSuspensionStore((s) => axle === 'front' ? s.metrics.front : s.metrics.rear)
  const viewport      = useSuspensionStore((s) => s.viewport)
  const colors        = useSuspensionStore((s) => s.colors[axle])
  const steerAngleDeg = useSuspensionStore((s) => s.steerAngleDeg)
  const rackRatio     = useSuspensionStore((s) => s.steeringRackRatio)
  const units         = useSuspensionStore((s) => s.units)

  const lhp = axle === 'front' ? hardpoints.front_left  : hardpoints.rear_left
  const rhp = axle === 'front' ? hardpoints.front_right : hardpoints.rear_right

  const rackMm = axle === 'front' ? steerAngleDeg * rackRatio : 0

  const approxWheelAngle = (steerAngleDeg / 180) * 30
  const leftSteerDeg  = metrics?.left.steer_angle_deg   ?? approxWheelAngle
  const rightSteerDeg = -(metrics?.right.steer_angle_deg ?? approxWheelAngle)

  // Roll centre — clamp above ground
  const rcPoint  = metrics ? clampAboveGround(sae2three(metrics.roll_center_point as Vec3)) : null
  const licPoint = metrics ? clampAboveGround(sae2three(metrics.left.instant_center  as Vec3)) : null
  const ricPoint = metrics ? clampAboveGround(sae2three(metrics.right.instant_center as Vec3)) : null

  const rcSAE  = metrics?.roll_center_point   as Vec3 | undefined
  const licSAE = metrics?.left.instant_center  as Vec3 | undefined
  const ricSAE = metrics?.right.instant_center as Vec3 | undefined

  const fmtL = (mm: number) =>
    units === 'in' ? `${(mm / 25.4).toFixed(2)}"` : `${mm.toFixed(0)} mm`

  const bodyMotion = useSuspensionStore((s) => s.bodyMotion)
  // For rear axle, the hardpoints are in rear-axle-local X (0-based relative to rear axle group).
  // The group offset is applied externally, so axleXSAE=0 for both.
  const axleXSAE = 0

  // Rack tube endpoints also move with chassis motion
  const rackLSAE: Vec3 = applyBodyMotion([lhp.tri[0], (lhp.tri as Vec3)[1] + rackMm, (lhp.tri as Vec3)[2]], bodyMotion, axleXSAE)
  const rackRSAE: Vec3 = applyBodyMotion([rhp.tri[0], (rhp.tri as Vec3)[1] + rackMm, (rhp.tri as Vec3)[2]], bodyMotion, axleXSAE)
  const rackL = sae2three(rackLSAE)
  const rackR = sae2three(rackRSAE)

  return (
    <group>
      <CornerGeometry
        hp={lhp} side="left"  axle={axle}
        steerDeg={leftSteerDeg}  rackMm={rackMm} colors={colors}
        showInternals={viewport.showWheelInternals}
        bodyMotionProp={bodyMotion} axleXSAE={axleXSAE}
      />
      <CornerGeometry
        hp={rhp} side="right" axle={axle}
        steerDeg={rightSteerDeg} rackMm={rackMm} colors={colors}
        showInternals={viewport.showWheelInternals}
        bodyMotionProp={bodyMotion} axleXSAE={axleXSAE}
      />

      {/* Chassis cross-members */}
      <Tube start={sae2three(lhp.laf as Vec3)} end={sae2three(rhp.laf as Vec3)} color="#e0d9ff" radius={5} opacity={0.45} />
      <Tube start={sae2three(lhp.lar as Vec3)} end={sae2three(rhp.lar as Vec3)} color="#e0d9ff" radius={5} opacity={0.45} />

      {/* Steering rack tube */}
      {axle === 'front' && (
        <Tube start={rackL} end={rackR} color="#64748b" radius={8} />
      )}

      {/* Roll center */}
      {viewport.showRollCenter && rcPoint && (
        <group>
          <mesh position={rcPoint}>
            <sphereGeometry args={[18, 16, 16]} />
            <meshStandardMaterial color="#ec4899" emissive="#ec4899" emissiveIntensity={0.5} transparent opacity={0.85} />
          </mesh>
          <Html position={rcPoint}>
            <div className="text-[9px] font-semibold text-pink-600 bg-white/90 px-1.5 py-0.5 rounded-md border border-pink-200 whitespace-nowrap pointer-events-none shadow-sm leading-tight ml-3">
              <div>RC  {rcSAE ? fmtL(rcSAE[2]) : '—'}</div>
              <div className="text-pink-400 font-normal">Y={rcSAE ? fmtL(rcSAE[1]) : '—'}</div>
            </div>
          </Html>
        </group>
      )}

      {/* Instant centers */}
      {viewport.showInstantCenter && licPoint && (
        <group>
          <mesh position={licPoint}>
            <sphereGeometry args={[12, 12, 12]} />
            <meshStandardMaterial color="#06b6d4" emissive="#0891b2" emissiveIntensity={0.5} transparent opacity={0.75} />
          </mesh>
          <Html position={licPoint}>
            <div className="text-[9px] font-semibold text-cyan-600 bg-white/90 px-1.5 py-0.5 rounded-md border border-cyan-200 whitespace-nowrap pointer-events-none shadow-sm leading-tight ml-2">
              <div>IC-L  Z={licSAE ? fmtL(licSAE[2]) : '—'}</div>
              <div className="text-cyan-400 font-normal">Y={licSAE ? fmtL(licSAE[1]) : '—'}</div>
            </div>
          </Html>
        </group>
      )}
      {viewport.showInstantCenter && ricPoint && (
        <group>
          <mesh position={ricPoint}>
            <sphereGeometry args={[12, 12, 12]} />
            <meshStandardMaterial color="#06b6d4" emissive="#0891b2" emissiveIntensity={0.5} transparent opacity={0.75} />
          </mesh>
          <Html position={ricPoint}>
            <div className="text-[9px] font-semibold text-cyan-600 bg-white/90 px-1.5 py-0.5 rounded-md border border-cyan-200 whitespace-nowrap pointer-events-none shadow-sm leading-tight ml-2">
              <div>IC-R  Z={ricSAE ? fmtL(ricSAE[2]) : '—'}</div>
              <div className="text-cyan-400 font-normal">Y={ricSAE ? fmtL(ricSAE[1]) : '—'}</div>
            </div>
          </Html>
        </group>
      )}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Chassis frame
// ---------------------------------------------------------------------------
function ChassisFrame() {
  const wb     = useSuspensionStore((s) => s.setup.wheelbase_mm)
  const railY  = 230
  const railHW = 100

  return (
    <group>
      {[[-railHW], [railHW]].map(([zOff]) => (
        <mesh key={zOff} position={[wb / 2, railY, zOff!]}>
          <boxGeometry args={[wb, 22, 22]} />
          <meshStandardMaterial color="#ddd6fe" roughness={0.6} metalness={0.3} transparent opacity={0.55} />
        </mesh>
      ))}
      {[[0, 0], [wb, 0]].map(([xPos]) => (
        <mesh key={xPos} position={[xPos!, railY, 0]}>
          <boxGeometry args={[22, 22, railHW * 2]} />
          <meshStandardMaterial color="#c4b5fd" roughness={0.5} metalness={0.3} transparent opacity={0.45} />
        </mesh>
      ))}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Full car model
// ---------------------------------------------------------------------------
export function CarModel() {
  const wb          = useSuspensionStore((s) => s.setup.wheelbase_mm)
  const cgH         = useSuspensionStore((s) => s.setup.cg_height_mm)
  const cgXOff      = useSuspensionStore((s) => s.setup.cg_x_offset_mm ?? 0)
  const cgYOff      = useSuspensionStore((s) => s.setup.cg_y_offset_mm ?? 0)
  const viewport    = useSuspensionStore((s) => s.viewport)
  const bodyMotion  = useSuspensionStore((s) => s.bodyMotion)
  const isolateAxle = useSuspensionStore((s) => s.isolateAxle)
  const setActiveTab    = useSuspensionStore((s) => s.setActiveTab)
  const setCGHighlighted = useSuspensionStore((s) => s.setCGHighlighted)

  // CG position in SAE: x = wb/2 + xOffset, y = yOffset (lateral), z = cgHeight
  const cgPosSAE: [number, number, number] = [wb / 2 + cgXOff, cgYOff, cgH]
  const cgPosThree = sae2threeArr(cgPosSAE)

  // Body motion: heave → THREE Y; roll → THREE X axis; pitch → THREE Z axis
  const bodyHeaveY = bodyMotion.heave_mm
  const bodyRollRad  = (bodyMotion.roll_deg  * Math.PI) / 180
  const bodyPitchRad = (bodyMotion.pitch_deg * Math.PI) / 180

  const bodyQuat = useMemo(() => {
    const rollQ  = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), bodyRollRad)
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), bodyPitchRad)
    return rollQ.multiply(pitchQ)
  }, [bodyRollRad, bodyPitchRad])

  const cgHighlighted = useSuspensionStore((s) => s.cgHighlighted)

  return (
    <group>
      {/* Front axle — chassis points move with body motion; wheel points stay fixed */}
      {(!isolateAxle || isolateAxle === 'front') && (
        <AxleGeometry axle="front" />
      )}

      {/* Rear axle offset by wheelbase */}
      {(!isolateAxle || isolateAxle === 'rear') && (
        <group position={[wb, 0, 0]}>
          <AxleGeometry axle="rear" />
        </group>
      )}

      {/* Chassis frame and CG always move with body motion */}
      <group position={[0, bodyHeaveY, 0]} quaternion={bodyQuat}>
        {!isolateAxle && <ChassisFrame />}

        {/* CG marker */}
        {viewport.showCenterOfMass && (
          <group position={cgPosThree}>
            {(['x', 'y', 'z'] as const).map((axis) => {
              const p = axis === 'x' ? [100,0,0] : axis === 'y' ? [0,100,0] : [0,0,100]
              const n = axis === 'x' ? [-100,0,0]: axis === 'y' ? [0,-100,0]: [0,0,-100]
              return (
                <Tube
                  key={axis}
                  start={new THREE.Vector3(...(p as [number,number,number]))}
                  end={new THREE.Vector3(...(n as [number,number,number]))}
                  color="#f59e0b" radius={4}
                />
              )
            })}
            <mesh
              onClick={(e) => {
                e.stopPropagation()
                setActiveTab('fullcar')
                setCGHighlighted(true)
                setTimeout(() => setCGHighlighted(false), 2500)
              }}
            >
              <sphereGeometry args={[cgHighlighted ? 32 : 22, 16, 16]} />
              <meshStandardMaterial
                color="#f59e0b"
                emissive={cgHighlighted ? '#fcd34d' : '#d97706'}
                emissiveIntensity={cgHighlighted ? 0.9 : 0.4}
              />
            </mesh>
            <Html>
              <div className={`text-[9px] font-semibold text-amber-600 bg-white/90 px-1.5 py-0.5 rounded-full border whitespace-nowrap pointer-events-none shadow-sm ml-2 -mt-3 ${cgHighlighted ? 'border-amber-400 animate-pulse' : 'border-amber-200'}`}>
                CG {cgHighlighted ? '← adjust in Setup panel' : ''}
              </div>
            </Html>
          </group>
        )}
      </group>
    </group>
  )
}
