/**
 * SteeringFolder.tsx — Accordion content for the "Steering" folder.
 *
 * Front-axle only. Shows:
 *   – Steering rack ratio (mm rack travel / deg steering wheel)
 *   – Estimated turning radius at full lock
 *   – Tierod inner / outer positions (tri, tro) — read-only derived display
 *   – Upright TRO mounting radius (distance from kingpin axis to TRO)
 */

import { useMemo } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'

type Axle = 'front' | 'rear'

interface Props { axle: Axle }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Distance between two SAE points */
function dist3(a: [number,number,number], b: [number,number,number]): number {
  return Math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2)
}

/** Distance from a point P to a line defined by two points A–B */
function distPointToLine(
  p: [number,number,number],
  a: [number,number,number],
  b: [number,number,number],
): number {
  const ab = [b[0]-a[0], b[1]-a[1], b[2]-a[2]]
  const ap = [p[0]-a[0], p[1]-a[1], p[2]-a[2]]
  // cross product ab × ap
  const cx = ab[1]*ap[2] - ab[2]*ap[1]
  const cy = ab[2]*ap[0] - ab[0]*ap[2]
  const cz = ab[0]*ap[1] - ab[1]*ap[0]
  const crossMag = Math.sqrt(cx*cx + cy*cy + cz*cz)
  const abMag    = Math.sqrt(ab[0]**2 + ab[1]**2 + ab[2]**2)
  if (abMag < 1e-6) return 0
  return crossMag / abMag
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function InfoRow({ label, value, unit = '', warn = false }: {
  label: string; value: string; unit?: string; warn?: boolean
}) {
  return (
    <div className="flex items-center gap-1 py-0.5">
      <span className="text-[11px] text-violet-600 flex-1 truncate">{label}</span>
      <span className={cn(
        'text-[11px] font-mono font-semibold',
        warn ? 'text-amber-600' : 'text-violet-900',
      )}>
        {value}
      </span>
      {unit && <span className="text-[10px] text-violet-400 w-6 shrink-0">{unit}</span>}
    </div>
  )
}

function RatioInput({
  value,
  onChange,
}: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="text-[11px] text-violet-700 flex-1">Rack Ratio</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          step={0.001}
          min={0.01}
          max={2}
          value={+value.toFixed(4)}
          onChange={(e) => {
            const n = parseFloat(e.target.value)
            if (!isNaN(n) && n > 0) onChange(n)
          }}
          onFocus={(e) => e.target.select()}
          onClick={(e) => (e.target as HTMLInputElement).select()}
          className="w-20 bg-violet-50 border border-violet-200 rounded text-[10px] px-1.5 py-0.5
                     text-right text-violet-900 outline-none focus:border-violet-500"
        />
        <span className="text-[10px] text-violet-400 whitespace-nowrap">mm/°</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export function SteeringFolder({ axle }: Props) {
  // Only front axle makes sense for steering; rear is shown but mostly read-only
  const hp          = useSuspensionStore((s) => s.hardpoints[axle === 'front' ? 'front_left' : 'rear_left'])
  const rackRatio   = useSuspensionStore((s) => s.steeringRackRatio)
  const setRatio    = useSuspensionStore((s) => s.setSteeringRackRatio)
  const wheelbase   = useSuspensionStore((s) => s.setup.wheelbase_mm)
  const metrics     = useSuspensionStore((s) => axle === 'front' ? s.metrics.front : s.metrics.rear)
  const units       = useSuspensionStore((s) => s.units)

  const fmt = (mm: number) =>
    units === 'in' ? `${(mm / 25.4).toFixed(3)} in` : `${mm.toFixed(1)} mm`

  // Rack travel at full lock (180° steering input)
  const rackAtLock = rackRatio * 180

  // Turning radius: use solved wheel angles if available, else geometric estimate
  const turningRadius = useMemo(() => {
    if (metrics?.left.steer_angle_deg) {
      const innerDeg = Math.abs(metrics.left.steer_angle_deg)
      if (innerDeg > 0.1) return wheelbase / Math.tan((innerDeg * Math.PI) / 180)
    }
    // Estimate from rack travel and tierod geometry (simplified)
    const approxWheelDeg = (rackAtLock / dist3(hp.tri as [number,number,number], hp.tro as [number,number,number])) * (180 / Math.PI)
    if (approxWheelDeg > 0.1) return wheelbase / Math.tan((approxWheelDeg * Math.PI) / 180)
    return null
  }, [metrics, wheelbase, rackAtLock, hp])

  // Tierod length
  const tierodLength = dist3(hp.tri as [number,number,number], hp.tro as [number,number,number])

  // TRO mounting radius: distance from kingpin axis (LBJ–UBJ) to TRO
  const uprightMountRadius = distPointToLine(
    hp.tro as [number,number,number],
    hp.lbj as [number,number,number],
    hp.ubj as [number,number,number],
  )

  // Kingpin axis length (LBJ to UBJ distance)
  const kpLength = dist3(hp.lbj as [number,number,number], hp.ubj as [number,number,number])

  // Inner tri position (rack end)
  const tri = hp.tri as [number,number,number]
  const tro = hp.tro as [number,number,number]

  const targetR = 3000  // mm
  const rNice   = turningRadius != null ? turningRadius / 1000 : null
  const tooLarge = rNice !== null && rNice > targetR / 1000 * 1.1

  return (
    <div className="px-3 py-2 space-y-1">

      {/* ── Rack ratio ── */}
      <div className="pb-1 border-b border-violet-100">
        <p className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider mb-1.5">
          Steering Rack
        </p>
        <RatioInput value={rackRatio} onChange={setRatio} />
        <InfoRow label="Rack at full lock (±180°)" value={rackAtLock.toFixed(1)} unit="mm" />
      </div>

      {/* ── Turning radius ── */}
      <div className="pb-1 border-b border-violet-100">
        <p className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider mb-1.5">
          Turning Radius
        </p>
        <InfoRow
          label="At full lock"
          value={rNice != null ? rNice.toFixed(2) : '—'}
          unit="m"
          warn={tooLarge}
        />
        <InfoRow label="Target" value="3.00" unit="m" />
        {tooLarge && (
          <p className="text-[10px] text-amber-600 mt-1">
            ↑ Increase rack ratio to tighten turn radius
          </p>
        )}
      </div>

      {/* ── Tierod geometry ── */}
      <div className="pb-1 border-b border-violet-100">
        <p className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider mb-1.5">
          Tierod
        </p>
        <InfoRow label="Tierod length" value={fmt(tierodLength)} />
        <InfoRow label="Inner (TRI) X" value={fmt(tri[0])} />
        <InfoRow label="Inner (TRI) Y" value={fmt(tri[1])} />
        <InfoRow label="Inner (TRI) Z" value={fmt(tri[2])} />
        <InfoRow label="Outer (TRO) X" value={fmt(tro[0])} />
        <InfoRow label="Outer (TRO) Y" value={fmt(tro[1])} />
        <InfoRow label="Outer (TRO) Z" value={fmt(tro[2])} />
      </div>

      {/* ── Upright mounting ── */}
      <div>
        <p className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider mb-1.5">
          Upright / Knuckle
        </p>
        <InfoRow label="Kingpin axis length" value={fmt(kpLength)} />
        <InfoRow label="TRO mount radius" value={fmt(uprightMountRadius)} />
        <p className="text-[10px] text-violet-400 mt-1 leading-tight">
          Adjust TRI/TRO positions in the Double A-Arm → Steering hardpoints above.
        </p>
      </div>
    </div>
  )
}
