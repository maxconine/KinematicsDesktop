/**
 * WheelsFolder.tsx — Accordion content for the "Wheels" folder.
 *
 * Per-axle, per-side wheel & tire configuration:
 *   – Auto-fill Hoosier 20.5×7.0-13 R20 defaults
 *   – Half track, positional offsets
 *   – Rim & tire dimensions
 *   – Static camber & toe
 *   – Per-side color pickers
 *   – Symmetry toggle (mirrors Left → Right)
 */

import { useState } from 'react'
import { ChevronDown, Zap, Copy } from 'lucide-react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { HOOSIER_R20_DEFAULTS } from '@/lib/types'
import { cn } from '@/lib/utils'

type Axle = 'front' | 'rear'
type Side = 'left' | 'right'

interface Props {
  axle: Axle
}

// ---------------------------------------------------------------------------
// Numeric field descriptor
// ---------------------------------------------------------------------------

interface FieldDef {
  key: string
  label: string
  unit: string    // always-mm display unit
  step: number
  min?: number
}

const DIMENSION_FIELDS: FieldDef[] = [
  { key: 'half_track_mm',          label: 'Half Track',      unit: 'mm', step: 1 },
  { key: 'offset_lateral_mm',      label: 'Offset Lateral',  unit: 'mm', step: 0.5 },
  { key: 'offset_longitudinal_mm', label: 'Offset Long.',    unit: 'mm', step: 0.5 },
  { key: 'offset_vertical_mm',     label: 'Offset Vert.',    unit: 'mm', step: 0.5 },
]

const TIRE_FIELDS: FieldDef[] = [
  { key: 'rim_diameter_mm',  label: 'Rim Diameter',   unit: 'mm', step: 1, min: 100 },
  { key: 'tire_diameter_mm', label: 'Tire OD',        unit: 'mm', step: 1, min: 100 },
  { key: 'tire_width_mm',    label: 'Section Width',  unit: 'mm', step: 1, min: 50  },
  { key: 'tread_width_mm',   label: 'Tread Width',    unit: 'mm', step: 1, min: 50  },
]

const ALIGNMENT_FIELDS: FieldDef[] = [
  { key: 'static_camber_deg', label: 'Static Camber', unit: '°', step: 0.05 },
  { key: 'static_toe_deg',    label: 'Static Toe',    unit: '°', step: 0.01 },
]

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ColorSwatch({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (hex: string) => void
}) {
  return (
    <div className="flex items-center gap-2 py-1">
      <label className="relative w-6 h-6 rounded cursor-pointer border border-violet-200 shadow-sm overflow-hidden shrink-0">
        <div className="w-full h-full" style={{ background: value }} />
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 opacity-0 cursor-pointer"
        />
      </label>
      <span className="text-[11px] text-violet-700 flex-1">{label}</span>
      <span className="text-[10px] text-violet-400 font-mono">{value.toUpperCase()}</span>
    </div>
  )
}

