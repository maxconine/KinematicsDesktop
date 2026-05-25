/**
 * MetricsPanel.tsx — Right-side panel showing all computed kinematic metrics.
 *
 * Shows:
 *   - Static corner metrics (camber, toe, caster, KPI, scrub, trail, etc.)
 *   - Axle-level metrics (roll center height)
 *   - Full-car metrics (anti-dive, anti-squat, anti-lift)
 *   - Dynamic curves (bump steer, camber gain, Ackermann)
 * using Recharts for sparkline-style mini plots.
 */

import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn, fmtDeg, fmt } from '@/lib/utils'
import { mm2in } from '@/lib/types'
import type { CornerMetrics, AxleMetrics, DynamicMetrics } from '@/lib/types'
import { X } from 'lucide-react'
import {
  LineChart, Line, XAxis, YAxis,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts'

export function MetricsPanel() {
  const activeTab   = useSuspensionStore((s) => s.activeTab)
  const front       = useSuspensionStore((s) => s.metrics.front)
  const rear        = useSuspensionStore((s) => s.metrics.rear)
  const fullCar     = useSuspensionStore((s) => s.metrics.fullCar)
  const dynamic     = useSuspensionStore((s) => s.metrics.dynamic)
  const setMetrics  = useSuspensionStore((s) => s.setMetricsOpen)
  const units       = useSuspensionStore((s) => s.units)

  const axle = activeTab === 'rear' ? rear : front

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2 border-b border-violet-100/80 flex-none">
        <span className="text-xs font-semibold text-violet-900">Live Metrics</span>
        <button
          onClick={() => setMetrics(false)}
          className="w-5 h-5 flex items-center justify-center rounded
                     text-violet-400 hover:text-violet-700 hover:bg-violet-100/80 transition-colors"
        >
          <X size={12} />
        </button>
      </div>

      {/* Content scroll */}
      <div className="flex-1 overflow-y-auto custom-scroll pb-4">
        {activeTab !== 'fullcar' && axle && (
          <>
            <AxleSection title={activeTab === 'front' ? 'Front Axle' : 'Rear Axle'} axle={axle} isFront={activeTab === 'front'} units={units} />
          </>
        )}

        {activeTab === 'fullcar' && (
          <>
            {front && <AxleSection title="Front Axle" axle={front} isFront units={units} />}
            {rear  && <AxleSection title="Rear Axle"  axle={rear}  isFront={false} units={units} />}

            {/* Anti-geometry */}
            {fullCar && (
              <Section label="Anti-Geometry">
                <MetricRow label="Anti-Dive"  value={`${fullCar.anti_dive_pct.toFixed(1)}%`} target={[30, 70]} actual={fullCar.anti_dive_pct} />
                <MetricRow label="Anti-Squat" value={`${fullCar.anti_squat_pct.toFixed(1)}%`} target={[30, 80]} actual={fullCar.anti_squat_pct} />
                <MetricRow label="Anti-Lift"  value={`${fullCar.anti_lift_pct.toFixed(1)}%`}  target={[10, 50]} actual={fullCar.anti_lift_pct} />
              </Section>
            )}
          </>
        )}

        {/* Dynamic plots */}
        {dynamic.front_bump && <DynamicSection bump={dynamic.front_bump} steer={dynamic.steer_sweep} />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Axle section (left + right corners)
// ---------------------------------------------------------------------------

function AxleSection({ title, axle, isFront, units }: { title: string; axle: AxleMetrics; isFront: boolean; units: string }) {
  const fmtMm = (mm: number, dec = 1) =>
    units === 'in' ? `${mm2in(mm).toFixed(2)}"` : `${mm.toFixed(dec)} mm`

  return (
    <>
      <Section label={title}>
        {/* Roll center */}
        <MetricRow
          label="Roll Center Ht"
          value={fmtMm(axle.roll_center_height_mm)}
          sublabel={units === 'mm' ? `${mm2in(axle.roll_center_height_mm).toFixed(2)}"` : `${axle.roll_center_height_mm.toFixed(1)} mm`}
          target={units === 'in' ? [0, 80/25.4] : [0, 80]}
          actual={units === 'in' ? mm2in(axle.roll_center_height_mm) : axle.roll_center_height_mm}
        />
        <MetricRow label="Track Width" value={fmtMm(axle.track_width_mm)} />
      </Section>

      <Section label={`${title} — Left`}>
        <CornerSection m={axle.left} isFront={isFront} units={units} />
      </Section>
      <Section label={`${title} — Right`}>
        <CornerSection m={axle.right} isFront={isFront} units={units} />
      </Section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Corner metrics
// ---------------------------------------------------------------------------

function CornerSection({ m, isFront, units }: { m: CornerMetrics; isFront: boolean; units: string }) {
  const fmtMm = (mm: number) =>
    units === 'in' ? `${mm2in(mm).toFixed(3)}"` : `${mm.toFixed(1)} mm`

  return (
    <>
      <MetricRow label="Camber"              value={fmtDeg(m.camber_deg)}            target={[-2, 0]}     actual={m.camber_deg} />
      <MetricRow label="Toe"                 value={fmtDeg(m.toe_deg)}               target={[0, 0.3]}    actual={m.toe_deg} />
      <MetricRow label="Caster"              value={fmtDeg(m.caster_deg)}            target={[3, 7]}      actual={m.caster_deg} sublabel={isFront ? '' : 'N/A for rear'} />
      <MetricRow label="KPI"                 value={fmtDeg(m.kpi_deg)}               target={[8, 12]}     actual={m.kpi_deg} />
      <MetricRow
        label="Scrub Radius"
        value={fmtMm(m.scrub_radius_mm)}
        target={units === 'in' ? [10/25.4, 30/25.4] : [10, 30]}
        actual={units === 'in' ? mm2in(m.scrub_radius_mm) : m.scrub_radius_mm}
      />
      <MetricRow
        label="Mech Trail"
        value={fmtMm(m.mechanical_trail_mm)}
        target={units === 'in' ? [10/25.4, 25/25.4] : [10, 25]}
        actual={units === 'in' ? mm2in(m.mechanical_trail_mm) : m.mechanical_trail_mm}
      />
      <MetricRow label="Caster Offset" value={fmtMm(m.caster_offset_at_wc_mm)} />
      <MetricRow label="Spindle Length" value={fmtMm(m.spindle_length_mm)} sublabel={`${mm2in(m.spindle_length_mm).toFixed(2)}"`} />
      <MetricRow label="Steer Angle"   value={fmtDeg(m.steer_angle_deg)} />
      {isFront && (
        <MetricRow label="Steer Torque" value={`${m.steering_torque_nm.toFixed(2)} Nm`} target={[0, 8]} actual={Math.abs(m.steering_torque_nm)} />
      )}

      {/* Coordinate rows */}
      <div className="mt-1">
        <CoordRow label="Contact Patch"  pt={m.contact_patch}           units={units} />
        <CoordRow label="KP Ground Pt"   pt={m.steering_axis_ground_pt} units={units} />
        <CoordRow label="Instant Center" pt={m.instant_center}          units={units} />
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Dynamic plots
// ---------------------------------------------------------------------------

function DynamicSection({ bump, steer }: { bump: DynamicMetrics; steer: DynamicMetrics | null }) {
  const bumpData = bump.travel_mm.map((t, i) => ({
    t: parseFloat(t.toFixed(1)),
    camber: bump.camber_gain[i],
    toe:    bump.bump_steer[i],
    scrub:  bump.dynamic_scrub[i],
    kpi:    bump.dynamic_kpi[i],
  }))

  const steerData = steer
    ? steer.steer_angles.map((a, i) => ({
        a: parseFloat(a.toFixed(2)),
        ackermann: steer.ackermann_pct[i],
        cpMig:     steer.contact_patch_migration[i],
      }))
    : []

  return (
    <>
      <Section label="Camber Gain (Front)">
        <MiniChart
          data={bumpData}
          xKey="t"
          lines={[{ key: 'camber', color: '#8b5cf6', label: 'Camber (°)' }]}
          xLabel="Travel (mm)"
          referenceX={0}
        />
      </Section>

      <Section label="Bump Steer (Front)">
        <MiniChart
          data={bumpData}
          xKey="t"
          lines={[{ key: 'toe', color: '#06b6d4', label: 'Toe (°)' }]}
          xLabel="Travel (mm)"
          referenceX={0}
        />
      </Section>

      <Section label="Dynamic Scrub Radius">
        <MiniChart
          data={bumpData}
          xKey="t"
          lines={[{ key: 'scrub', color: '#f59e0b', label: 'Scrub (mm)' }]}
          xLabel="Travel (mm)"
        />
      </Section>

      {steer && (
        <Section label="Ackermann % vs Steer Angle">
          <MiniChart
            data={steerData}
            xKey="a"
            lines={[{ key: 'ackermann', color: '#10b981', label: 'Ackermann (%)' }]}
            xLabel="Inner Steer (°)"
            referenceY={100}
          />
        </Section>
      )}

      {steer && (
        <Section label="Contact Patch Migration">
          <MiniChart
            data={steerData}
            xKey="a"
            lines={[{ key: 'cpMig', color: '#ec4899', label: 'CP Y (mm)' }]}
            xLabel="Inner Steer (°)"
          />
        </Section>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Small reusable components
// ---------------------------------------------------------------------------

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-1">
      <p className="sidebar-section">{label}</p>
      {children}
    </div>
  )
}

function MetricRow({
  label,
  value,
  sublabel,
  target,
  actual,
}: {
  label:     string
  value:     string
  sublabel?: string
  target?:   [number, number]
  actual?:   number
}) {
  let status: 'good' | 'warn' | 'error' | 'neutral' = 'neutral'
  if (target !== undefined && actual !== undefined) {
    if (actual >= target[0] && actual <= target[1]) status = 'good'
    else if (actual < target[0] - (target[1] - target[0]) || actual > target[1] + (target[1] - target[0])) status = 'error'
    else status = 'warn'
  }

  return (
    <div className="metric-row mx-2 mb-0.5">
      <span className="metric-label">{label}</span>
      <div className="flex flex-col items-end">
        <span className={cn(
          'metric-value',
          status === 'good'  && 'metric-value-good',
          status === 'warn'  && 'metric-value-warn',
          status === 'error' && 'metric-value-error',
        )}>
          {value}
        </span>
        {sublabel && <span className="text-[8px] text-violet-400/60">{sublabel}</span>}
      </div>
    </div>
  )
}

function CoordRow({ label, pt, units = 'mm' }: { label: string; pt: [number, number, number]; units?: string }) {
  const f = (v: number) => units === 'in' ? mm2in(v).toFixed(2) : v.toFixed(1)
  const u = units === 'in' ? '"' : ''
  return (
    <div className="flex items-center gap-1 px-2 py-0.5">
      <span className="text-[9px] text-violet-400/80 w-20 flex-none">{label}</span>
      <span className="font-mono text-[9px] text-violet-700">
        [{f(pt[0])}{u}, {f(pt[1])}{u}, {f(pt[2])}{u}]
      </span>
    </div>
  )
}

function MiniChart({
  data,
  xKey,
  lines,
  xLabel,
  referenceX,
  referenceY,
}: {
  data:        Record<string, number>[]
  xKey:        string
  lines:       { key: string; color: string; label: string }[]
  xLabel:      string
  referenceX?: number
  referenceY?: number
}) {
  if (!data.length) return null

  return (
    <div className="px-2 pb-1">
      <ResponsiveContainer width="100%" height={80}>
        <LineChart data={data} margin={{ top: 4, right: 4, left: -28, bottom: 0 }}>
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 8, fill: '#a78bfa' }}
            label={{ value: xLabel, position: 'insideBottom', offset: -2, style: { fontSize: 7, fill: '#c4b5fd' } }}
          />
          <YAxis tick={{ fontSize: 8, fill: '#a78bfa' }} />
          <Tooltip
            contentStyle={{
              fontSize: 9,
              backgroundColor: 'rgba(255,255,255,0.96)',
              border: '1px solid #ddd6fe',
              borderRadius: 6,
              padding: '4px 8px',
            }}
          />
          {referenceX !== undefined && (
            <ReferenceLine x={referenceX} stroke="#ddd6fe" strokeDasharray="3 3" />
          )}
          {referenceY !== undefined && (
            <ReferenceLine y={referenceY} stroke="#86efac" strokeDasharray="3 3" />
          )}
          {lines.map((l) => (
            <Line
              key={l.key}
              type="monotone"
              dataKey={l.key}
              stroke={l.color}
              strokeWidth={1.5}
              dot={false}
              name={l.label}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
