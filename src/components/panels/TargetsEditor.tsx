/**
 * TargetsEditor.tsx — Input fields for the kinematic optimization targets.
 */

import { useSuspensionStore } from '@/stores/suspensionStore'
import type { OptimizationTargets } from '@/lib/types'
import { cn } from '@/lib/utils'

interface TargetsEditorProps {
  axle: 'front' | 'rear'
}

interface TargetField {
  key: keyof OptimizationTargets
  label: string
  unit: string
  step: number
  description: string
  nullable?: boolean
}

const FRONT_FIELDS: TargetField[] = [
  { key: 'camber_deg',          label: 'Static Camber',        unit: '°',   step: 0.1,  description: 'Negative = inboard lean',    nullable: true },
  { key: 'caster_deg',          label: 'Caster Angle',         unit: '°',   step: 0.1,  description: 'Positive = rearward lean',   nullable: true },
  { key: 'kpi_deg',             label: 'KPI',                  unit: '°',   step: 0.25, description: 'Kingpin inclination angle',  nullable: true },
  { key: 'scrub_radius_mm',     label: 'Scrub Radius',         unit: 'mm',  step: 1,    description: 'SAE J670 definition',        nullable: true },
  { key: 'mechanical_trail_mm', label: 'Mechanical Trail',     unit: 'mm',  step: 0.5,  description: 'Longitudinal pneumatic trail', nullable: true },
  { key: 'toe_deg',             label: 'Static Toe',           unit: '°',   step: 0.01, description: 'Positive = toe-in',          nullable: true },
]

const REAR_FIELDS: TargetField[] = [
  { key: 'camber_deg',          label: 'Static Camber',        unit: '°',   step: 0.1,  description: 'Negative = inboard lean',    nullable: true },
  { key: 'kpi_deg',             label: 'KPI',                  unit: '°',   step: 0.25, description: 'Kingpin inclination angle',  nullable: true },
  { key: 'scrub_radius_mm',     label: 'Scrub Radius',         unit: 'mm',  step: 1,    description: 'SAE J670 definition',        nullable: true },
  { key: 'toe_deg',             label: 'Static Toe',           unit: '°',   step: 0.01, description: 'Positive = toe-in',          nullable: true },
]

const WEIGHT_FIELDS: { key: keyof OptimizationTargets; label: string }[] = [
  { key: 'weight_camber', label: 'Camber' },
  { key: 'weight_caster', label: 'Caster' },
  { key: 'weight_kpi',    label: 'KPI'    },
  { key: 'weight_scrub',  label: 'Scrub'  },
  { key: 'weight_trail',  label: 'Trail'  },
  { key: 'weight_toe',    label: 'Toe'    },
]

export function TargetsEditor({ axle }: TargetsEditorProps) {
  const targets       = useSuspensionStore((s) => s.targets[axle])
  const updateTargets = useSuspensionStore((s) => s.updateTargets)

  const fields = axle === 'front' ? FRONT_FIELDS : REAR_FIELDS

  const handleChange = (key: keyof OptimizationTargets, raw: string) => {
    if (raw === '' || raw === '-') {
      updateTargets(axle, { [key]: null } as Partial<OptimizationTargets>)
      return
    }
    const v = parseFloat(raw)
    if (!isNaN(v)) {
      updateTargets(axle, { [key]: v } as Partial<OptimizationTargets>)
    }
  }

  return (
    <div className="flex flex-col gap-0.5">
      {/* Target values */}
      <p className="text-[9px] text-violet-400/80 px-3 pb-0.5 pt-1">
        Leave blank to exclude from optimization.
      </p>

      {fields.map((f) => {
        const value = targets[f.key]
        const isNull = value === null || value === undefined

        return (
          <div
            key={f.key}
            className="flex items-center justify-between gap-2 px-3 py-0.5
                       hover:bg-violet-50/50 rounded transition-colors group"
          >
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-medium text-violet-800">{f.label}</span>
              <span className="text-[8px] text-violet-400/70 truncate">{f.description}</span>
            </div>
            <div className="flex items-center gap-1 flex-none">
              {/* Null toggle */}
              {f.nullable && (
                <button
                  onClick={() => updateTargets(axle, { [f.key]: isNull ? 0 : null } as Partial<OptimizationTargets>)}
                  className={cn(
                    'text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors',
                    isNull
                      ? 'bg-violet-100 text-violet-500 hover:bg-violet-200'
                      : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100',
                  )}
                  title={isNull ? 'Enable this target' : 'Disable this target'}
                >
                  {isNull ? 'off' : 'on'}
                </button>
              )}
              <input
                type="number"
                step={f.step}
                value={isNull ? '' : (value as number).toFixed(f.step < 0.1 ? 3 : f.step < 1 ? 2 : 1)}
                placeholder="–"
                disabled={isNull}
                onChange={(e) => handleChange(f.key, e.target.value)}
                className={cn(
                  'input-coord w-20 text-right',
                  isNull && 'opacity-40 cursor-not-allowed',
                )}
              />
              <span className="text-[10px] text-violet-400/70 w-5">{f.unit}</span>
            </div>
          </div>
        )
      })}

      {/* Weight sliders */}
      <div className="mt-1.5 px-3">
        <span className="sidebar-section p-0">Optimizer Weights</span>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-1">
          {WEIGHT_FIELDS.filter(
            (wf) => axle === 'front' || !['weight_caster', 'weight_trail'].includes(wf.key)
          ).map((wf) => {
            const v = (targets[wf.key] as number) ?? 1.0
            return (
              <div key={wf.key} className="flex flex-col gap-0.5">
                <div className="flex justify-between items-center">
                  <span className="text-[9px] text-violet-500">{wf.label}</span>
                  <span className="font-mono text-[9px] text-violet-700">{v.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={5}
                  step={0.5}
                  value={v}
                  onChange={(e) =>
                    updateTargets(axle, { [wf.key]: parseFloat(e.target.value) } as Partial<OptimizationTargets>)
                  }
                  className="w-full h-1 accent-violet-500"
                />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