function NumericRow({
  label,
  unit,
  value,
  step,
  min,
  onChange,
  displayUnits,
}: FieldDef & {
  value: number
  onChange: (v: number) => void
  displayUnits: 'mm' | 'in'
}) {
  const isAngle = unit === '°'
  const toDisplay = (v: number) =>
    isAngle ? v : displayUnits === 'in' ? +(v / 25.4).toFixed(4) : +v.toFixed(2)
  const fromInput = (v: number) =>
    isAngle ? v : displayUnits === 'in' ? v * 25.4 : v
  const displayUnit = isAngle ? '°' : displayUnits

  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="text-[11px] text-violet-700 flex-1 truncate">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          step={isAngle ? step : displayUnits === 'in' ? 0.001 : step}
          min={min}
          value={toDisplay(value)}
          onChange={(e) => {
            const n = parseFloat(e.target.value)
            if (!isNaN(n)) onChange(fromInput(n))
          }}
          onFocus={(e) => e.target.select()}
          onClick={(e) => (e.target as HTMLInputElement).select()}
          className="w-20 bg-violet-50 border border-violet-200 rounded text-[10px] px-1.5 py-0.5
                     text-right text-violet-900 outline-none focus:border-violet-500"
        />
        <span className="text-[10px] text-violet-400 w-5 shrink-0">{displayUnit}</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Side panel (one side of the axle)
// ---------------------------------------------------------------------------

function SidePanel({ axle, side }: { axle: Axle; side: Side }) {
  const cfg           = useSuspensionStore((s) => s.wheels[axle][side])
  const autoSym       = useSuspensionStore((s) => s.wheels[axle].auto_symmetry)
  const updateWheel   = useSuspensionStore((s) => s.updateWheelConfig)
  const units         = useSuspensionStore((s) => s.units)

  const set = (key: string, v: number | string) =>
    updateWheel(axle, side, { [key]: v } as Parameters<typeof updateWheel>[2])

  const isRightMirrored = autoSym && side === 'right'

  return (
    <div className="px-2 py-1 space-y-0">
      {/* Auto-mirror banner */}
      {isRightMirrored && (
        <div className="flex items-center gap-1 px-2 py-1 mb-2 bg-amber-50 border border-amber-200 rounded text-[10px] text-amber-700">
          <Copy size={9} />
          Auto-mirrored from Left side
        </div>
      )}

      {/* Color */}
      <Section title="Colour" defaultOpen>
        <div className="px-2 py-1">
          <ColorSwatch
            label={`${side.charAt(0).toUpperCase() + side.slice(1)} Wheel`}
            value={cfg.color}
            onChange={(hex) => set('color', hex)}
          />
        </div>
      </Section>

      {/* Position */}
      <Section title="Position" defaultOpen>
        <div className="px-2 py-1">
          {DIMENSION_FIELDS.map((f) => (
            <NumericRow
              key={f.key}
              label={f.label}
              unit={f.unit}
              step={f.step}
              min={f.min}
              value={(cfg as unknown as Record<string, number>)[f.key]}
              onChange={(v) => set(f.key, v)}
              displayUnits={units}
            />
          ))}
        </div>
      </Section>

      {/* Dimensions */}
      <Section title="Tire Dimensions" defaultOpen>
        <div className="px-2 py-1">
          {TIRE_FIELDS.map((f) => (
            <NumericRow
              key={f.key}
              label={f.label}
              unit={f.unit}
              step={f.step}
              min={f.min}
              value={(cfg as unknown as Record<string, number>)[f.key]}
              onChange={(v) => set(f.key, v)}
              displayUnits={units}
            />
          ))}
        </div>
      </Section>

      {/* Alignment */}
      <Section title="Static Alignment" defaultOpen>
        <div className="px-2 py-1">
          {ALIGNMENT_FIELDS.map((f) => (
            <NumericRow
              key={f.key}
              label={f.label}
              unit={f.unit}
              step={f.step}
              min={f.min}
              value={(cfg as unknown as Record<string, number>)[f.key]}
              onChange={(v) => set(f.key, v)}
              displayUnits={units}
            />
          ))}
        </div>
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function WheelsFolder({ axle }: Props) {
  const [side, setSide] = useState<Side>('left')
  const autoSym         = useSuspensionStore((s) => s.wheels[axle].auto_symmetry)
  const setAutoSym      = useSuspensionStore((s) => s.setAutoSymmetry)
  const updateWheel     = useSuspensionStore((s) => s.updateWheelConfig)

  const fillHoosier = () => {
    const { color: lc, ...hoosier } = HOOSIER_R20_DEFAULTS
    const { color: rc } = useSuspensionStore.getState().wheels[axle].right
    updateWheel(axle, 'left',  { ...hoosier, color: HOOSIER_R20_DEFAULTS.color })
    updateWheel(axle, 'right', { ...hoosier, color: rc })
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-violet-100">
        {/* Hoosier auto-fill */}
        <button
          onClick={fillHoosier}
          className="flex items-center gap-1.5 px-2 py-1 rounded bg-violet-50 border border-violet-200
                     text-[10px] font-medium text-violet-700 hover:bg-violet-100 transition-colors"
        >
          <Zap size={10} />
          Hoosier 20.5×7-13 R20
        </button>

        {/* Symmetry toggle */}
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-violet-500">Symmetry</span>
          <ToggleSmall value={autoSym} onChange={(v) => setAutoSym(axle, v)} />
        </div>
      </div>

      {/* Side tabs */}
      <div className="flex mx-3 mt-2 mb-1 rounded-lg overflow-hidden border border-violet-200 h-6">
        {(['left', 'right'] as Side[]).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={cn(
              'flex-1 text-[10px] font-medium transition-colors',
              side === s
                ? 'bg-violet-600 text-white'
                : 'text-violet-500 hover:bg-violet-50',
            )}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      <SidePanel axle={axle} side={side} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-b border-violet-50">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 py-1 hover:bg-violet-50/60 transition-colors"
      >
        <ChevronDown
          size={10}
          className={cn('text-violet-300 transition-transform shrink-0', !open && '-rotate-90')}
        />
        <span className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider">
          {title}
        </span>
      </button>
      {open && <div>{children}</div>}
    </div>
  )
}

function ToggleSmall({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!value)}
      className={cn(
        'relative w-8 h-4 rounded-full transition-colors',
        value ? 'bg-violet-600' : 'bg-violet-200',
      )}
    >
      <div
        className={cn(
          'absolute top-0.5 w-3 h-3 bg-white rounded-full shadow-sm transition-transform',
          value ? 'translate-x-4' : 'translate-x-0.5',
        )}
      />
    </button>
  )
}
