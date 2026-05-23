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
 *   – Left rotation sign and right rotation sign are opposite so both
 *     wheels turn the same physical direction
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
// Wheel assembly: hollow Hoosier-spec tire + spoked rim
//
// The tire cross-section:
//   - Tread band: thin outer cylinder (tireRadius, treadWidth)
//   - Sidewalls: two RingGeometry discs (inner=rimRadius, outer=tireRadius)
//   - Rim barrel: inner cylinder (rimRadius, sectionWidth)
//   - 5 tapered spokes: tubes hub→rim
//   - Centre hub
//
// The hollow centre is the "cutout" the upright/spindle passes through.
// ---------------------------------------------------------------------------
function WheelAssembly({
  wheelCenterWorld, spinAxis,
  tireRadius, sectionWidth, rimDiameter,
  tireColor = '#1e1b4b', rimColor = '#8b5cf6',
}: {
  wheelCenterWorld: THREE.Vector3
  spinAxis:         THREE.Vector3   // normalised, THREE coords
  tireRadius:       number          // mm
  sectionWidth:     number          // mm
  rimDiameter:      number          // mm
  tireColor?:       string
  rimColor?:        string
}) {
  const rimRadius  = rimDiameter / 2
  const treadW     = sectionWidth * 0.75   // tread contact width
  const sidewallR  = tireRadius - rimRadius

  // Quaternion: local Y → spinAxis
  const quat = useMemo(() => {
    const q = new THREE.Quaternion()
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spinAxis.clone().normalize())
    return q
  }, [spinAxis])

  // Spokes in local XZ plane (wheel plane after quat applied)
  const spokeCount = 5
  const spokeW = rimRadius * 0.055

  return (
    <group position={wheelCenterWorld} quaternion={quat}>

      {/* ── Tread band ── */}
      <mesh>
        <cylinderGeometry args={[tireRadius, tireRadius, treadW, 48, 1, true]} />
        <meshStandardMaterial color={tireColor} roughness={0.92} metalness={0.02} side={THREE.FrontSide} />
      </mesh>

      {/* ── Sidewalls (ring discs, hollow in centre) ── */}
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

      {/* ── Rim face plate (outboard disc only — inboard is open to show upright) ── */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, sectionWidth * 0.41, 0]}>
        <ringGeometry args={[rimRadius * 0.17, rimRadius, 32]} />
        <meshStandardMaterial color={rimColor} roughness={0.2} metalness={0.9} side={THREE.DoubleSide} />
      </mesh>

      {/* ── 5 spokes ── */}
      {Array.from({ length: spokeCount }).map((_, i) => {
        const angle  = (i * 2 * Math.PI) / spokeCount + Math.PI / 2
        const hubR   = rimRadius * 0.18
        const outerR = rimRadius * 0.88
        const s = new THREE.Vector3(Math.cos(angle) * hubR,  0, Math.sin(angle) * hubR)
        const e = new THREE.Vector3(Math.cos(angle) * outerR, 0, Math.sin(angle) * outerR)
        return <Tube key={i} start={s} end={e} radius={spokeW} color={rimColor} />
      })}

      {/* ── Centre hub ── */}
      <mesh>
        <cylinderGeometry args={[rimRadius * 0.17, rimRadius * 0.17, sectionWidth * 0.82, 16]} />
        <meshStandardMaterial color="#2e1065" roughness={0.3} metalness={0.95} />
      </mesh>

    </group>
  )
}

