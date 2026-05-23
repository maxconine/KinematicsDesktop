/**
 * AnalysisPanel.tsx — Full-car motion sweep analysis panel.
 *
 * Layout:
 *   Left column (sidebar): Profile editor (motion type, profile type, amplitude, etc.)
 *   Right column (main):   Result charts — Camber, Toe, Roll Centre, Scrub, KPI
 *
 * Mirrors the OptimumG-style analysis workflow:
 *   1. Pick motion type (Heave / Roll / Pitch / Steer / Warp)
 *   2. Set profile (Sine / Linear / Constant) + amplitude, frequency, steps
 *   3. Hit Run → backend computes sweep → charts populate
 */

import { useState } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer,
} from 'recharts'
import {
  Play, Loader2, ChevronDown, TrendingUp, BarChart3,
} from 'lucide-react'
import type { MotionType, ProfileType, AnalysisStepResult } from '@/lib/types'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MOTION_TYPES: { id: MotionType; label: string; desc: string }[] = [
  { id: 'heave',  label: 'Heave',  desc: 'All corners equal bump/droop' },
  { id: 'roll',   label: 'Roll',   desc: 'Left bump, right droop' },
  { id: 'pitch',  label: 'Pitch',  desc: 'Front bump, rear droop' },
  { id: 'steer',  label: 'Steer',  desc: 'Rack travel sweep' },
  { id: 'warp',   label: 'Warp',   desc: 'FL+RR bump / FR+RL droop' },
]

const PROFILE_TYPES: { id: ProfileType; label: string }[] = [
  { id: 'sine',     label: 'Sine'    },
  { id: 'linear',   label: 'Linear'  },
  { id: 'constant', label: 'Constant'},
]

