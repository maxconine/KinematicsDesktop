/**
 * TwoDViewer.tsx — Engineering 2D drawings of the suspension geometry.
 *
 * Shows four views:
 *   Front View (Front Axle) — looking from +X, i.e. in the Y-Z plane
 *   Rear View  (Rear Axle)  — looking from +X, in the Y-Z plane
 *   Side View  (Left side)  — looking from -Y, i.e. in the X-Z plane
 *
 * All dimensions are labeled so the drawing can be used as reference for CAD.
 *
 * Coordinate system: SAE
 *   X = forward
 *   Y = left (positive = driver's left)
 *   Z = up
 */

import { useState, useCallback } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import type { HardpointData } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Download } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type View = 'front_front' | 'front_rear' | 'side_left' | 'side_right'

// ---------------------------------------------------------------------------
// Drawing constants
// ---------------------------------------------------------------------------
const MARGIN  = 60   // px around drawing
const DIM_GAP = 18   // gap between drawing edge and dimension line
const TICK    = 5    // tick mark half-length
const ARROW   = 8    // arrowhead size

// Drawing colors — engineering drawing style
const C = {
  bg:        '#f8f9fb',
  grid:      '#e5e7eb',
  border:    '#374151',
  part:      '#1e293b',
  dim:       '#2563eb',
  dimText:   '#1d4ed8',
  label:     '#7c3aed',
  labelText: '#6d28d9',
  rc:        '#ec4899',
  ic:        '#06b6d4',
  ground:    '#9ca3af',
  title:     '#111827',
  accent:    '#7c3aed',
}

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------
function dist2(a: [number,number], b: [number,number]): number {
  return Math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2)
}

// ---------------------------------------------------------------------------
// SVG primitive helpers
// ---------------------------------------------------------------------------
function dimLine(
  x1: number, y1: number,
  x2: number, y2: number,
  label: string,
  offset = 0,        // perpendicular offset from the segment midpoint
  side: 'h' | 'v' | 'auto' = 'auto',
) {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const perp  = angle + Math.PI / 2
  const cos   = Math.cos(perp)
  const sin   = Math.sin(perp)

  const ox1 = x1 + cos * offset,  oy1 = y1 + sin * offset
  const ox2 = x2 + cos * offset,  oy2 = y2 + sin * offset
  const mx   = (ox1 + ox2) / 2,   my  = (oy1 + oy2) / 2

  // Arrowheads
  const cos0 = Math.cos(angle), sin0 = Math.sin(angle)
  const a1 = `${ox1 + cos0*ARROW - sin0*ARROW*0.4},${oy1 + sin0*ARROW + cos0*ARROW*0.4}`
  const a2 = `${ox1 + cos0*ARROW + sin0*ARROW*0.4},${oy1 + sin0*ARROW - cos0*ARROW*0.4}`
  const b1 = `${ox2 - cos0*ARROW - sin0*ARROW*0.4},${oy2 - sin0*ARROW + cos0*ARROW*0.4}`
  const b2 = `${ox2 - cos0*ARROW + sin0*ARROW*0.4},${oy2 - sin0*ARROW - cos0*ARROW*0.4}`

  // Text angle — keep text readable
  let textAngle = (angle * 180) / Math.PI
  if (textAngle > 90 || textAngle < -90) textAngle += 180

  return (
    <g stroke={C.dim} fill={C.dim} strokeWidth={0.8}>
      {/* Extension lines */}
      <line x1={x1} y1={y1} x2={ox1} y2={oy1} strokeDasharray="3,2" strokeWidth={0.6} />
      <line x1={x2} y1={y2} x2={ox2} y2={oy2} strokeDasharray="3,2" strokeWidth={0.6} />
      {/* Dimension line */}
      <line x1={ox1} y1={oy1} x2={ox2} y2={oy2} />
      {/* Arrowheads */}
      <polygon points={`${ox1},${oy1} ${a1} ${a2}`} />
      <polygon points={`${ox2},${oy2} ${b1} ${b2}`} />
      {/* Label */}
      <text
        x={mx} y={my}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={9}
        fill={C.dimText}
        stroke="none"
        transform={`rotate(${textAngle}, ${mx}, ${my})`}
        style={{ fontFamily: 'monospace', fontWeight: 600 }}
      >
        {label}
      </text>
    </g>
  )
}