// ---------------------------------------------------------------------------
// Single corner geometry
//
// Steer physics:
//   - rackMm: lateral rack travel in SAE mm (+ve = rack moves left = steer left)
//   - steerDeg: solved per-corner wheel angle in degrees (from backend metrics)
//     Left corner: apply +steerDeg rotation about KP axis
//     Right corner: apply -steerDeg rotation about KP axis
//     Both result in the wheel turning in the same physical direction.
// ---------------------------------------------------------------------------
function CornerGeometry({
  hp, side, axle, steerDeg = 0, rackMm = 0, colors,
}: {
  hp:       HardpointData
  side:     'left' | 'right'
  axle:     'front' | 'rear'
  steerDeg?: number
  rackMm?:   number
  colors:   { lower_arm: string; upper_arm: string; tierod: string; upright: string }
}) {
  const lockedJoints = useSuspensionStore(
    (s) => s.lockedJoints[`${axle}_${side}` as keyof typeof s.lockedJoints]
  )
  const wheelCfg = useSuspensionStore((s) => s.wheels[axle][side])

  // ── Chassis-side fixed points ──
  const uaf = sae2three(hp.uaf as Vec3)
  const uar = sae2three(hp.uar as Vec3)
  const laf = sae2three(hp.laf as Vec3)
  const lar = sae2three(hp.lar as Vec3)

  // ── Inner tie-rod end translates with the rack ──
  // In SAE: tri.y += rackMm;  in THREE: tri.z -= rackMm
  const triSAE: Vec3 = [hp.tri[0], (hp.tri as Vec3)[1] + rackMm, (hp.tri as Vec3)[2]]
  const tri = sae2three(triSAE)

  // ── Wheel-side base points ──
  const lbj0 = sae2three(hp.lbj as Vec3)   // pivot of KP axis — does not move
  const ubj0 = sae2three(hp.ubj as Vec3)
  const tro0 = sae2three(hp.tro as Vec3)
  const wc0  = sae2three(hp.wc  as Vec3)

  // ── Kingpin axis (LBJ → UBJ, normalised) ──
  const kpDir = useMemo(
    () => ubj0.clone().sub(lbj0).normalize(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lbj0.x, lbj0.y, lbj0.z, ubj0.x, ubj0.y, ubj0.z],
  )

  // ── Rotate wheel-side group about KP axis by steerDeg ──
  // Left corner: +steerDeg → wheel turns left
  // Right corner: the sign is already baked in by the caller (−rightSteer)
  const steerRad = (steerDeg * Math.PI) / 180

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

  // ── Wheel spin axis (lateral outboard direction, rotated with camber & steer) ──
  // SAE: left wheel outboard = +Y, right = -Y
  // THREE: left = [0,0,-1], right = [0,0,+1]
  //
  // Camber rotation is about the SAE X axis (= THREE X axis, forward).
  // For the left wheel:  rotate by +camberRad (negative camber tilts outboard end down → inward lean)
  // For the right wheel: rotate by -camberRad (mirror symmetry)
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

  // Midpoint of kingpin axis (for spindle root)
  const kpMid = lbj0.clone().add(ubj).multiplyScalar(0.5)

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

      {/* ── Upright / knuckle (3-point triangle plate: LBJ, UBJ, TRO) ── */}
      <TriPlate a={lbj0} b={ubj} c={tro} color={colors.upright} opacity={0.80} />

      {/* ── Spindle (KP midpoint → wheel centre) ── */}
      <Tube start={kpMid} end={wc} color="#7c3aed" radius={8} />

      {/* ── Tie rod (moved tri → rotated tro) ── */}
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

      {/* ── Hoosier wheel assembly ── */}
      <WheelAssembly
        wheelCenterWorld={wc}
        spinAxis={spinAxis}
        tireRadius={hp.tire_radius}
        sectionWidth={wheelCfg.tire_width_mm}
        rimDiameter={wheelCfg.rim_diameter_mm}
        tireColor={wheelCfg.color}
        rimColor="#8b5cf6"
      />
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

  const lhp = axle === 'front' ? hardpoints.front_left  : hardpoints.rear_left
  const rhp = axle === 'front' ? hardpoints.front_right : hardpoints.rear_right

  // Rack travel in mm = steering wheel angle × rack ratio (mm/deg)
  const rackMm = axle === 'front' ? steerAngleDeg * rackRatio : 0

  // Per-corner steer angles from solver (Ackermann geometry)
  // Left: +steerDeg rotation about KP; Right: −steerDeg rotation about KP
  // so both wheels turn the same physical direction.
  const approxWheelAngle = (steerAngleDeg / 180) * 30   // fallback estimate

  const leftSteerDeg  = metrics?.left.steer_angle_deg   ?? approxWheelAngle
  const rightSteerDeg = -(metrics?.right.steer_angle_deg ?? approxWheelAngle)

  // Roll centre — clamp above ground so markers never sink below grade
  const rcPoint  = metrics ? clampAboveGround(sae2three(metrics.roll_center_point as Vec3)) : null
  const licPoint = metrics ? clampAboveGround(sae2three(metrics.left.instant_center  as Vec3)) : null
  const ricPoint = metrics ? clampAboveGround(sae2three(metrics.right.instant_center as Vec3)) : null

  // Raw SAE coords for label display (use original, not clamped, to show true values)
  const rcSAE  = metrics?.roll_center_point   as Vec3 | undefined
  const licSAE = metrics?.left.instant_center  as Vec3 | undefined
  const ricSAE = metrics?.right.instant_center as Vec3 | undefined

  // Steering rack tube: both tri points translate with the rack
  const rackL = sae2three([lhp.tri[0], (lhp.tri as Vec3)[1] + rackMm, (lhp.tri as Vec3)[2]])
  const rackR = sae2three([rhp.tri[0], (rhp.tri as Vec3)[1] + rackMm, (rhp.tri as Vec3)[2]])

  return (
    <group>
      <CornerGeometry
        hp={lhp} side="left"  axle={axle}
        steerDeg={leftSteerDeg}  rackMm={rackMm} colors={colors}
      />
      <CornerGeometry
        hp={rhp} side="right" axle={axle}
        steerDeg={rightSteerDeg} rackMm={rackMm} colors={colors}
      />

      {/* Chassis cross-members */}
      <Tube start={sae2three(lhp.laf as Vec3)} end={sae2three(rhp.laf as Vec3)} color="#e0d9ff" radius={5} opacity={0.45} />
      <Tube start={sae2three(lhp.lar as Vec3)} end={sae2three(rhp.lar as Vec3)} color="#e0d9ff" radius={5} opacity={0.45} />

      {/* Steering rack tube — translates with rack */}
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
              <div>RC  Z={rcSAE ? rcSAE[2].toFixed(0) : '—'} mm</div>
              <div className="text-pink-400 font-normal">Y={rcSAE ? rcSAE[1].toFixed(0) : '—'} mm</div>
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
              <div>IC-L  Z={licSAE ? licSAE[2].toFixed(0) : '—'} mm</div>
              <div className="text-cyan-400 font-normal">Y={licSAE ? licSAE[1].toFixed(0) : '—'} mm</div>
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
              <div>IC-R  Z={ricSAE ? ricSAE[2].toFixed(0) : '—'} mm</div>
              <div className="text-cyan-400 font-normal">Y={ricSAE ? ricSAE[1].toFixed(0) : '—'} mm</div>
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
        <mesh key={zOff} position={[wb / 2, railY, zOff]}>
          <boxGeometry args={[wb, 22, 22]} />
          <meshStandardMaterial color="#ddd6fe" roughness={0.6} metalness={0.3} transparent opacity={0.55} />
        </mesh>
      ))}
      {[[0, 0], [wb, 0]].map(([xPos]) => (
        <mesh key={xPos} position={[xPos, railY, 0]}>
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
  const wb      = useSuspensionStore((s) => s.setup.wheelbase_mm)
  const cgH     = useSuspensionStore((s) => s.setup.cg_height_mm)
  const viewport = useSuspensionStore((s) => s.viewport)
  const cgPos: [number, number, number] = [wb / 2, cgH, 0]

  return (
    <group>
      {/* Front axle at X=0 */}
      <AxleGeometry axle="front" />

      {/* Rear axle offset by wheelbase */}
      <group position={[wb, 0, 0]}>
        <AxleGeometry axle="rear" />
      </group>

      <ChassisFrame />

      {/* CG marker */}
      {viewport.showCenterOfMass && (
        <group position={sae2threeArr(cgPos)}>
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
          <mesh>
            <sphereGeometry args={[22, 16, 16]} />
            <meshStandardMaterial color="#f59e0b" emissive="#d97706" emissiveIntensity={0.4} />
          </mesh>
          <Html>
            <div className="text-[9px] font-semibold text-amber-600 bg-white/90 px-1.5 py-0.5 rounded-full border border-amber-200 whitespace-nowrap pointer-events-none shadow-sm ml-2 -mt-3">CG</div>
          </Html>
        </group>
      )}
    </group>
  )
}
