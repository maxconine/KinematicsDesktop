/**
 * TwoDViewer.tsx — Professional engineering 2D drawings (half-view, left side only).
 *
 * Four views:
 *   Front Axle  — Y-Z plane, left side: wheels as rectangles, camber/KPI annotated, RC
 *   Rear Axle   — same as front for rear suspension
 *   Front Side  — X-Z plane, left side: circular tire, caster/IC annotated
 *   Rear Side   — same as front side for rear
 *
 * Style: Solidworks-like orthographic with dimension lines, angle arcs, title block.
 * Units toggle: all dimensions flip between mm and inches.
 *
 * SAE coordinate system: X=forward, Y=left, Z=up
 */

import { useState, useCallback } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import type { HardpointData, AxleMetrics, WheelAxleConfig } from '@/lib/types'
import { mm2in } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Download } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type View = 'front_axle' | 'rear_axle' | 'front_side' | 'rear_side'

// ---------------------------------------------------------------------------
// Drawing constants
// ---------------------------------------------------------------------------
const W = 700
const H = 530
const MARGIN = 52

// Color palette — engineering drawing style
const C = {
  bg:        '#ffffff',
  border:    '#1e293b',
  chassis:   '#334155',
  lowerArm:  '#b45309',   // amber-brown for lower A-arm
  upperArm:  '#b45309',   // same
  tierod:    '#1d4ed8',   // blue
  upright:   '#7c3aed',   // violet/purple
  wheel:     '#0f172a',   // near-black wheel outline
  wheelFill: '#f8fafc',   // very light fill
  dim:       '#1d4ed8',
  dimText:   '#1e3a8a',
  rc:        '#be185d',   // pink-rose for RC
  ic:        '#0e7490',   // teal for IC
  ground:    '#64748b',
  dashed:    '#94a3b8',
  camber:    '#059669',   // emerald
  kpi:       '#b45309',   // amber
  caster:    '#7c3aed',   // violet
  cp:        '#f59e0b',   // amber for contact patch
  title:     '#0f172a',
  grid:      '#e2e8f0',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmt(mm: number, units: string): string {
  if (units === 'in') return `${mm2in(mm).toFixed(2)}"`
  return `${Math.round(mm)}`
}

function fmtAngle(deg: number): string {
  return `${deg.toFixed(1)}°`
}

// ---------------------------------------------------------------------------
// SVG primitive components
// ---------------------------------------------------------------------------

/** Ground line with cross-hatch */
function GroundLine({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const hatch: React.ReactNode[] = []
  for (let x = x1 + 4; x < x2; x += 10) {
    hatch.push(<line key={x} x1={x} y1={y} x2={x - 7} y2={y + 9} stroke={C.ground} strokeWidth={0.7} />)
  }
  return (
    <g>
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={C.ground} strokeWidth={1.5} />
      {hatch}
    </g>
  )
}

/** Dimension line with arrowheads, background-cleared label */
function DimLine({
  x1, y1, x2, y2, label, offset = 0, labelBump = 0, color = C.dim,
}: {
  x1: number; y1: number; x2: number; y2: number
  label: string; offset?: number; labelBump?: number; color?: string
}) {
  const angle  = Math.atan2(y2 - y1, x2 - x1)
  const perp   = angle + Math.PI / 2
  const cpx    = Math.cos(perp)
  const cpy    = Math.sin(perp)
  const ox1    = x1 + cpx * offset,  oy1 = y1 + cpy * offset
  const ox2    = x2 + cpx * offset,  oy2 = y2 + cpy * offset
  const mx     = (ox1 + ox2) / 2 + cpx * labelBump
  const my     = (oy1 + oy2) / 2 + cpy * labelBump
  const AR     = 6
  const ca     = Math.cos(angle),  sa = Math.sin(angle)
  const a1     = `${ox1 + ca*AR - sa*2.8},${oy1 + sa*AR + ca*2.8}`
  const a2     = `${ox1 + ca*AR + sa*2.8},${oy1 + sa*AR - ca*2.8}`
  const b1     = `${ox2 - ca*AR - sa*2.8},${oy2 - sa*AR + ca*2.8}`
  const b2     = `${ox2 - ca*AR + sa*2.8},${oy2 - sa*AR - ca*2.8}`
  let textAngle = (angle * 180) / Math.PI
  if (textAngle > 90 || textAngle < -90) textAngle += 180
  const lw = Math.max(label.length * 5.8 + 4, 28)
  return (
    <g stroke={color} fill={color} strokeWidth={0.8}>
      <line x1={x1} y1={y1} x2={ox1} y2={oy1} strokeDasharray="3,2" strokeWidth={0.5} />
      <line x1={x2} y1={y2} x2={ox2} y2={oy2} strokeDasharray="3,2" strokeWidth={0.5} />
      <line x1={ox1} y1={oy1} x2={ox2} y2={oy2} />
      <polygon points={`${ox1},${oy1} ${a1} ${a2}`} />
      <polygon points={`${ox2},${oy2} ${b1} ${b2}`} />
      <rect
        x={mx - lw / 2} y={my - 6.5} width={lw} height={12}
        fill="white" stroke="none"
        transform={`rotate(${textAngle}, ${mx}, ${my})`}
      />
      <text
        x={mx} y={my}
        textAnchor="middle" dominantBaseline="central"
        fontSize={8.5} fill={C.dimText} stroke="none"
        transform={`rotate(${textAngle}, ${mx}, ${my})`}
        style={{ fontFamily: 'monospace', fontWeight: 700 }}
      >
        {label}
      </text>
    </g>
  )
}

/** Arc-based angle dimension */
function AngleDim({
  cx, cy, r, a1Rad, a2Rad, label, color = C.dim,
}: {
  cx: number; cy: number; r: number
  a1Rad: number; a2Rad: number  // SVG angles (clockwise from +X)
  label: string; color?: string
}) {
  const x1  = cx + r * Math.cos(a1Rad)
  const y1  = cy + r * Math.sin(a1Rad)
  const x2  = cx + r * Math.cos(a2Rad)
  const y2  = cy + r * Math.sin(a2Rad)
  const mid = (a1Rad + a2Rad) / 2
  const lx  = cx + (r + 16) * Math.cos(mid)
  const ly  = cy + (r + 16) * Math.sin(mid)
  const large = Math.abs(a2Rad - a1Rad) > Math.PI ? 1 : 0
  const lw  = Math.max(label.length * 5.4 + 4, 24)
  return (
    <g stroke={color} fill={color} strokeWidth={0.9}>
      <path d={`M ${x1},${y1} A ${r},${r} 0 ${large},1 ${x2},${y2}`} fill="none" />
      <circle cx={x1} cy={y1} r={1.8} />
      <circle cx={x2} cy={y2} r={1.8} />
      <rect x={lx - lw/2} y={ly - 6} width={lw} height={11} fill="white" stroke="none" />
      <text
        x={lx} y={ly}
        textAnchor="middle" dominantBaseline="central"
        fontSize={8.5} fill={color} stroke="none"
        style={{ fontFamily: 'monospace', fontWeight: 700 }}
      >
        {label}
      </text>
    </g>
  )
}

/** Labeled point with small filled circle */
function Pt({
  x, y, label, dx = 7, dy = -7, color = C.chassis, r = 3,
}: {
  x: number; y: number; label: string; dx?: number; dy?: number
  color?: string; r?: number
}) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={color} stroke="white" strokeWidth={0.8} />
      <text
        x={x + dx} y={y + dy}
        fontSize={7.5} fill={color} stroke="none"
        style={{ fontFamily: 'monospace', fontWeight: 700 }}
      >
        {label}
      </text>
    </g>
  )
}