function pointLabel(
  x: number, y: number,
  label: string,
  dx = 8, dy = -8,
  color = C.labelText,
) {
  return (
    <g>
      <circle cx={x} cy={y} r={3.5} fill={color} stroke="white" strokeWidth={0.8} />
      <text
        x={x + dx} y={y + dy}
        fontSize={8.5}
        fill={color}
        stroke="none"
        style={{ fontFamily: 'monospace', fontWeight: 700 }}
      >
        {label}
      </text>
    </g>
  )
}

function groundLine(x1: number, x2: number, y: number) {
  const hatch = []
  for (let x = x1; x < x2; x += 12) {
    hatch.push(<line key={x} x1={x} y1={y} x2={x - 8} y2={y + 10} stroke={C.ground} strokeWidth={0.8} />)
  }
  return (
    <g>
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={C.ground} strokeWidth={1.5} />
      {hatch}
      <text x={(x1+x2)/2} y={y+16} textAnchor="middle" fontSize={8} fill={C.ground} style={{ fontFamily: 'sans-serif' }}>
        GROUND PLANE
      </text>
    </g>
  )
}

// ---------------------------------------------------------------------------
// Front / Rear view (Y-Z plane)
// ---------------------------------------------------------------------------
interface FrontViewProps {
  hpL: HardpointData
  hpR: HardpointData
  axle: 'front' | 'rear'
  rollCenterZ?: number
  rollCenterY?: number
}

