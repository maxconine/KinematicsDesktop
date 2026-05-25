/**
 * SetupPanel.tsx — Vehicle-level setup parameters (wheelbase, track, tire, race type).
 * Shown in the sidebar when the "3D Full Car" tab is active.
 */

import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import { mm2in, in2mm } from '@/lib/types'
import { Car, Layers3, Target, Scale, Sliders, MoveVertical } from 'lucide-react'

export function SetupPanel() {
  const setup         = useSuspensionStore((s) => s.setup)
  const updateSetup   = useSuspensionStore((s) => s.updateSetup)
  const solveAll      = useSuspensionStore((s) => s.solveAll)
  const viewport      = useSuspensionStore((s) => s.viewport)
  const setViewport   = useSuspensionStore((s) => s.setViewport)
  const balance       = useSuspensionStore((s) => s.balance)
  const updateBalance = useSuspensionStore((s) => s.updateBalance)
  const bodyMotion    = useSuspensionStore((s) => s.bodyMotion)
  const setBodyMotion = useSuspensionStore((s) => s.setBodyMotion)
  const units         = useSuspensionStore((s) => s.units)
  const cgHighlighted = useSuspensionStore((s) => s.cgHighlighted)

  const handleMm = (field: string, mm: number) => {
    updateSetup({ [field]: mm } as never)
    setTimeout(solveAll, 400)
  }

  // Convert display value → mm for storage
  const parseDim = (raw: string): number | null => {
    const v = parseFloat(raw)
    if (isNaN(v)) return null
    return units === 'in' ? in2mm(v) : v
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto custom-scroll">
      {/* Header */}
      <div className="px-3 pt-3 pb-2 border-b border-violet-100/80">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-fuchsia-100 flex items-center justify-center">
            <Car size={11} className="text-fuchsia-600" />
          </div>
          <span className="text-xs font-semibold text-violet-900">Vehicle Setup</span>
        </div>
      </div>

      {/* Race type */}
      <Section icon={<Target size={11} />} label="Race Configuration">
        <div className="flex rounded-lg overflow-hidden border border-violet-200/80 h-7 mx-3">
          {[
            { id: 'fsae_autocross', label: 'FSAE Autocross' },
            { id: 'endurance',      label: 'Endurance'      },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => updateSetup({ race_type: t.id as 'fsae_autocross' | 'endurance' })}
              className={cn(
                'flex-1 text-[11px] font-medium transition-colors',
                setup.race_type === t.id
                  ? 'bg-fuchsia-600 text-white'
                  : 'text-violet-600 hover:bg-violet-50',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Section>

      {/* Chassis dimensions — highlighted when CG sphere clicked in viewport */}
      <Section icon={<Layers3 size={11} />} label="Chassis Geometry" highlight={cgHighlighted}>
        <DimRow
          label="Wheelbase"
          mm={setup.wheelbase_mm}
          units={units}
          onChange={(mm) => handleMm('wheelbase_mm', mm)}
        />
        <DimRow
          label="Front Track"
          mm={setup.front_track_mm}
          units={units}
          onChange={(mm) => handleMm('front_track_mm', mm)}
        />
        <DimRow
          label="Rear Track"
          mm={setup.rear_track_mm}
          units={units}
          onChange={(mm) => handleMm('rear_track_mm', mm)}
        />
        <DimRow
          label="CG Height (Z)"
          mm={setup.cg_height_mm}
          units={units}
          onChange={(mm) => handleMm('cg_height_mm', mm)}
        />
        <DimRow
          label="CG Fore/Aft (X)"
          mm={setup.cg_x_offset_mm}
          units={units}
          onChange={(mm) => handleMm('cg_x_offset_mm', mm)}
        />
        <DimRow
          label="CG Lateral (Y)"
          mm={setup.cg_y_offset_mm}
          units={units}
          onChange={(mm) => handleMm('cg_y_offset_mm', mm)}
        />
      </Section>

      {/* Body motion simulation */}
      <Section icon={<MoveVertical size={11} />} label="Body Motion">
        <MotionRow
          label="Heave"
          value={bodyMotion.heave_mm}
          units={units}
          min={-100}
          max={100}
          step={1}
          onChange={(mm) => setBodyMotion({ heave_mm: mm })}
        />
        <MotionRow
          label="Roll"
          value={bodyMotion.roll_deg}
          units="deg"
          min={-15}
          max={15}
          step={0.5}
          onChange={(v) => setBodyMotion({ roll_deg: v })}
        />
        <MotionRow
          label="Pitch"
          value={bodyMotion.pitch_deg}
          units="deg"
          min={-10}
          max={10}
          step={0.5}
          onChange={(v) => setBodyMotion({ pitch_deg: v })}
        />
        <div className="px-3 pb-1">
          <button
            onClick={() => setBodyMotion({ heave_mm: 0, roll_deg: 0, pitch_deg: 0 })}
            className="w-full text-[10px] text-violet-500 hover:text-violet-700
                       border border-violet-200 hover:border-violet-400
                       rounded py-0.5 transition-colors"
          >
            Reset to neutral
          </button>
        </div>
      </Section>

      {/* Vehicle balance */}
      <Section icon={<Scale size={11} />} label="Weight Distribution">
        <PercentRow
          label="Front Weight"
          value={balance.weight_front_pct}
          onChange={(v) => updateBalance({ weight_front_pct: v })}
          rearLabel={`${(100 - balance.weight_front_pct).toFixed(1)}% Rear`}
        />
      </Section>

      {/* Brake bias */}
      <Section icon={<Sliders size={11} />} label="Brake Bias">
        <PercentRow
          label="Front Bias"
          value={balance.brake_front_pct}
          onChange={(v) => updateBalance({ brake_front_pct: v })}
          rearLabel={`${(100 - balance.brake_front_pct).toFixed(1)}% Rear`}
        />
      </Section>

      {/* Tire */}
      <Section icon={<span className="text-[10px]">⭕</span>} label="Tire Spec">
        <SpecRow label="Brand"    value={setup.tire.brand} />
        <SpecRow label="Model"    value={setup.tire.model} />
        <SpecRow label="OD"       value={`${setup.tire.od_inches}"`} />
        <SpecRow label="Width"    value={`${setup.tire.width_inches}"`} />
        <SpecRow label="Rim"      value={`${setup.tire.rim_inches}"`} />
        <SpecRow label="Compound" value={setup.tire.compound} />
        <SpecRow label="Weight"   value={`${setup.tire.weight_lbs} lbs`} />
      </Section>

      {/* Viewport overlays */}
      <Section icon={<span className="text-[10px]">👁</span>} label="Viewport Overlays">
        {[
          { key: 'showRollCenter',    label: 'Roll Center'     },
          { key: 'showInstantCenter', label: 'Instant Centers' },
          { key: 'showContactPatch',  label: 'Contact Patches' },
          { key: 'showCenterOfMass',  label: 'Center of Mass'  },
          { key: 'showAxes',          label: 'Axes Grid'       },
          { key: 'showWheelInternals',label: 'Wheel Internals' },
          { key: 'isOrthographic',    label: 'Orthographic Cam'},
        ].map((ov) => (
          <ToggleRow
            key={ov.key}
            label={ov.label}
            value={viewport[ov.key as keyof typeof viewport] as boolean}
            onChange={(v) => setViewport({ [ov.key]: v })}
          />
        ))}
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Small helper components
// ---------------------------------------------------------------------------

function Section({
  icon,
  label,
  children,
  highlight = false,
}: {
  icon: React.ReactNode
  label: string
  children: React.ReactNode
  highlight?: boolean
}) {
  return (
    <div className={cn('py-1.5 rounded-md transition-all duration-300', highlight && 'bg-amber-50 ring-1 ring-amber-300')}>
      <div className="flex items-center gap-1.5 px-3 pb-1">
        <span className={highlight ? 'text-amber-500' : 'text-violet-400'}>{icon}</span>
        <span className={cn('sidebar-section p-0', highlight && 'text-amber-700')}>{label}</span>
        {highlight && <span className="text-[9px] text-amber-500 ml-1 animate-pulse">← CG here</span>}
      </div>
      {children}
    </div>
  )
}

function DimRow({
  label, mm, onChange, units = 'mm',
}: { label: string; mm: number; onChange: (mm: number) => void; units?: string }) {
  const displayVal = units === 'in' ? mm2in(mm) : mm
  const step       = units === 'in' ? 0.01 : 1
  const unitLabel  = units === 'in' ? '"' : 'mm'
  const altLabel   = units === 'in'
    ? `${mm.toFixed(0)} mm`
    : `${mm2in(mm).toFixed(2)}"`

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-0.5 hover:bg-violet-50/40 rounded">
      <span className="text-xs text-violet-800 flex-1">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          step={step}
          value={displayVal.toFixed(units === 'in' ? 3 : 1)}
          onChange={(e) => {
            const v = parseFloat(e.target.value)
            if (!isNaN(v)) onChange(units === 'in' ? v * 25.4 : v)
          }}
          onFocus={(e) => e.target.select()}
          onClick={(e) => (e.target as HTMLInputElement).select()}
          className="input-coord w-20 text-right"
        />
        <span className="text-[9px] text-violet-400 w-5">{unitLabel}</span>
      </div>
      <span className="text-[9px] text-violet-400/60 font-mono">{altLabel}</span>
    </div>
  )
}

function MotionRow({
  label, value, onChange, min, max, step, units = 'mm',
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
  units?: string
}) {
  const isDeg = units === 'deg'
  const displayVal = isDeg ? value : (units === 'in' ? mm2in(value) : value)
  const displayMin = isDeg ? min  : (units === 'in' ? mm2in(min)  : min)
  const displayMax = isDeg ? max  : (units === 'in' ? mm2in(max)  : max)
  const displayStep = isDeg ? step : (units === 'in' ? step / 25.4 : step)

  const toStore = (v: number) => isDeg ? v : (units === 'in' ? v * 25.4 : v)
  const unitLabel = isDeg ? '°' : (units === 'in' ? '"' : 'mm')

  return (
    <div className="px-3 py-1">
      <div className="flex items-center justify-between mb-0.5">
        <span className="text-xs text-violet-800">{label}</span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            step={displayStep}
            min={displayMin}
            max={displayMax}
            value={displayVal.toFixed(isDeg ? 1 : (units === 'in' ? 3 : 1))}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!isNaN(v)) onChange(toStore(Math.max(displayMin, Math.min(displayMax, v))))
            }}
            onFocus={(e) => e.target.select()}
            onClick={(e) => (e.target as HTMLInputElement).select()}
            className="input-coord w-16 text-right text-[11px]"
          />
          <span className="text-[9px] text-violet-400">{unitLabel}</span>
        </div>
      </div>
      <input
        type="range"
        min={displayMin}
        max={displayMax}
        step={displayStep}
        value={displayVal}
        onChange={(e) => onChange(toStore(parseFloat(e.target.value)))}
        className="w-full h-1.5 rounded-full appearance-none bg-gradient-to-r
                   from-violet-400 to-indigo-300 cursor-pointer"
      />
    </div>
  )
}

function SpecRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-3 py-0.5">
      <span className="text-[10px] text-violet-500">{label}</span>
      <span className="text-[10px] font-mono font-medium text-violet-800">{value}</span>
    </div>
  )
}