/** Dashed reference line */
function DashLine({
  x1, y1, x2, y2, color = C.dashed,
}: {
  x1: number; y1: number; x2: number; y2: number; color?: string
}) {
  return (
    <line
      x1={x1} y1={y1} x2={x2} y2={y2}
      stroke={color} strokeWidth={0.8} strokeDasharray="6,4"
    />
  )
}

// ---------------------------------------------------------------------------
// Scale / coordinate helpers
// ---------------------------------------------------------------------------

/** Compute a scale + offset that fits a range into a drawing extent with margin */
function fitRange(
  valMin: number, valMax: number,
  pxMin: number, pxMax: number,
  pad = 0.15,     // fractional padding on each side
): (v: number) => number {
  const span = (valMax - valMin) || 1
  const pxSpan = pxMax - pxMin
  const scale = (pxSpan * (1 - 2 * pad)) / span
  const center = (valMin + valMax) / 2
  const pxCenter = (pxMin + pxMax) / 2
  return (v) => pxCenter + scale * (v - center)
}

// ---------------------------------------------------------------------------
// Front / Rear Axle view  (Y-Z plane, left side only, looking from front)
// ---------------------------------------------------------------------------

interface AxleViewProps {
  hp:      HardpointData
  metrics: AxleMetrics | null
  wheels:  WheelAxleConfig
  units:   string
  label:   string
}