// Chart definitions
const CHARTS = [
  {
    id: 'camber',
    title: 'Camber (°)',
    lines: [
      { key: 'front_left_camber',  name: 'FL', color: '#8b5cf6' },
      { key: 'front_right_camber', name: 'FR', color: '#a78bfa' },
      { key: 'rear_left_camber',   name: 'RL', color: '#4f46e5' },
      { key: 'rear_right_camber',  name: 'RR', color: '#818cf8' },
    ],
  },
  {
    id: 'toe',
    title: 'Toe (°)',
    lines: [
      { key: 'front_left_toe',  name: 'FL', color: '#8b5cf6' },
      { key: 'front_right_toe', name: 'FR', color: '#a78bfa' },
      { key: 'rear_left_toe',   name: 'RL', color: '#4f46e5' },
      { key: 'rear_right_toe',  name: 'RR', color: '#818cf8' },
    ],
  },
  {
    id: 'roll_center',
    title: 'Roll Centre Height (mm)',
    lines: [
      { key: 'front_rc_height', name: 'Front', color: '#8b5cf6' },
      { key: 'rear_rc_height',  name: 'Rear',  color: '#4f46e5' },
    ],
  },
  {
    id: 'scrub',
    title: 'Scrub Radius (mm)',
    lines: [
      { key: 'front_left_scrub',  name: 'FL', color: '#8b5cf6' },
      { key: 'front_right_scrub', name: 'FR', color: '#a78bfa' },
    ],
  },
  {
    id: 'kpi',
    title: 'KPI (°)',
    lines: [
      { key: 'front_left_kpi',  name: 'FL', color: '#8b5cf6' },
      { key: 'front_right_kpi', name: 'FR', color: '#a78bfa' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ProfileEditor() {
  const profile        = useSuspensionStore((s) => s.analysisProfile)
  const updateProfile  = useSuspensionStore((s) => s.updateAnalysisProfile)
  const runAnalysis    = useSuspensionStore((s) => s.runAnalysis)
  const isAnalyzing    = useSuspensionStore((s) => s.isAnalyzing)
  const backendReady   = useSuspensionStore((s) => s.backendReady)

  const isSteer = profile.motion_type === 'steer'
  const ampUnit = isSteer ? 'mm rack' : 'mm'

  return (
    <div className="flex flex-col h-full overflow-y-auto custom-scroll">
      <div className="px-3 pt-3 pb-2 border-b border-violet-100/80 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-violet-100 flex items-center justify-center">
            <TrendingUp size={11} className="text-violet-600" />
          </div>
          <span className="text-xs font-semibold text-violet-900">Motion Sweep</span>
        </div>
      </div>

      <div className="px-3 py-3 space-y-4 flex-1">
        {/* Motion type */}
        <div>
          <label className="sidebar-label mb-1.5 block">Motion Type</label>
          <div className="space-y-1">
            {MOTION_TYPES.map((m) => (
              <button
                key={m.id}
                onClick={() => updateProfile({ motion_type: m.id })}
                className={cn(
                  'w-full flex items-start gap-2 px-2.5 py-2 rounded-lg border text-left transition-all',
                  profile.motion_type === m.id
                    ? 'border-violet-500 bg-violet-50 shadow-sm'
                    : 'border-violet-100 hover:border-violet-200 hover:bg-violet-50/40',
                )}
              >
                <div className={cn(
                  'w-3 h-3 mt-0.5 rounded-full border-2 shrink-0',
                  profile.motion_type === m.id
                    ? 'border-violet-500 bg-violet-500'
                    : 'border-violet-300',
                )} />
                <div>
                  <p className={cn(
                    'text-[11px] font-semibold',
                    profile.motion_type === m.id ? 'text-violet-900' : 'text-violet-600',
                  )}>
                    {m.label}
                  </p>
                  <p className="text-[10px] text-violet-400">{m.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Profile type */}
        <div>
          <label className="sidebar-label mb-1.5 block">Profile Shape</label>
          <div className="flex rounded-lg overflow-hidden border border-violet-200/80 h-7">
            {PROFILE_TYPES.map((p) => (
              <button
                key={p.id}
                onClick={() => updateProfile({ profile_type: p.id })}
                className={cn(
                  'flex-1 text-[10px] font-medium transition-colors',
                  profile.profile_type === p.id
                    ? 'bg-violet-600 text-white'
                    : 'text-violet-500 hover:bg-violet-50',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Parameters */}
        <div className="space-y-2">
          <label className="sidebar-label block">Parameters</label>
          <NumField
            label="Amplitude"
            value={profile.amplitude}
            unit={ampUnit}
            step={1}
            onChange={(v) => updateProfile({ amplitude: v })}
          />
          {profile.profile_type === 'sine' && (
            <>
              <NumField
                label="Frequency"
                value={profile.frequency}
                unit="cycles"
                step={0.25}
                min={0.25}
                onChange={(v) => updateProfile({ frequency: v })}
              />
              <NumField
                label="Phase"
                value={profile.phase_deg}
                unit="°"
                step={15}
                onChange={(v) => updateProfile({ phase_deg: v })}
              />
            </>
          )}
          <NumField
            label="Offset"
            value={profile.offset}
            unit={ampUnit}
            step={1}
            onChange={(v) => updateProfile({ offset: v })}
          />
          <NumField
            label="Steps"
            value={profile.steps}
            unit=""
            step={1}
            min={4}
            max={200}
            onChange={(v) => updateProfile({ steps: Math.round(v) })}
          />
        </div>
      </div>

      {/* Run button */}
      <div className="px-3 py-3 border-t border-violet-100/80 shrink-0">
        <button
          onClick={runAnalysis}
          disabled={isAnalyzing || !backendReady}
          className={cn(
            'w-full flex items-center justify-center gap-2 py-2 rounded-lg',
            'text-xs font-semibold transition-all',
            isAnalyzing || !backendReady
              ? 'bg-violet-200 text-violet-400 cursor-not-allowed'
              : 'bg-violet-600 text-white hover:bg-violet-700 shadow-sm hover:shadow-md',
          )}
        >
          {isAnalyzing
            ? <><Loader2 size={13} className="animate-spin" /> Running…</>
            : <><Play size={13} /> Run Analysis</>}
        </button>
      </div>
    </div>
  )
}

function NumField({
  label, value, unit, step, min, max, onChange,
}: {
  label: string; value: number; unit: string; step: number;
  min?: number; max?: number; onChange: (v: number) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-violet-700 flex-1">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const n = parseFloat(e.target.value)
            if (!isNaN(n)) onChange(n)
          }}
          className="w-16 bg-violet-50 border border-violet-200 rounded text-[11px] px-1.5 py-0.5
                     text-right text-violet-900 outline-none focus:border-violet-500"
        />
        {unit && (
          <span className="text-[10px] text-violet-400 w-8 shrink-0">{unit}</span>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Result charts
// ---------------------------------------------------------------------------

type StepData = AnalysisStepResult

function ChartPanel({ steps }: { steps: StepData[] }) {
  const [expanded, setExpanded] = useState<string[]>(['camber', 'toe', 'roll_center'])

  const toggle = (id: string) =>
    setExpanded((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )

  if (steps.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-violet-300 gap-3">
        <BarChart3 size={32} strokeWidth={1.2} />
        <p className="text-sm text-violet-400">Run a sweep to see results</p>
        <p className="text-xs text-violet-300">Configure the motion profile on the left, then hit Run Analysis</p>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto custom-scroll px-4 py-3 space-y-3">
      {CHARTS.map((chart) => {
        const open = expanded.includes(chart.id)
        return (
          <div key={chart.id} className="rounded-xl border border-violet-200/60 bg-white/80 overflow-hidden">
            <button
              onClick={() => toggle(chart.id)}
              className="w-full flex items-center gap-2 px-4 py-2.5 hover:bg-violet-50/60 transition-colors"
            >
              <ChevronDown
                size={12}
                className={cn('text-violet-400 transition-transform', !open && '-rotate-90')}
              />
              <span className="text-xs font-semibold text-violet-800 flex-1 text-left">{chart.title}</span>
            </button>

            {open && (
              <div className="px-3 pb-4">
                <ResponsiveContainer width="100%" height={160}>
                  <LineChart data={steps} margin={{ top: 4, right: 12, bottom: 0, left: -20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ede9fe" strokeWidth={0.8} />
                    <XAxis
                      dataKey="input_value"
                      tick={{ fontSize: 9, fill: '#a78bfa' }}
                      tickLine={false}
                      axisLine={{ stroke: '#ddd6fe' }}
                    />
                    <YAxis
                      tick={{ fontSize: 9, fill: '#a78bfa' }}
                      tickLine={false}
                      axisLine={{ stroke: '#ddd6fe' }}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: 10,
                        borderRadius: 8,
                        border: '1px solid #ddd6fe',
                        background: 'rgba(255,255,255,0.97)',
                      }}
                      itemStyle={{ color: '#4c1d95' }}
                    />
                    <Legend
                      iconType="circle"
                      iconSize={6}
                      wrapperStyle={{ fontSize: 9, paddingTop: 4 }}
                    />
                    {chart.lines.map((line) => (
                      <Line
                        key={line.key}
                        type="monotone"
                        dataKey={line.key}
                        name={line.name}
                        stroke={line.color}
                        dot={false}
                        strokeWidth={1.5}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function AnalysisPanel() {
  const analysisResult = useSuspensionStore((s) => s.analysisResult)
  const steps = analysisResult?.steps ?? []

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left: profile editor — fixed width sidebar */}
      <aside className="w-64 flex-none border-r border-violet-200/60 bg-white/60 overflow-hidden">
        <ProfileEditor />
      </aside>

      {/* Right: charts */}
      <main className="flex-1 bg-gradient-to-br from-slate-50 via-violet-50/20 to-slate-50 overflow-hidden">
        <ChartPanel steps={steps} />
      </main>
    </div>
  )
}