function PercentRow({
  label, value, onChange, rearLabel,
}: { label: string; value: number; onChange: (v: number) => void; rearLabel: string }) {
  return (
    <div className="px-3 py-1.5">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-violet-800">{label}</span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            step={0.5}
            min={0}
            max={100}
            value={value.toFixed(1)}
            onChange={(e) => {
              const n = parseFloat(e.target.value)
              if (!isNaN(n)) onChange(Math.max(0, Math.min(100, n)))
            }}
            onFocus={(e) => e.target.select()}
            onClick={(e) => (e.target as HTMLInputElement).select()}
            className="input-coord w-14 text-right text-[11px]"
          />
          <span className="text-[9px] text-violet-400">%</span>
        </div>
      </div>
      {/* Slider */}
      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 rounded-full appearance-none bg-gradient-to-r
                   from-violet-500 to-indigo-400 cursor-pointer"
      />
      <div className="flex justify-between mt-0.5">
        <span className="text-[9px] text-violet-500 font-medium">Front</span>
        <span className="text-[9px] text-violet-400">{rearLabel}</span>
      </div>
    </div>
  )
}

function ToggleRow({
  label, value, onChange,
}: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div
      className="flex items-center justify-between px-3 py-1 hover:bg-violet-50/40 rounded cursor-pointer"
      onClick={() => onChange(!value)}
    >
      <span className="text-xs text-violet-800">{label}</span>
      <div className={cn(
        'w-8 h-4 rounded-full relative transition-colors',
        value ? 'bg-violet-500' : 'bg-violet-200',
      )}>
        <div className={cn(
          'absolute top-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-all',
          value ? 'left-4' : 'left-0.5',
        )} />
      </div>
    </div>
  )
}