function AxleView({ hp, metrics, wheels, units, label }: AxleViewProps) {
  const tireW = wheels.left.tire_width_mm
  const tireR = wheels.left.tire_diameter_mm / 2
  const wcY   = hp.wc[1]
  const wcZ   = hp.wc[2]

  // Collect all key Y,Z coordinates to auto-scale
  const ptsSAE = [hp.uaf, hp.uar, hp.ubj, hp.laf, hp.lar, hp.lbj, hp.tri, hp.tro, hp.wc]
  const ys = ptsSAE.map(p => p[1])
  const zs = ptsSAE.map(p => p[2])
  ys.push(wcY - tireW * 0.6, wcY + tireW * 0.3)
  zs.push(wcZ + tireR + 20, -30, 0)

  // RC / IC extents
  const rcH = Math.max(0, metrics?.roll_center_height_mm ?? 0)
  const rcPt = metrics?.roll_center_point
  if (rcPt) { ys.push(rcPt[1]); zs.push(Math.max(0, rcPt[2])) }
  zs.push(rcH)

  const minY = Math.min(...ys) - 25
  const maxY = Math.max(...ys) + 45    // room for dim labels right
  const minZ = Math.min(...zs) - 15
  const maxZ = Math.max(...zs) + 50    // room for dim labels top

  // Symmetric scale in both axes
  const drawW = W - 2 * MARGIN
  const drawH = H - 2 * MARGIN - 55   // reserve bottom for title block
  const sY    = drawW / (maxY - minY)
  const sZ    = drawH / (maxZ - minZ)
  const sc    = Math.min(sY, sZ) * 0.82

  const cxPx  = MARGIN + drawW / 2 - sc * (minY + maxY) / 2
  const cyPx  = MARGIN + drawH / 2 + sc * (minZ + maxZ) / 2

  const sv = (pt: [number, number, number]) => ({
    x: cxPx + sc * pt[1],
    y: cyPx - sc * pt[2],
  })
  const sy2 = (y: number) => cxPx + sc * y
  const sz2 = (z: number) => cyPx - sc * z

  const groundY = sz2(0)

  // Projection helpers for named points
  const UAF = sv(hp.uaf), UAR = sv(hp.uar), UBJ = sv(hp.ubj)
  const LAF = sv(hp.laf), LAR = sv(hp.lar), LBJ = sv(hp.lbj)
  const TRI = sv(hp.tri), TRO = sv(hp.tro), WC = sv(hp.wc)

  // Wheel center position for rectangle
  const wRectL = sy2(wcY - tireW / 2)
  const wRectR = sy2(wcY + tireW / 2)
  const wRectT = sz2(wcZ + tireR)
  const wRectB = sz2(wcZ - tireR)

  // Kingpin / upright axis
  const kpDY = hp.ubj[1] - hp.lbj[1]
  const kpDZ = hp.ubj[2] - hp.lbj[2]
  const kpAngleDeg = Math.atan2(kpDY, kpDZ) * (180 / Math.PI)  // from vertical (+Z)

  // Extend kingpin axis to ground
  // parametric: [lbj.y + t*kpDY, lbj.z + t*kpDZ] → find t where z=0
  const tGround  = kpDZ !== 0 ? -hp.lbj[2] / kpDZ : 0
  const kpGroundY = hp.lbj[1] + tGround * kpDY
  const KPG = { x: sy2(kpGroundY), y: sz2(0) }

  // Extend above UBJ for clarity
  const kpLen = Math.sqrt(kpDY * kpDY + kpDZ * kpDZ)
  const kpExtT = kpLen > 0 ? 60 / kpLen : 0
  const KPTOP = sv([hp.ubj[0], hp.ubj[1] + kpExtT * kpDY, hp.ubj[2] + kpExtT * kpDZ])

  // Camber angle (from metrics or default 0)
  const camberDeg = metrics?.left?.camber_deg ?? 0

  // Roll Center
  const rcHeight = Math.max(0, rcH)
  const rcSvgY   = rcPt ? sy2(rcPt[1]) : sy2(0)
  const rcSvgZ   = sz2(rcHeight)

  // IC point (use only if reasonable)
  const icPt = metrics?.left?.instant_center
  let icSvg: { x: number; y: number } | null = null
  if (icPt && isFinite(icPt[1]) && isFinite(icPt[2]) && Math.abs(icPt[1]) < 10000) {
    icSvg = { x: sy2(icPt[1]), y: sz2(Math.max(0, icPt[2])) }
  }

  // Contact patch
  const cp = metrics?.left?.contact_patch ?? [hp.wc[0], hp.wc[1], 0]
  const CPt = { x: sy2(cp[1]), y: sz2(0) }

  // Ground line X extent
  const gx1 = MARGIN - 10
  const gx2 = W - MARGIN + 10

  // Scrub radius = horizontal distance from KP ground intercept to contact patch
  const scrubMm = hp.wc[1] - kpGroundY  // positive = outboard scrub

  return (
    <g>
      {/* Ground */}
      <GroundLine x1={gx1} x2={gx2} y={groundY} />

      {/* Chassis centerline (dashed vertical at Y=0) */}
      <DashLine x1={sy2(0)} y1={MARGIN} x2={sy2(0)} y2={groundY} color="#c7d2fe" />
      <text x={sy2(0)} y={MARGIN - 8} textAnchor="middle" fontSize={7.5} fill="#818cf8"
        style={{ fontFamily: 'monospace' }}>CL</text>

      {/* --- WHEEL RECTANGLE --- */}
      <rect
        x={wRectL} y={wRectT}
        width={wRectR - wRectL} height={wRectB - wRectT}
        fill={C.wheelFill} stroke={C.wheel} strokeWidth={2}
      />
      {/* Wheel center crosshair */}
      <line x1={WC.x - 6} y1={WC.y} x2={WC.x + 6} y2={WC.y} stroke={C.wheel} strokeWidth={0.8} />
      <line x1={WC.x} y1={WC.y - 6} x2={WC.x} y2={WC.y + 6} stroke={C.wheel} strokeWidth={0.8} />
      {/* Rim inner line (represents rim diameter) */}
      {(() => {
        const rimR = wheels.left.rim_diameter_mm / 2
        const rimT = sz2(wcZ + rimR), rimB = sz2(wcZ - rimR)
        return (
          <rect
            x={wRectL + 3} y={rimT}
            width={wRectR - wRectL - 6} height={rimB - rimT}
            fill="none" stroke={C.dashed} strokeWidth={0.8} strokeDasharray="4,3"
          />
        )
      })()}

      {/* --- LOWER A-ARM --- */}
      <line x1={LAF.x} y1={LAF.y} x2={LBJ.x} y2={LBJ.y} stroke={C.lowerArm} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={LAR.x} y1={LAR.y} x2={LBJ.x} y2={LBJ.y} stroke={C.lowerArm} strokeWidth={2.5} strokeLinecap="round" />
      {/* Arm cross-brace */}
      <line x1={LAF.x} y1={LAF.y} x2={LAR.x} y2={LAR.y} stroke={C.lowerArm} strokeWidth={1} strokeDasharray="3,2" />

      {/* --- UPPER A-ARM --- */}
      <line x1={UAF.x} y1={UAF.y} x2={UBJ.x} y2={UBJ.y} stroke={C.upperArm} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={UAR.x} y1={UAR.y} x2={UBJ.x} y2={UBJ.y} stroke={C.upperArm} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={UAF.x} y1={UAF.y} x2={UAR.x} y2={UAR.y} stroke={C.upperArm} strokeWidth={1} strokeDasharray="3,2" />

      {/* --- TIE ROD --- */}
      <line x1={TRI.x} y1={TRI.y} x2={TRO.x} y2={TRO.y} stroke={C.tierod} strokeWidth={2} strokeLinecap="round" />

      {/* --- UPRIGHT (KINGPIN AXIS) extended to ground --- */}
      <line
        x1={KPTOP.x} y1={KPTOP.y}
        x2={KPG.x}   y2={KPG.y}
        stroke={C.upright} strokeWidth={1.5}
        strokeDasharray="8,4"
      />
      <line x1={LBJ.x} y1={LBJ.y} x2={UBJ.x} y2={UBJ.y} stroke={C.upright} strokeWidth={2.8} strokeLinecap="round" />

      {/* ── IC / RC GEOMETRIC CONSTRUCTION (correct FVSA method) ──
           Step 1: IC = intersection of:
             Lower line: chassis A-arm midpoint (LAF/LAR avg) → LBJ, extended
             Upper line: chassis A-arm midpoint (UAF/UAR avg) → UBJ, extended
           Step 2: RC = where the line from IC through contact patch crosses the chassis CL (Y=0)
      */}
      {(() => {
        // Midpoints of inboard chassis pickups
        const lChassisX = (LAF.x + LAR.x) / 2
        const lChassisY = (LAF.y + LAR.y) / 2
        const uChassisX = (UAF.x + UAR.x) / 2
        const uChassisY = (UAF.y + UAR.y) / 2

        // Direction: inboard midpoint → ball joint
        const lDX = LBJ.x - lChassisX, lDY = LBJ.y - lChassisY
        const uDX = UBJ.x - uChassisX, uDY = UBJ.y - uChassisY

        // Extend lines past ball joints toward IC region
        const extF = 7
        const lExtX = LBJ.x + lDX * extF,  lExtY = LBJ.y + lDY * extF
        const uExtX = UBJ.x + uDX * extF,  uExtY = UBJ.y + uDY * extF

        // ── IC = line-line intersection (SVG space) ──
        const x1=lChassisX, y1=lChassisY, x2=lExtX, y2=lExtY
        const x3=uChassisX, y3=uChassisY, x4=uExtX, y4=uExtY
        const denom = (x1-x2)*(y3-y4) - (y1-y2)*(x3-x4)

        let icCalc: { x: number; y: number } | null = null
        if (Math.abs(denom) > 0.1) {
          const t = ((x1-x3)*(y3-y4) - (y1-y3)*(x3-x4)) / denom
          icCalc = { x: x1 + t*(x2-x1), y: y1 + t*(y2-y1) }
        }

        // ── RC = line from IC through contact-patch, intersect chassis CL (x = sy2(0)) ──
        // Contact patch SVG position: same Y as wheel center, Z=0 (ground)
        const cpX = CPt.x   // already computed above
        const cpY = groundY // contact patch is on the ground line

        let rcOnCL: { x: number; y: number } | null = null
        if (icCalc) {
          const icToCpDX = cpX - icCalc.x
          const icToCpDY = cpY - icCalc.y
          const clX = sy2(0)
          if (Math.abs(icToCpDX) > 0.1) {
            const t3 = (clX - icCalc.x) / icToCpDX
            rcOnCL = { x: clX, y: icCalc.y + t3 * icToCpDY }
          }
        }

        // RC height in mm = how far rcOnCL is above the ground line
        const rcHeightCalcMm = rcOnCL ? Math.abs(rcOnCL.y - groundY) / sc : 0

        return (
          <g>
            {/* Lower wishbone construction line (inboard midpoint → LBJ → beyond IC) */}
            <line x1={lChassisX} y1={lChassisY} x2={lExtX} y2={lExtY}
              stroke={C.lowerArm} strokeWidth={0.9} strokeDasharray="7,4" opacity={0.65} />

            {/* Upper wishbone construction line (inboard midpoint → UBJ → beyond IC) */}
            <line x1={uChassisX} y1={uChassisY} x2={uExtX} y2={uExtY}
              stroke={C.upperArm} strokeWidth={0.9} strokeDasharray="7,4" opacity={0.65} />

            {/* IC marker */}
            {icCalc && (
              <g>
                <circle cx={icCalc.x} cy={icCalc.y} r={5.5}
                  fill={C.ic} stroke="white" strokeWidth={1} />
                <text x={icCalc.x} y={icCalc.y} textAnchor="middle" dominantBaseline="central"
                  fontSize={5.5} fill="white" fontWeight="bold">IC</text>
              </g>
            )}

            {/* RC construction: line from IC through contact patch to centerline */}
            {icCalc && rcOnCL && (
              <g>
                {/* IC → beyond RC (extrapolated line) */}
                <line x1={icCalc.x} y1={icCalc.y} x2={rcOnCL.x} y2={rcOnCL.y}
                  stroke={C.rc} strokeWidth={0.9} strokeDasharray="5,3" opacity={0.7} />
                {/* Contact patch point on this line */}
                <circle cx={cpX} cy={cpY} r={3.5}
                  fill={C.cp} stroke={C.rc} strokeWidth={0.8} />

                {/* RC dot on centerline */}
                {Math.abs(rcOnCL.y - groundY) < (H - 2 * MARGIN) && (
                  <g>
                    <DashLine x1={rcOnCL.x} y1={rcOnCL.y} x2={rcOnCL.x} y2={groundY} color={C.rc} />
                    <circle cx={rcOnCL.x} cy={rcOnCL.y} r={5.5}
                      fill={C.rc} stroke="white" strokeWidth={1} />
                    <text x={rcOnCL.x} y={rcOnCL.y}
                      textAnchor="middle" dominantBaseline="central"
                      fontSize={5.5} fill="white" fontWeight="bold">RC</text>
                    {/* RC label box */}
                    <rect x={rcOnCL.x + 8} y={rcOnCL.y - 13} width={66} height={22}
                      fill="white" stroke={C.rc} strokeWidth={0.7} rx={2} />
                    <text x={rcOnCL.x + 12} y={rcOnCL.y - 5} fontSize={7} fill={C.rc}
                      style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      RC: {fmt(rcHeightCalcMm, units)}{units === 'in' ? '"' : 'mm'}
                    </text>
                    <text x={rcOnCL.x + 12} y={rcOnCL.y + 6} fontSize={6.5} fill={C.rc}
                      style={{ fontFamily: 'monospace' }}>on CL (IC→CP)</text>
                  </g>
                )}
              </g>
            )}
          </g>
        )
      })()}

      {/* --- ROLL CENTER (from solver metrics) — fallback if available --- */}
      {rcHeight > 5 && rcPt && (
        <g>
          <DashLine x1={rcSvgY} y1={rcSvgZ} x2={rcSvgY} y2={groundY} color={`${C.rc}60`} />
          <rect
            x={rcSvgY + 8} y={rcSvgZ - 13}
            width={units === 'in' ? 68 : 72} height={22}
            fill="white" stroke={C.rc} strokeWidth={0.8} rx={2}
          />
          <text x={rcSvgY + 12} y={rcSvgZ - 6} fontSize={7.5} fill={C.rc} stroke="none"
            style={{ fontFamily: 'monospace', fontWeight: 700 }}>
            RC Z={fmt(rcHeight, units)}
          </text>
          <text x={rcSvgY + 12} y={rcSvgZ + 4} fontSize={7.5} fill={C.rc} stroke="none"
            style={{ fontFamily: 'monospace', fontWeight: 700 }}>
            Y={fmt(rcPt[1], units)}
          </text>
        </g>
      )}

      {/* --- POINT LABELS --- */}
      <Pt x={UAF.x} y={UAF.y} label="UAF" dx={-22} dy={-7} color={C.upperArm} />
      <Pt x={UAR.x} y={UAR.y} label="UAR" dx={-22} dy={-7} color={C.upperArm} />
      <Pt x={UBJ.x} y={UBJ.y} label="UBJ" dx={7}   dy={-7} color={C.upright}  />
      <Pt x={LAF.x} y={LAF.y} label="LAF" dx={-22} dy={7}  color={C.lowerArm} />
      <Pt x={LAR.x} y={LAR.y} label="LAR" dx={-22} dy={7}  color={C.lowerArm} />
      <Pt x={LBJ.x} y={LBJ.y} label="LBJ" dx={7}   dy={7}  color={C.upright}  />
      <Pt x={TRI.x} y={TRI.y} label="TRI" dx={-22} dy={-7} color={C.tierod}   />
      <Pt x={TRO.x} y={TRO.y} label="TRO" dx={7}   dy={-7} color={C.tierod}   />

      {/* --- DIMENSION: Track width (chassis CL to wheel center) --- */}
      <DimLine
        x1={sy2(0)} y1={sz2(wcZ)}
        x2={WC.x}   y2={sz2(wcZ)}
        label={`${fmt(wcY, units)} ${units === 'in' ? '"' : 'mm'}`}
        offset={-18}
        color={C.dim}
      />

      {/* --- DIMENSION: Tire width --- */}
      <DimLine
        x1={wRectL} y1={wRectB + 14}
        x2={wRectR} y2={wRectB + 14}
        label={`Ø${fmt(tireW, units)}`}
        offset={0}
        color={C.dim}
      />

      {/* --- DIMENSION: Tire OD (height) --- */}
      <DimLine
        x1={wRectR + 14} y1={wRectT}
        x2={wRectR + 14} y2={wRectB}
        label={`Ø${fmt(tireR * 2, units)}`}
        offset={0}
        color={C.dim}
      />

      {/* --- DIMENSION: RC Height --- */}
      {rcHeight > 0 && (
        <DimLine
          x1={rcSvgY - 28} y1={groundY}
          x2={rcSvgY - 28} y2={rcSvgZ}
          label={`RC ${fmt(rcHeight, units)}`}
          offset={0}
          color={C.rc}
        />
      )}

      {/* --- KPI ANGLE annotation --- */}
      {(() => {
        // In SVG, the "vertical" is straight up (SVG angle = -π/2 from +X)
        // The kingpin axis SVG angle from +X:
        const kpSvgDX = UBJ.x - LBJ.x
        const kpSvgDY = UBJ.y - LBJ.y
        const kpSvgAngle = Math.atan2(kpSvgDY, kpSvgDX)
        const vertSvgAngle = -Math.PI / 2  // pointing up in SVG = -Y direction
        const arcR = sc * 30
        return (
          <AngleDim
            cx={LBJ.x} cy={LBJ.y}
            r={arcR}
            a1Rad={vertSvgAngle}
            a2Rad={kpSvgAngle}
            label={`KPI ${fmtAngle(Math.abs(kpAngleDeg))}`}
            color={C.kpi}
          />
        )
      })()}

      {/* --- CAMBER ANGLE annotation --- */}
      {(() => {
        // Camber = tilt of wheel plane. Wheel plane normal = spin axis direction.
        // In front view (Y-Z), a negative camber (-1°) means top leans inward.
        // SVG: vertical = -π/2. Camber offsets from vertical.
        const vertSvgAngle = -Math.PI / 2
        // camberDeg positive = top outboard, negative = top inboard
        // In SVG, positive camber tilts the wheel right (+Y direction in SAE),
        // which in SVG is: leftward tilt (because we're mirroring for left wheel).
        // Wheel vertical centerline angle in SVG:
        const wheelSvgAngle = vertSvgAngle + (camberDeg * Math.PI) / 180
        const arcR = sc * 40
        return (
          <AngleDim
            cx={WC.x} cy={WC.y}
            r={arcR}
            a1Rad={vertSvgAngle}
            a2Rad={wheelSvgAngle}
            label={`CAM ${fmtAngle(camberDeg)}`}
            color={C.camber}
          />
        )
      })()}

      {/* --- SCRUB RADIUS --- */}
      {Math.abs(scrubMm) > 1 && (
        <DimLine
          x1={KPG.x}  y1={groundY + 20}
          x2={CPt.x}  y2={groundY + 20}
          label={`SCR ${fmt(Math.abs(scrubMm), units)}`}
          offset={0}
          color={C.dim}
        />
      )}
    </g>
  )
}