function FrontView({ hpL, hpR, axle, rollCenterZ, rollCenterY }: FrontViewProps) {
  // Canvas size
  const W = 680, H = 480

  // ---- Determine scale from geometry ----
  // Y axis = left/right (SAE Y), Z axis = up (SAE Z)
  // We'll show both left and right corners

  // Collect all points from both sides
  const joints = ['uaf','uar','ubj','laf','lar','lbj','tri','tro','wc'] as const
  const allY: number[] = []
  const allZ: number[] = []
  for (const j of joints) {
    const pL = hpL[j] as [number,number,number]
    const pR = hpR[j] as [number,number,number]
    allY.push(pL[1], pR[1])
    allZ.push(pL[2], pR[2])
  }
  // Include roll center
  if (rollCenterZ !== undefined) allZ.push(rollCenterZ, 0)
  if (rollCenterY !== undefined) allY.push(rollCenterY)

  // Include tire radius
  const tireTop = hpL.wc[2] + hpL.tire_radius
  allZ.push(tireTop)

  const minY = Math.min(...allY) - 40
  const maxY = Math.max(...allY) + 40
  const minZ = -30   // slightly below ground
  const maxZ = Math.max(...allZ) + 60

  const drawW = W - 2 * MARGIN
  const drawH = H - 2 * MARGIN - 40   // reserve space for title

  const sy = (y: number) => MARGIN + drawW * (1 - (y - minY) / (maxY - minY))
  const sz = (z: number) => MARGIN + 20 + drawH * (1 - (z - minZ) / (maxZ - minZ))

  // Project functions: in front view, horizontal = Y, vertical = Z
  const px = (y: number) => sy(y)
  const py = (z: number) => sz(z)

  // Point helpers
  const pt = (hp: HardpointData, j: keyof HardpointData) => {
    const p = hp[j] as [number,number,number]
    return { x: px(p[1]), y: py(p[2]), raw: p }
  }

  const L = (j: keyof HardpointData) => pt(hpL, j)
  const R = (j: keyof HardpointData) => pt(hpR, j)

  // Ground Y position
  const groundY = py(0)

  // Tire geometry
  const tireR = hpL.tire_radius
  const wcL = L('wc'), wcR = R('wc')
  const tireScale = drawW / (maxY - minY) * tireR

  return (
    <svg width={W} height={H} xmlns="http://www.w3.org/2000/svg"
      style={{ background: C.bg, border: `1px solid ${C.border}` }}>

      {/* Title block */}
      <text x={W/2} y={18} textAnchor="middle" fontSize={12} fontWeight={700}
        fill={C.title} style={{ fontFamily: 'sans-serif' }}>
        {axle.toUpperCase()} AXLE — FRONT VIEW (Y-Z PLANE)
      </text>

      {/* Grid */}
      {Array.from({ length: 10 }).map((_, i) => {
        const y = minY + (i / 9) * (maxY - minY)
        return <line key={`gy${i}`} x1={px(y)} y1={MARGIN+20} x2={px(y)} y2={H-MARGIN}
          stroke={C.grid} strokeWidth={0.5} />
      })}
      {Array.from({ length: 8 }).map((_, i) => {
        const z = minZ + (i / 7) * (maxZ - minZ)
        return <line key={`gz${i}`} x1={MARGIN} y1={py(z)} x2={W-MARGIN} y2={py(z)}
          stroke={C.grid} strokeWidth={0.5} />
      })}

      {/* Centreline */}
      <line x1={px(0)} y1={MARGIN+20} x2={px(0)} y2={groundY}
        stroke={C.ground} strokeWidth={0.8} strokeDasharray="6,3" />
      <text x={px(0)} y={MARGIN+30} textAnchor="middle" fontSize={8} fill={C.ground}
        style={{ fontFamily: 'sans-serif' }}>CL</text>

      {/* Ground line */}
      {groundLine(MARGIN, W-MARGIN, groundY)}

      {/* ── Left corner ── */}
      {/* Lower A-arm */}
      <line x1={L('laf').x} y1={L('laf').y} x2={L('lbj').x} y2={L('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      <line x1={L('lar').x} y1={L('lar').y} x2={L('lbj').x} y2={L('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      {/* Upper A-arm */}
      <line x1={L('uaf').x} y1={L('uaf').y} x2={L('ubj').x} y2={L('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={L('uar').x} y1={L('uar').y} x2={L('ubj').x} y2={L('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      {/* Upright */}
      <line x1={L('lbj').x} y1={L('lbj').y} x2={L('ubj').x} y2={L('ubj').y}
        stroke={C.accent} strokeWidth={2} strokeLinecap="round" />
      {/* Tierod */}
      <line x1={L('tri').x} y1={L('tri').y} x2={L('tro').x} y2={L('tro').y}
        stroke="#4f46e5" strokeWidth={1.8} strokeLinecap="round" />
      {/* Tire circle */}
      <circle cx={wcL.x} cy={wcL.y} r={tireScale}
        stroke={C.part} strokeWidth={2} fill="none" />

      {/* ── Right corner ── */}
      <line x1={R('laf').x} y1={R('laf').y} x2={R('lbj').x} y2={R('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      <line x1={R('lar').x} y1={R('lar').y} x2={R('lbj').x} y2={R('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      <line x1={R('uaf').x} y1={R('uaf').y} x2={R('ubj').x} y2={R('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={R('uar').x} y1={R('uar').y} x2={R('ubj').x} y2={R('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={R('lbj').x} y1={R('lbj').y} x2={R('ubj').x} y2={R('ubj').y}
        stroke={C.accent} strokeWidth={2} strokeLinecap="round" />
      <line x1={R('tri').x} y1={R('tri').y} x2={R('tro').x} y2={R('tro').y}
        stroke="#4f46e5" strokeWidth={1.8} strokeLinecap="round" />
      <circle cx={wcR.x} cy={wcR.y} r={tireScale}
        stroke={C.part} strokeWidth={2} fill="none" />

      {/* ── Cross links (chassis) ── */}
      <line x1={L('laf').x} y1={L('laf').y} x2={R('laf').x} y2={R('laf').y}
        stroke={C.grid} strokeWidth={1.2} strokeDasharray="4,3" />
      <line x1={L('uaf').x} y1={L('uaf').y} x2={R('uaf').x} y2={R('uaf').y}
        stroke={C.grid} strokeWidth={1.2} strokeDasharray="4,3" />

      {/* ── Joint labels — Left ── */}
      {pointLabel(L('ubj').x, L('ubj').y, 'UBJ', 6, -10, C.labelText)}
      {pointLabel(L('lbj').x, L('lbj').y, 'LBJ', 6, 10, C.labelText)}
      {pointLabel(L('uaf').x, L('uaf').y, 'UAF', -22, -6, C.labelText)}
      {pointLabel(L('laf').x, L('laf').y, 'LAF', -22, 8, C.labelText)}
      {pointLabel(L('tro').x, L('tro').y, 'TRO', 6, 10, '#4f46e5')}
      {pointLabel(L('tri').x, L('tri').y, 'TRI', 4, 10, '#4f46e5')}
      {pointLabel(L('wc').x, L('wc').y, 'WC', 6, -8, C.part)}

      {/* ── Joint labels — Right ── */}
      {pointLabel(R('ubj').x, R('ubj').y, 'UBJ', -28, -10, C.labelText)}
      {pointLabel(R('lbj').x, R('lbj').y, 'LBJ', -28, 10, C.labelText)}
      {pointLabel(R('uaf').x, R('uaf').y, 'UAF', 8, -6, C.labelText)}
      {pointLabel(R('laf').x, R('laf').y, 'LAF', 8, 8, C.labelText)}
      {pointLabel(R('tro').x, R('tro').y, 'TRO', -32, 10, '#4f46e5')}
      {pointLabel(R('tri').x, R('tri').y, 'TRI', -28, 10, '#4f46e5')}

      {/* ── Roll center ── */}
      {rollCenterZ !== undefined && (() => {
        const rcY = rollCenterY ?? 0
        const rcx = px(rcY), rcy = py(rollCenterZ)
        return (
          <g>
            <circle cx={rcx} cy={rcy} r={7}
              fill={C.rc} stroke="white" strokeWidth={1.5} opacity={0.9} />
            <text x={rcx + 10} y={rcy - 4} fontSize={9} fontWeight={700}
              fill={C.rc} style={{ fontFamily: 'monospace' }}>
              RC
            </text>
            <text x={rcx + 10} y={rcy + 7} fontSize={8}
              fill={C.rc} style={{ fontFamily: 'monospace' }}>
              Z={rollCenterZ.toFixed(0)} mm
            </text>
            {/* Dimension to ground */}
            {dimLine(rcx, rcy, rcx, groundY, `${rollCenterZ.toFixed(0)} mm`, -30, 'v')}
          </g>
        )
      })()}

      {/* ── Dimensions ── */}
      {/* Track width */}
      {dimLine(wcL.x, groundY + DIM_GAP*2, wcR.x, groundY + DIM_GAP*2,
        `TRACK ${Math.abs((hpL.wc as [number,number,number])[1] - (hpR.wc as [number,number,number])[1]).toFixed(0)} mm`, 0, 'h')}

      {/* Left: ride height (WC to ground) */}
      {dimLine(wcL.x + tireScale + DIM_GAP, groundY, wcL.x + tireScale + DIM_GAP, wcL.y,
        `${(hpL.wc as [number,number,number])[2].toFixed(0)}`, 0, 'v')}

      {/* Upper ball joint height (left) */}
      {dimLine(L('ubj').x - DIM_GAP*1.5, L('ubj').y, L('ubj').x - DIM_GAP*1.5, groundY,
        `${(hpL.ubj as [number,number,number])[2].toFixed(0)} mm`, 0, 'v')}

      {/* Lower ball joint height (left) */}
      {dimLine(L('lbj').x - DIM_GAP*3.5, L('lbj').y, L('lbj').x - DIM_GAP*3.5, groundY,
        `${(hpL.lbj as [number,number,number])[2].toFixed(0)} mm`, 0, 'v')}

      {/* KP axis indicator */}
      <line x1={L('lbj').x} y1={L('lbj').y} x2={L('ubj').x} y2={L('ubj').y}
        stroke="#f59e0b" strokeWidth={0.8} strokeDasharray="3,2" opacity={0.6} />

      {/* Axis labels */}
      <text x={W - MARGIN + 4} y={py(0)} fontSize={8} fill={C.dimText}
        dominantBaseline="middle" style={{ fontFamily: 'monospace' }}>Z=0</text>
      <text x={px(0) - 4} y={MARGIN + 32} fontSize={8} fill={C.dimText}
        textAnchor="end" style={{ fontFamily: 'monospace' }}>Y=0</text>

      {/* Legend */}
      <g transform={`translate(${MARGIN}, ${H - MARGIN + 12})`}>
        <rect x={0} y={-2} width={W-2*MARGIN} height={20} fill="none" stroke={C.border} strokeWidth={0.4} />
        <line x1={4} y1={8} x2={20} y2={8} stroke={C.part} strokeWidth={3} />
        <text x={24} y={10} fontSize={8} fill={C.part} style={{ fontFamily: 'sans-serif' }}>Lower A-Arm</text>
        <line x1={90} y1={8} x2={106} y2={8} stroke={C.part} strokeWidth={2.5} />
        <text x={110} y={10} fontSize={8} fill={C.part} style={{ fontFamily: 'sans-serif' }}>Upper A-Arm</text>
        <line x1={182} y1={8} x2={198} y2={8} stroke={C.accent} strokeWidth={2} />
        <text x={202} y={10} fontSize={8} fill={C.accent} style={{ fontFamily: 'sans-serif' }}>Upright (KP)</text>
        <line x1={270} y1={8} x2={286} y2={8} stroke="#4f46e5" strokeWidth={1.8} />
        <text x={290} y={10} fontSize={8} fill="#4f46e5" style={{ fontFamily: 'sans-serif' }}>Tierod</text>
        <circle cx={352} cy={8} r={5} fill={C.rc} />
        <text x={360} y={10} fontSize={8} fill={C.rc} style={{ fontFamily: 'sans-serif' }}>Roll Center</text>
        <text x={W - 2*MARGIN - 4} y={10} fontSize={7} fill={C.dimText} textAnchor="end"
          style={{ fontFamily: 'monospace' }}>
          SAE COORDS [mm] | VIEW: +X → screen
        </text>
      </g>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Side view (X-Z plane)
// ---------------------------------------------------------------------------
interface SideViewProps {
  hp: HardpointData
  side: 'left' | 'right'
  axle: 'front' | 'rear'
  icX?: number
  icZ?: number
}

function SideView({ hp, side, axle, icX, icZ }: SideViewProps) {
  const W = 680, H = 420

  // Collect all points
  const joints = ['uaf','uar','ubj','laf','lar','lbj','tri','tro','wc'] as const
  const allX: number[] = [], allZ: number[] = []
  for (const j of joints) {
    const p = hp[j] as [number,number,number]
    allX.push(p[0])
    allZ.push(p[2])
  }
  if (icX !== undefined) allX.push(icX)
  if (icZ !== undefined) allZ.push(icZ)
  allZ.push(hp.wc[2] + hp.tire_radius)

  const padX = 120, padZ = 60
  const minX = Math.min(...allX) - padX
  const maxX = Math.max(...allX) + padX
  const minZ = -30
  const maxZ = Math.max(...allZ) + padZ

  const drawW = W - 2 * MARGIN
  const drawH = H - 2 * MARGIN - 40

  const px = (x: number) => MARGIN + drawW * (x - minX) / (maxX - minX)
  const py = (z: number) => MARGIN + 20 + drawH * (1 - (z - minZ) / (maxZ - minZ))

  const pt = (j: keyof HardpointData) => {
    const p = hp[j] as [number,number,number]
    return { x: px(p[0]), y: py(p[2]), raw: p }
  }

  const groundY = py(0)
  const tireScale = drawH / (maxZ - minZ) * hp.tire_radius

  // Wheel center
  const wc = pt('wc')
  const wcR = drawW / (maxX - minX) * hp.tire_radius

  return (
    <svg width={W} height={H} xmlns="http://www.w3.org/2000/svg"
      style={{ background: C.bg, border: `1px solid ${C.border}` }}>

      {/* Title */}
      <text x={W/2} y={18} textAnchor="middle" fontSize={12} fontWeight={700}
        fill={C.title} style={{ fontFamily: 'sans-serif' }}>
        {axle.toUpperCase()} AXLE — SIDE VIEW ({side.toUpperCase()} | X-Z PLANE)
      </text>

      {/* Grid */}
      {Array.from({ length: 10 }).map((_, i) => {
        const x = minX + (i / 9) * (maxX - minX)
        return <line key={`gx${i}`} x1={px(x)} y1={MARGIN+20} x2={px(x)} y2={H-MARGIN}
          stroke={C.grid} strokeWidth={0.5} />
      })}
      {Array.from({ length: 8 }).map((_, i) => {
        const z = minZ + (i / 7) * (maxZ - minZ)
        return <line key={`gz${i}`} x1={MARGIN} y1={py(z)} x2={W-MARGIN} y2={py(z)}
          stroke={C.grid} strokeWidth={0.5} />
      })}

      {/* Ground */}
      {groundLine(MARGIN, W-MARGIN, groundY)}

      {/* Lower A-arm */}
      <line x1={pt('laf').x} y1={pt('laf').y} x2={pt('lbj').x} y2={pt('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      <line x1={pt('lar').x} y1={pt('lar').y} x2={pt('lbj').x} y2={pt('lbj').y}
        stroke={C.part} strokeWidth={3} strokeLinecap="round" />
      {/* Upper A-arm */}
      <line x1={pt('uaf').x} y1={pt('uaf').y} x2={pt('ubj').x} y2={pt('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={pt('uar').x} y1={pt('uar').y} x2={pt('ubj').x} y2={pt('ubj').y}
        stroke={C.part} strokeWidth={2.5} strokeLinecap="round" />
      {/* Upright */}
      <line x1={pt('lbj').x} y1={pt('lbj').y} x2={pt('ubj').x} y2={pt('ubj').y}
        stroke={C.accent} strokeWidth={2.5} strokeLinecap="round" />
      {/* Tierod */}
      <line x1={pt('tri').x} y1={pt('tri').y} x2={pt('tro').x} y2={pt('tro').y}
        stroke="#4f46e5" strokeWidth={1.8} strokeLinecap="round" />
      {/* Tire */}
      <ellipse cx={wc.x} cy={wc.y} rx={wcR} ry={tireScale}
        stroke={C.part} strokeWidth={2} fill="none" />

      {/* Instant center */}
      {icX !== undefined && icZ !== undefined && (() => {
        const icx = px(icX), icy = py(icZ)
        return (
          <g>
            <circle cx={icx} cy={icy} r={6} fill={C.ic} stroke="white" strokeWidth={1.2} />
            <text x={icx + 9} y={icy - 4} fontSize={9} fontWeight={700}
              fill={C.ic} style={{ fontFamily: 'monospace' }}>IC</text>
            <text x={icx + 9} y={icy + 7} fontSize={8} fill={C.ic}
              style={{ fontFamily: 'monospace' }}>
              X={icX.toFixed(0)}, Z={icZ.toFixed(0)} mm
            </text>
            {/* Line from IC to contact patch */}
            <line x1={icx} y1={icy} x2={wc.x} y2={groundY}
              stroke={C.ic} strokeWidth={0.8} strokeDasharray="4,3" opacity={0.5} />
          </g>
        )
      })()}

      {/* Joint labels */}
      {pointLabel(pt('ubj').x, pt('ubj').y, 'UBJ', 6, -10, C.labelText)}
      {pointLabel(pt('lbj').x, pt('lbj').y, 'LBJ', 6, 10, C.labelText)}
      {pointLabel(pt('uaf').x, pt('uaf').y, 'UAF', -6, -12, C.labelText)}
      {pointLabel(pt('uar').x, pt('uar').y, 'UAR', 6, -12, C.labelText)}
      {pointLabel(pt('laf').x, pt('laf').y, 'LAF', -6, 12, C.labelText)}
      {pointLabel(pt('lar').x, pt('lar').y, 'LAR', 6, 12, C.labelText)}
      {pointLabel(pt('tro').x, pt('tro').y, 'TRO', 6, 10, '#4f46e5')}
      {pointLabel(pt('tri').x, pt('tri').y, 'TRI', -26, 10, '#4f46e5')}
      {pointLabel(pt('wc').x, pt('wc').y, 'WC', 6, -8, C.part)}

      {/* ── Dimensions ── */}

      {/* Wheelbase-relative X positions of LAF / LAR */}
      {dimLine(pt('laf').x, groundY + DIM_GAP*1.5, pt('lar').x, groundY + DIM_GAP*1.5,
        `${Math.abs((hp.lar as [number,number,number])[0] - (hp.laf as [number,number,number])[0]).toFixed(0)} mm`, 0, 'h')}

      {/* UAF to UAR span */}
      {dimLine(pt('uaf').x, groundY + DIM_GAP*3, pt('uar').x, groundY + DIM_GAP*3,
        `${Math.abs((hp.uar as [number,number,number])[0] - (hp.uaf as [number,number,number])[0]).toFixed(0)} mm`, 0, 'h')}

      {/* Tire radius */}
      {dimLine(wc.x, wc.y + DIM_GAP*0.5, wc.x, groundY,
        `R=${hp.tire_radius.toFixed(0)} mm`, -DIM_GAP*2, 'v')}

      {/* UBJ height */}
      {dimLine(pt('ubj').x - DIM_GAP*2, pt('ubj').y, pt('ubj').x - DIM_GAP*2, groundY,
        `${(hp.ubj as [number,number,number])[2].toFixed(0)} mm`, 0, 'v')}

      {/* LBJ height */}
      {dimLine(pt('lbj').x - DIM_GAP*4, pt('lbj').y, pt('lbj').x - DIM_GAP*4, groundY,
        `${(hp.lbj as [number,number,number])[2].toFixed(0)} mm`, 0, 'v')}

      {/* Caster angle visual indicator */}
      {(() => {
        const kpDX = (hp.ubj as [number,number,number])[0] - (hp.lbj as [number,number,number])[0]
        const kpDZ = (hp.ubj as [number,number,number])[2] - (hp.lbj as [number,number,number])[2]
        const casterDeg = -(Math.atan2(kpDX, kpDZ) * 180 / Math.PI)
        return (
          <text x={MARGIN + 8} y={MARGIN + 36} fontSize={9} fill={C.dimText}
            style={{ fontFamily: 'monospace' }}>
            CASTER ≈ {casterDeg.toFixed(1)}°
          </text>
        )
      })()}

      {/* Axis labels */}
      <text x={W - MARGIN + 4} y={py(0)} fontSize={8} fill={C.dimText}
        dominantBaseline="middle" style={{ fontFamily: 'monospace' }}>Z=0</text>
      <text x={px(0)} y={MARGIN + 32} fontSize={8} fill={C.dimText}
        textAnchor="middle" style={{ fontFamily: 'monospace' }}>X={0}</text>

      {/* Legend */}
      <g transform={`translate(${MARGIN}, ${H - MARGIN + 12})`}>
        <rect x={0} y={-2} width={W-2*MARGIN} height={18} fill="none" stroke={C.border} strokeWidth={0.4} />
        <line x1={4} y1={7} x2={20} y2={7} stroke={C.part} strokeWidth={3} />
        <text x={24} y={9} fontSize={8} fill={C.part} style={{ fontFamily: 'sans-serif' }}>A-Arms</text>
        <line x1={70} y1={7} x2={86} y2={7} stroke={C.accent} strokeWidth={2.5} />
        <text x={90} y={9} fontSize={8} fill={C.accent} style={{ fontFamily: 'sans-serif' }}>Upright</text>
        <line x1={140} y1={7} x2={156} y2={7} stroke="#4f46e5" strokeWidth={1.8} />
        <text x={160} y={9} fontSize={8} fill="#4f46e5" style={{ fontFamily: 'sans-serif' }}>Tierod</text>
        <circle cx={210} cy={7} r={4} fill={C.ic} />
        <text x={218} y={9} fontSize={8} fill={C.ic} style={{ fontFamily: 'sans-serif' }}>Instant Center</text>
        <text x={W - 2*MARGIN - 4} y={9} fontSize={7} fill={C.dimText} textAnchor="end"
          style={{ fontFamily: 'monospace' }}>SAE COORDS [mm] | VIEW: +Y → screen</text>
      </g>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Export / copy helpers
// ---------------------------------------------------------------------------
function exportSVG(svgId: string, filename: string) {
  const el = document.getElementById(svgId)
  if (!el) return
  const blob = new Blob([el.outerHTML], { type: 'image/svg+xml' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// ---------------------------------------------------------------------------
// Coordinate table (for CAD reference)
// ---------------------------------------------------------------------------
function CoordsTable({ hp, label }: { hp: HardpointData; label: string }) {
  const joints: { key: keyof HardpointData; name: string }[] = [
    { key: 'uaf', name: 'Upper A-Arm Fore' },
    { key: 'uar', name: 'Upper A-Arm Aft' },
    { key: 'ubj', name: 'Upper Ball Joint' },
    { key: 'laf', name: 'Lower A-Arm Fore' },
    { key: 'lar', name: 'Lower A-Arm Aft' },
    { key: 'lbj', name: 'Lower Ball Joint' },
    { key: 'tri', name: 'Tierod Inner (Rack)' },
    { key: 'tro', name: 'Tierod Outer (Upright)' },
    { key: 'wc',  name: 'Wheel Center' },
  ]
  return (
    <div className="bg-white/80 border border-violet-200/80 rounded-lg overflow-hidden">
      <div className="px-3 py-1.5 bg-violet-50 border-b border-violet-100">
        <span className="text-[11px] font-semibold text-violet-800">{label} — Hardpoint Coordinates (SAE mm)</span>
      </div>
      <table className="w-full text-[10px] font-mono">
        <thead>
          <tr className="bg-violet-50/60">
            <th className="text-left px-2 py-1 text-violet-600">Point</th>
            <th className="text-right px-2 py-1 text-violet-600">X (fwd)</th>
            <th className="text-right px-2 py-1 text-violet-600">Y (left)</th>
            <th className="text-right px-2 py-1 text-violet-600">Z (up)</th>
          </tr>
        </thead>
        <tbody>
          {joints.map(({ key, name }) => {
            const p = hp[key] as [number,number,number]
            return (
              <tr key={key} className="border-t border-violet-50 hover:bg-violet-50/40">
                <td className="px-2 py-0.5 text-violet-700">{name}</td>
                <td className="px-2 py-0.5 text-right text-violet-900">{p[0].toFixed(2)}</td>
                <td className="px-2 py-0.5 text-right text-violet-900">{p[1].toFixed(2)}</td>
                <td className="px-2 py-0.5 text-right text-violet-900">{p[2].toFixed(2)}</td>
              </tr>
            )
          })}
          <tr className="border-t border-violet-100 bg-violet-50/40">
            <td className="px-2 py-0.5 text-violet-600">Tire Radius</td>
            <td className="px-2 py-0.5 text-right text-violet-900">—</td>
            <td className="px-2 py-0.5 text-right text-violet-900">—</td>
            <td className="px-2 py-0.5 text-right text-violet-900">{hp.tire_radius.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export function TwoDViewer() {
  const [activeView, setActiveView] = useState<View>('front_front')
  const hardpoints = useSuspensionStore((s) => s.hardpoints)
  const metrics    = useSuspensionStore((s) => s.metrics)

  const hp = {
    fl: hardpoints.front_left,
    fr: hardpoints.front_right,
    rl: hardpoints.rear_left,
    rr: hardpoints.rear_right,
  }

  const views: { id: View; label: string }[] = [
    { id: 'front_front', label: 'Front Axle — Front View' },
    { id: 'front_rear',  label: 'Rear Axle — Front View'  },
    { id: 'side_left',   label: 'Left Side View'           },
    { id: 'side_right',  label: 'Right Side View'          },
  ]

  const svgId = `svg-2d-${activeView}`

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gradient-to-br from-slate-50 via-violet-50/20 to-slate-50">
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-violet-200/60 bg-white/70 shrink-0">
        <div className="flex gap-1">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => setActiveView(v.id)}
              className={cn(
                'px-3 py-1 rounded-md text-[11px] font-medium transition-colors',
                activeView === v.id
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-violet-600 hover:bg-violet-100 border border-violet-200',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <button
          onClick={() => exportSVG(svgId, `${activeView}.svg`)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-50 border border-violet-200
                     text-[11px] font-medium text-violet-700 hover:bg-violet-100 transition-colors"
        >
          <Download size={12} />
          Export SVG
        </button>
        <p className="text-[10px] text-violet-400">
          SVG can be imported into Inkscape, Illustrator, or Fusion 360
        </p>
      </div>

      {/* ── Drawing area ── */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        <div id={svgId} className="mx-auto w-fit">
          {activeView === 'front_front' && (
            <FrontView
              hpL={hp.fl} hpR={hp.fr} axle="front"
              rollCenterZ={metrics.front?.roll_center_height_mm}
              rollCenterY={metrics.front?.roll_center_point[1]}
            />
          )}
          {activeView === 'front_rear' && (
            <FrontView
              hpL={hp.rl} hpR={hp.rr} axle="rear"
              rollCenterZ={metrics.rear?.roll_center_height_mm}
              rollCenterY={metrics.rear?.roll_center_point[1]}
            />
          )}
          {activeView === 'side_left' && (
            <SideView
              hp={hp.fl} side="left" axle="front"
              icX={metrics.front?.left.instant_center[0]}
              icZ={metrics.front?.left.instant_center[2]}
            />
          )}
          {activeView === 'side_right' && (
            <SideView
              hp={hp.fr} side="right" axle="front"
              icX={metrics.front?.right.instant_center[0]}
              icZ={metrics.front?.right.instant_center[2]}
            />
          )}
        </div>

        {/* ── Coordinate tables ── */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 max-w-5xl mx-auto">
          {(activeView === 'front_front' || activeView === 'side_left') && (
            <CoordsTable hp={hp.fl} label="Front Left" />
          )}
          {(activeView === 'front_front') && (
            <CoordsTable hp={hp.fr} label="Front Right" />
          )}
          {(activeView === 'front_rear') && (
            <>
              <CoordsTable hp={hp.rl} label="Rear Left" />
              <CoordsTable hp={hp.rr} label="Rear Right" />
            </>
          )}
          {activeView === 'side_right' && (
            <CoordsTable hp={hp.fr} label="Front Right" />
          )}
        </div>
      </div>
    </div>
  )
}