// ---------------------------------------------------------------------------
// Side view  (X-Z plane, left side only, looking from left in +Y direction)
// ---------------------------------------------------------------------------

interface SideViewProps {
  hpF:     HardpointData   // front axle left
  hpR:     HardpointData   // rear axle left
  metricsF: AxleMetrics | null
  metricsR: AxleMetrics | null
  wheels:  { front: WheelAxleConfig; rear: WheelAxleConfig }
  units:   string
  label:   string
  showFront: boolean    // true = front axle, false = rear axle side view
}

function SideView({ hpF, hpR, metricsF, metricsR, wheels, units, label, showFront }: SideViewProps) {
  const hp      = showFront ? hpF : hpR
  const metrics = showFront ? metricsF : metricsR
  const wc      = showFront ? wheels.front : wheels.rear

  const tireR = wc.left.tire_diameter_mm / 2

  // Collect X, Z extents
  const ptsSAE = [hp.uaf, hp.uar, hp.ubj, hp.laf, hp.lar, hp.lbj]
  const xs = ptsSAE.map(p => p[0])
  const zs = ptsSAE.map(p => p[2])
  xs.push(hp.wc[0] - tireR, hp.wc[0] + tireR)
  zs.push(hp.wc[2] + tireR, -30, 0)

  const icPt  = metrics?.left?.instant_center
  let icInFrame = false
  if (icPt && isFinite(icPt[0]) && isFinite(icPt[2]) && Math.abs(icPt[0]) < 20000) {
    xs.push(icPt[0]); zs.push(Math.max(0, icPt[2]))
    icInFrame = true
  }

  const minX = Math.min(...xs) - 40
  const maxX = Math.max(...xs) + 60
  const minZ = Math.min(...zs) - 20
  const maxZ = Math.max(...zs) + 60

  const drawW  = W - 2 * MARGIN
  const drawH  = H - 2 * MARGIN - 55
  const sX     = drawW / (maxX - minX)
  const sZ     = drawH / (maxZ - minZ)
  const sc     = Math.min(sX, sZ) * 0.82

  const cxPx   = MARGIN + drawW / 2 - sc * (minX + maxX) / 2
  const cyPx   = MARGIN + drawH / 2 + sc * (minZ + maxZ) / 2

  const sv     = (pt: [number, number, number]) => ({
    x: cxPx + sc * pt[0],
    y: cyPx - sc * pt[2],
  })
  const sx2    = (x: number) => cxPx + sc * x
  const sz2    = (z: number) => cyPx - sc * z

  const groundY = sz2(0)

  const UAF = sv(hp.uaf), UAR = sv(hp.uar), UBJ = sv(hp.ubj)
  const LAF = sv(hp.laf), LAR = sv(hp.lar), LBJ = sv(hp.lbj)
  const WC  = sv(hp.wc)

  // Caster angle in X-Z plane
  const caDX   = hp.ubj[0] - hp.lbj[0]
  const caDZ   = hp.ubj[2] - hp.lbj[2]
  const casterDegCalc = Math.atan2(caDX, caDZ) * (180 / Math.PI)
  const casterDeg = metrics?.left?.caster_deg ?? casterDegCalc

  // KP axis extended to ground in X-Z plane
  const tG     = caDZ !== 0 ? -hp.lbj[2] / caDZ : 0
  const kpGX   = hp.lbj[0] + tG * caDX
  const KPG    = { x: sx2(kpGX), y: sz2(0) }

  // IC
  let icSvg: { x: number; y: number } | null = null
  if (icPt && icInFrame) {
    icSvg = { x: sx2(icPt[0]), y: sz2(Math.max(0, icPt[2])) }
  }

  // IC distance label
  const icDistMm = icPt
    ? Math.sqrt(Math.pow(icPt[0] - hp.wc[0], 2) + Math.pow(icPt[2] - hp.wc[2], 2))
    : 0

  const gx1 = MARGIN - 10
  const gx2 = W - MARGIN + 10

  return (
    <g>
      {/* Ground */}
      <GroundLine x1={gx1} x2={gx2} y={groundY} />

      {/* Vertical reference at wheel center X */}
      <DashLine x1={WC.x} y1={MARGIN} x2={WC.x} y2={groundY + 8} color="#c7d2fe" />

      {/* --- CIRCULAR TIRE --- */}
      <circle cx={WC.x} cy={WC.y} r={sc * tireR} fill={C.wheelFill} stroke={C.wheel} strokeWidth={2} />
      {/* Wheel center crosshair */}
      <line x1={WC.x - 6} y1={WC.y} x2={WC.x + 6} y2={WC.y} stroke={C.wheel} strokeWidth={0.9} />
      <line x1={WC.x} y1={WC.y - 6} x2={WC.x} y2={WC.y + 6} stroke={C.wheel} strokeWidth={0.9} />
      {/* Rim circle */}
      <circle cx={WC.x} cy={WC.y} r={sc * wc.left.rim_diameter_mm / 2}
        fill="none" stroke={C.dashed} strokeWidth={0.8} strokeDasharray="4,3" />

      {/* --- LOWER A-ARM (two rods) --- */}
      <line x1={LAF.x} y1={LAF.y} x2={LBJ.x} y2={LBJ.y} stroke={C.lowerArm} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={LAR.x} y1={LAR.y} x2={LBJ.x} y2={LBJ.y} stroke={C.lowerArm} strokeWidth={2.5} strokeLinecap="round" />

      {/* --- UPPER A-ARM --- */}
      <line x1={UAF.x} y1={UAF.y} x2={UBJ.x} y2={UBJ.y} stroke={C.upperArm} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={UAR.x} y1={UAR.y} x2={UBJ.x} y2={UBJ.y} stroke={C.upperArm} strokeWidth={2.5} strokeLinecap="round" />

      {/* --- KINGPIN AXIS extended --- */}
      {(() => {
        const extT = 60 / (Math.sqrt(caDX * caDX + caDZ * caDZ) || 1)
        const top  = sv([hp.ubj[0] + extT * caDX, hp.ubj[1], hp.ubj[2] + extT * caDZ])
        return (
          <line x1={KPG.x} y1={KPG.y} x2={top.x} y2={top.y}
            stroke={C.caster} strokeWidth={1.5} strokeDasharray="8,4" />
        )
      })()}
      <line x1={LBJ.x} y1={LBJ.y} x2={UBJ.x} y2={UBJ.y} stroke={C.caster} strokeWidth={2.8} strokeLinecap="round" />

      {/* --- IC point and dashed lines --- */}
      {icSvg && (
        <g>
          <DashLine x1={LBJ.x} y1={LBJ.y} x2={icSvg.x} y2={icSvg.y} color={C.ic} />
          <DashLine x1={UBJ.x} y1={UBJ.y} x2={icSvg.x} y2={icSvg.y} color={C.ic} />
          <DashLine x1={WC.x}  y1={WC.y}  x2={icSvg.x} y2={icSvg.y} color={`${C.ic}99`} />
          <circle cx={icSvg.x} cy={icSvg.y} r={5} fill={C.ic} stroke="white" strokeWidth={1} />
          <text x={icSvg.x} y={icSvg.y} textAnchor="middle" dominantBaseline="central"
            fontSize={5.5} fill="white" fontWeight="bold">IC</text>
          {/* IC coordinates */}
          <rect
            x={icSvg.x + 8} y={icSvg.y - 13}
            width={units === 'in' ? 68 : 72} height={22}
            fill="white" stroke={C.ic} strokeWidth={0.8} rx={2}
          />
          <text x={icSvg.x + 12} y={icSvg.y - 6} fontSize={7.5} fill={C.ic} stroke="none"
            style={{ fontFamily: 'monospace', fontWeight: 700 }}>
            X={fmt(icPt![0], units)} {units}
          </text>
          <text x={icSvg.x + 12} y={icSvg.y + 4} fontSize={7.5} fill={C.ic} stroke="none"
            style={{ fontFamily: 'monospace', fontWeight: 700 }}>
            Z={fmt(Math.max(0, icPt![2]), units)} {units}
          </text>
        </g>
      )}

      {/* --- POINT LABELS --- */}
      <Pt x={UAF.x} y={UAF.y} label="UAF" dx={7}   dy={-7} color={C.upperArm} />
      <Pt x={UAR.x} y={UAR.y} label="UAR" dx={-22} dy={-7} color={C.upperArm} />
      <Pt x={UBJ.x} y={UBJ.y} label="UBJ" dx={7}   dy={-7} color={C.caster}   />
      <Pt x={LAF.x} y={LAF.y} label="LAF" dx={7}   dy={7}  color={C.lowerArm} />
      <Pt x={LAR.x} y={LAR.y} label="LAR" dx={-22} dy={7}  color={C.lowerArm} />
      <Pt x={LBJ.x} y={LBJ.y} label="LBJ" dx={7}   dy={7}  color={C.caster}   />

      {/* --- DIMENSION: upper arm span (UAF to UAR) --- */}
      <DimLine
        x1={UAF.x} y1={Math.min(UAF.y, UAR.y) - 16}
        x2={UAR.x} y2={Math.min(UAF.y, UAR.y) - 16}
        label={`UA ${fmt(Math.abs(hp.uaf[0] - hp.uar[0]), units)}`}
        offset={0}
        color={C.upperArm}
      />

      {/* --- DIMENSION: lower arm span (LAF to LAR) --- */}
      <DimLine
        x1={LAF.x} y1={Math.max(LAF.y, LAR.y) + 16}
        x2={LAR.x} y2={Math.max(LAF.y, LAR.y) + 16}
        label={`LA ${fmt(Math.abs(hp.laf[0] - hp.lar[0]), units)}`}
        offset={0}
        color={C.lowerArm}
      />

      {/* --- DIMENSION: Tire OD --- */}
      <DimLine
        x1={WC.x + sc * tireR + 10} y1={WC.y - sc * tireR}
        x2={WC.x + sc * tireR + 10} y2={WC.y + sc * tireR}
        label={`Ø${fmt(tireR * 2, units)}`}
        offset={0}
        color={C.dim}
      />

      {/* --- DIMENSION: IC distance (if IC visible) --- */}
      {icSvg && icDistMm > 0 && (
        <DimLine
          x1={WC.x} y1={WC.y}
          x2={icSvg.x} y2={icSvg.y}
          label={`IC ${fmt(icDistMm, units)}`}
          offset={-12}
          color={C.ic}
        />
      )}

      {/* --- CASTER ANGLE annotation --- */}
      {(() => {
        const kpSvgDX = UBJ.x - LBJ.x
        const kpSvgDY = UBJ.y - LBJ.y
        const kpSvgAngle = Math.atan2(kpSvgDY, kpSvgDX)
        const vertSvgAngle = -Math.PI / 2
        return (
          <AngleDim
            cx={LBJ.x} cy={LBJ.y}
            r={sc * 35}
            a1Rad={vertSvgAngle}
            a2Rad={kpSvgAngle}
            label={`CST ${fmtAngle(Math.abs(casterDeg))}`}
            color={C.caster}
          />
        )
      })()}
    </g>
  )
}

// ---------------------------------------------------------------------------
// Title block
// ---------------------------------------------------------------------------
function TitleBlock({
  viewLabel, corner, units,
}: {
  viewLabel: string; corner: string; units: string
}) {
  const y0 = H - 48
  return (
    <g>
      <rect x={MARGIN - 5} y={y0} width={W - 2 * MARGIN + 10} height={42}
        fill="#f8fafc" stroke={C.border} strokeWidth={1} />
      {/* Dividers */}
      <line x1={MARGIN + 160} y1={y0} x2={MARGIN + 160} y2={y0 + 42}
        stroke={C.border} strokeWidth={0.5} />
      <line x1={MARGIN + 360} y1={y0} x2={MARGIN + 360} y2={y0 + 42}
        stroke={C.border} strokeWidth={0.5} />
      {/* Mid divider */}
      <line x1={MARGIN - 5} y1={y0 + 21} x2={W - MARGIN + 5} y2={y0 + 21}
        stroke={C.border} strokeWidth={0.5} />

      {/* Titles */}
      <text x={MARGIN + 5} y={y0 + 9} fontSize={7} fill={C.chassis}
        style={{ fontFamily: 'monospace' }}>VIEW</text>
      <text x={MARGIN + 5} y={y0 + 18} fontSize={10} fill={C.title} fontWeight="bold"
        style={{ fontFamily: 'monospace' }}>{viewLabel}</text>

      <text x={MARGIN + 165} y={y0 + 9} fontSize={7} fill={C.chassis}
        style={{ fontFamily: 'monospace' }}>SIDE</text>
      <text x={MARGIN + 165} y={y0 + 18} fontSize={10} fill={C.title} fontWeight="bold"
        style={{ fontFamily: 'monospace' }}>{corner}</text>

      <text x={MARGIN + 365} y={y0 + 9} fontSize={7} fill={C.chassis}
        style={{ fontFamily: 'monospace' }}>UNITS</text>
      <text x={MARGIN + 365} y={y0 + 18} fontSize={10} fill={C.title} fontWeight="bold"
        style={{ fontFamily: 'monospace' }}>{units === 'in' ? 'INCHES' : 'MILLIMETERS'}</text>

      {/* Bottom row — legend */}
      <g style={{ fontFamily: 'monospace', fontSize: 7 }}>
        <circle cx={MARGIN + 12}  cy={y0 + 31} r={3} fill={C.lowerArm} />
        <text x={MARGIN + 18}  y={y0 + 35} fill={C.lowerArm}>A-Arms</text>
        <circle cx={MARGIN + 70}  cy={y0 + 31} r={3} fill={C.tierod}   />
        <text x={MARGIN + 76}  y={y0 + 35} fill={C.tierod}>Tie Rod</text>
        <circle cx={MARGIN + 128} cy={y0 + 31} r={3} fill={C.upright}  />
        <text x={MARGIN + 134} y={y0 + 35} fill={C.upright}>Kingpin</text>
        <circle cx={MARGIN + 185} cy={y0 + 31} r={3} fill={C.rc}       />
        <text x={MARGIN + 191} y={y0 + 35} fill={C.rc}>Roll Ctr</text>
        <circle cx={MARGIN + 243} cy={y0 + 31} r={3} fill={C.ic}       />
        <text x={MARGIN + 249} y={y0 + 35} fill={C.ic}>Instant Ctr</text>
        <circle cx={MARGIN + 320} cy={y0 + 31} r={3} fill={C.camber}   />
        <text x={MARGIN + 326} y={y0 + 35} fill={C.camber}>Camber</text>
        <circle cx={MARGIN + 374} cy={y0 + 31} r={3} fill={C.kpi}      />
        <text x={MARGIN + 380} y={y0 + 35} fill={C.kpi}>KPI</text>
        <circle cx={MARGIN + 403} cy={y0 + 31} r={3} fill={C.caster}   />
        <text x={MARGIN + 409} y={y0 + 35} fill={C.caster}>Caster</text>
      </g>
    </g>
  )
}

// ---------------------------------------------------------------------------
// Border and title
// ---------------------------------------------------------------------------
function DrawingBorder({ title }: { title: string }) {
  return (
    <g>
      <rect x={4} y={4} width={W - 8} height={H - 8}
        fill="none" stroke={C.border} strokeWidth={1.5} />
      <rect x={8} y={8} width={W - 16} height={H - 16}
        fill="none" stroke={C.border} strokeWidth={0.5} />
      <text x={W / 2} y={22} textAnchor="middle" fontSize={11} fill={C.title}
        fontWeight="bold" style={{ fontFamily: 'sans-serif', letterSpacing: 1 }}>
        {title}
      </text>
    </g>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
const VIEWS: { id: View; label: string; short: string }[] = [
  { id: 'front_axle',  label: 'Front Axle (Front View)', short: 'FRONT AXLE'  },
  { id: 'rear_axle',   label: 'Rear Axle (Front View)',  short: 'REAR AXLE'   },
  { id: 'front_side',  label: 'Front Axle (Side View)',  short: 'FRONT SIDE'  },
  { id: 'rear_side',   label: 'Rear Axle (Side View)',   short: 'REAR SIDE'   },
]

export function TwoDViewer() {
  const [activeView, setActiveView] = useState<View>('front_axle')

  const hardpoints = useSuspensionStore((s) => s.hardpoints)
  const metrics    = useSuspensionStore((s) => s.metrics)
  const wheels     = useSuspensionStore((s) => s.wheels)
  const units      = useSuspensionStore((s) => s.units)

  const hpFL = hardpoints.front_left
  const hpRL = hardpoints.rear_left
  const mF   = metrics.front
  const mR   = metrics.rear

  const currentView = VIEWS.find(v => v.id === activeView)!

  const handleExport = useCallback(() => {
    const svgEl = document.getElementById('twod-svg-main')
    if (!svgEl) return
    const svgStr = new XMLSerializer().serializeToString(svgEl)
    const blob   = new Blob([svgStr], { type: 'image/svg+xml' })
    const url    = URL.createObjectURL(blob)
    const a      = document.createElement('a')
    a.href = url
    a.download = `suspension_${activeView}.svg`
    a.click()
    URL.revokeObjectURL(url)
  }, [activeView])

  return (
    <div className="flex flex-col h-full bg-slate-50">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-200 bg-white flex-none">
        {/* View tabs */}
        <div className="flex rounded-lg overflow-hidden border border-violet-200 h-7">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              onClick={() => setActiveView(v.id)}
              className={cn(
                'px-3 text-[11px] font-medium transition-colors',
                activeView === v.id
                  ? 'bg-violet-600 text-white'
                  : 'text-violet-600 hover:bg-violet-50',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        {/* Export */}
        <button
          onClick={handleExport}
          className="flex items-center gap-1.5 text-[11px] text-violet-600
                     border border-violet-200 rounded-md px-2.5 py-1 hover:bg-violet-50
                     transition-colors"
        >
          <Download size={12} />
          Export SVG
        </button>
      </div>

      {/* Drawing area */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-4">
        <div className="bg-white shadow-xl rounded border border-slate-200"
          style={{ width: W, height: H }}>
          <svg
            id="twod-svg-main"
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            xmlns="http://www.w3.org/2000/svg"
            style={{ background: C.bg, display: 'block' }}
          >
            {/* Background */}
            <rect width={W} height={H} fill={C.bg} />

            {/* Drawing border */}
            <DrawingBorder title={currentView.short} />

            {/* Main view content */}
            <g transform="translate(0, 8)">
              {activeView === 'front_axle' && hpFL && (
                <AxleView
                  hp={hpFL}
                  metrics={mF}
                  wheels={wheels.front}
                  units={units}
                  label="FRONT AXLE"
                />
              )}
              {activeView === 'rear_axle' && hpRL && (
                <AxleView
                  hp={hpRL}
                  metrics={mR}
                  wheels={wheels.rear}
                  units={units}
                  label="REAR AXLE"
                />
              )}
              {activeView === 'front_side' && hpFL && hpRL && (
                <SideView
                  hpF={hpFL}
                  hpR={hpRL}
                  metricsF={mF}
                  metricsR={mR}
                  wheels={wheels}
                  units={units}
                  label="FRONT SIDE"
                  showFront={true}
                />
              )}
              {activeView === 'rear_side' && hpFL && hpRL && (
                <SideView
                  hpF={hpFL}
                  hpR={hpRL}
                  metricsF={mF}
                  metricsR={mR}
                  wheels={wheels}
                  units={units}
                  label="REAR SIDE"
                  showFront={false}
                />
              )}
            </g>

            {/* Title block (always on top) */}
            <TitleBlock
              viewLabel={currentView.short}
              corner="LEFT SIDE"
              units={units}
            />
          </svg>
        </div>
      </div>
    </div>
  )
}
