/**
 * DoubleAArmFolder.tsx — Accordion content for the "Double A-Arm" folder.
 *
 * When a joint is clicked in the 3D viewport, `selectedJoint` updates in the store.
 * This component watches that value and:
 *   1. Switches to the correct side (left/right)
 *   2. Force-opens the group containing the joint
 *   3. Smooth-scrolls the row into view and focuses the first input
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import { ChevronDown, Lock, Unlock, Copy } from 'lucide-react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import type { HardpointData } from '@/lib/types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Axle   = 'front' | 'rear'
type Side   = 'left'  | 'right'
type Corner = 'front_left' | 'front_right' | 'rear_left' | 'rear_right'

interface Props { axle: Axle }

// Joint group membership
const UPPER_ARM_JOINTS = ['uaf', 'uar', 'ubj'] as const
const LOWER_ARM_JOINTS = ['laf', 'lar', 'lbj'] as const
const STEERING_JOINTS  = ['tri', 'tro']         as const

type JointGroup = 'lower' | 'upper' | 'steering'

function groupOf(joint: string): JointGroup | null {
  if ((LOWER_ARM_JOINTS as readonly string[]).includes(joint)) return 'lower'
  if ((UPPER_ARM_JOINTS as readonly string[]).includes(joint)) return 'upper'
  if ((STEERING_JOINTS  as readonly string[]).includes(joint)) return 'steering'
  return null
}

const JOINT_LABELS: Partial<Record<keyof HardpointData, string>> = {
  uaf: 'Chassis Fore', uar: 'Chassis Aft',  ubj: 'Upright',
  laf: 'Chassis Fore', lar: 'Chassis Aft',  lbj: 'Upright',
  tri: 'Inner (Rack)', tro: 'Outer (Upright)',
}

// Stable element ID for a joint input row
function jointRowId(axle: Axle, side: Side, joint: string) {
  return `jr-${axle}-${side}-${joint}`
}

// ---------------------------------------------------------------------------
// ColorSwatch
// ---------------------------------------------------------------------------
function ColorSwatch({
  label, value, onChange,
}: { label: string; value: string; onChange: (hex: string) => void }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <label className="relative w-6 h-6 rounded cursor-pointer border border-violet-200 shadow-sm overflow-hidden shrink-0">
        <div className="w-full h-full" style={{ background: value }} />
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
      </label>
      <span className="text-[11px] text-violet-700 flex-1 truncate">{label}</span>
      <span className="text-[10px] text-violet-400 font-mono">{value.toUpperCase()}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// XYZInput — one hardpoint row, highlighted when selected in 3D
// ---------------------------------------------------------------------------
function XYZInput({
  corner, joint, axle, side,
}: {
  corner: Corner; joint: keyof HardpointData; axle: Axle; side: Side
}) {
  const value         = useSuspensionStore((s) => s.hardpoints[corner][joint]) as [number, number, number]
  const updateHardpoint = useSuspensionStore((s) => s.updateHardpoint)
  const toggleLock    = useSuspensionStore((s) => s.toggleLockJoint)
  const locked        = useSuspensionStore((s) => s.lockedJoints[corner].includes(joint as string))
  const units         = useSuspensionStore((s) => s.units)
  const inputStep     = useSuspensionStore((s) => s.inputStep)
  const selectedJoint = useSuspensionStore((s) => s.selectedJoint)

  const isSelected = selectedJoint?.joint === joint &&
                     selectedJoint?.side  === side  &&
                     selectedJoint?.axle  === axle

  const toDisplay = (v: number) => units === 'in' ? +(v / 25.4).toFixed(4) : +v.toFixed(2)
  const fromInput = (v: number) => units === 'in' ? v * 25.4 : v

  const handleChange = useCallback(
    (axis: 0 | 1 | 2, raw: string) => {
      const n = parseFloat(raw)
      if (isNaN(n)) return
      const next = [...value] as [number, number, number]
      next[axis] = fromInput(n)
      updateHardpoint(corner, joint, next)
    },
    [corner, joint, value, updateHardpoint, units], // eslint-disable-line react-hooks/exhaustive-deps
  )

  return (
    <div
      id={jointRowId(axle, side, joint as string)}
      className={cn(
        'flex items-center gap-1 py-0.5 rounded-md transition-colors',
        isSelected && 'bg-violet-100 ring-1 ring-violet-400',
      )}
    >
      {/* Lock toggle */}
      <button
        onClick={() => toggleLock(corner, joint as string)}
        className={cn(
          'w-5 h-5 flex items-center justify-center rounded transition-colors shrink-0',
          locked ? 'text-amber-500' : 'text-violet-300 hover:text-violet-500',
        )}
        title={locked ? 'Unlock joint' : 'Lock joint'}
      >
        {locked ? <Lock size={10} /> : <Unlock size={10} />}
      </button>

      {/* Label */}
      <span className={cn(
        'text-[10px] w-[82px] truncate shrink-0',
        isSelected ? 'text-violet-700 font-semibold' : 'text-violet-500',
      )}>
        {JOINT_LABELS[joint] ?? joint.toUpperCase()}
      </span>

      {/* XYZ inputs */}
      <div className="flex gap-0.5 flex-1">
        {(['X', 'Y', 'Z'] as const).map((ax, i) => (
          <div key={ax} className="flex-1 flex items-center gap-0.5">
            <span className="text-[9px] text-violet-400 w-3 shrink-0">{ax}</span>
            <input
              type="number"
              step={units === 'in' ? inputStep / 25.4 : inputStep}
              value={toDisplay(value[i as 0 | 1 | 2])}
              onChange={(e) => handleChange(i as 0 | 1 | 2, e.target.value)}
              onFocus={(e) => e.target.select()}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              disabled={locked}
              className={cn(
                'w-full bg-violet-50 border rounded text-[10px] px-1 py-0.5',
                'text-right text-violet-900 outline-none',
                isSelected
                  ? 'border-violet-400 focus:border-violet-600'
                  : 'border-violet-200 focus:border-violet-500',
                locked && 'opacity-50 cursor-not-allowed',
              )}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// JointGroup — collapsible section; forceOpen overrides closed state
// ---------------------------------------------------------------------------
function JointGroupSection({
  title, joints, corner, axle, side, forceOpen,
}: {
  title: string
  joints: readonly (keyof HardpointData)[]
  corner: Corner; axle: Axle; side: Side
  forceOpen?: boolean
}) {
  const [open, setOpen] = useState(true)
  const isOpen = open || forceOpen

  return (
    <div className="mb-1">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2 py-1 hover:bg-violet-50 transition-colors"
      >
        <ChevronDown size={10}
          className={cn('text-violet-400 transition-transform shrink-0', !isOpen && '-rotate-90')} />
        <span className="text-[10px] font-semibold text-violet-600 uppercase tracking-wider">{title}</span>
      </button>
      {isOpen && (
        <div className="px-2 pb-1">
          {joints.map((j) => (
            <XYZInput key={j} corner={corner} joint={j} axle={axle} side={side} />
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export function DoubleAArmFolder({ axle }: Props) {
  const [side, setSide]     = useState<Side>('left')
  const selectedJoint       = useSuspensionStore((s) => s.selectedJoint)
  const colors              = useSuspensionStore((s) => s.colors[axle])
  const updateColors        = useSuspensionStore((s) => s.updateColors)
  const autoSym             = useSuspensionStore((s) => s.autoSymmetry[axle])
  const setAutoSymmetry     = useSuspensionStore((s) => s.setAutoSymmetry)

  // Track which group should be forced open (to expose the selected joint)
  const [forceGroup, setForceGroup] = useState<JointGroup | null>(null)

  const corner: Corner = `${axle}_${side}`

  // ── Joint-click → sidebar highlight ──
  useEffect(() => {
    if (!selectedJoint || selectedJoint.axle !== axle) return

    // Switch to the correct side
    setSide(selectedJoint.side)
    // Force-open the group containing this joint
    const g = groupOf(selectedJoint.joint as string)
    setForceGroup(g)

    // Wait one frame for React to render the panel at the correct side,
    // then scroll the row into view.
    requestAnimationFrame(() => {
      const el = document.getElementById(
        jointRowId(axle, selectedJoint.side, selectedJoint.joint as string)
      )
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        const firstInput = el.querySelector<HTMLInputElement>('input[type="number"]')
        firstInput?.focus({ preventScroll: true })
      }
    })
  }, [selectedJoint, axle])

  return (
    <div className="space-y-0">
      {/* ── 01 Component colours ── */}
      <Section title="Component Colours" defaultOpen>
        <div className="px-2 py-1 space-y-0">
          <ColorSwatch label="Lower A-Arm" value={colors.lower_arm} onChange={(h) => updateColors(axle, { lower_arm: h })} />
          <ColorSwatch label="Upper A-Arm" value={colors.upper_arm} onChange={(h) => updateColors(axle, { upper_arm: h })} />
          <ColorSwatch label="Tierod"      value={colors.tierod}    onChange={(h) => updateColors(axle, { tierod: h })} />
          <ColorSwatch label="Upright"     value={colors.upright}   onChange={(h) => updateColors(axle, { upright: h })} />
        </div>
      </Section>

      {/* ── 02 Symmetry ── */}
      <Section title="Symmetry" defaultOpen>
        <div className="px-2 py-2 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-violet-800">Automatic</p>
            <p className="text-[10px] text-violet-400">Mirror Left → Right</p>
          </div>
          <Toggle value={autoSym} onChange={(v) => setAutoSymmetry(axle, v)} />
        </div>
      </Section>

      {/* ── 03 Hardpoints per side ── */}
      <Section title="Hardpoints" defaultOpen>
        {/* Side tabs */}
        <div className="flex mx-2 mb-2 rounded-lg overflow-hidden border border-violet-200 h-6">
          {(['left', 'right'] as Side[]).map((s) => (
            <button key={s} onClick={() => setSide(s)}
              className={cn(
                'flex-1 text-[10px] font-medium transition-colors',
                side === s ? 'bg-violet-600 text-white' : 'text-violet-500 hover:bg-violet-50',
              )}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>

        {autoSym && side === 'right' && (
          <div className="mx-2 mb-2 flex items-center gap-1 px-2 py-1 bg-amber-50 border border-amber-200 rounded text-[10px] text-amber-700">
            <Copy size={9} /> Auto-mirrored from Left
          </div>
        )}

        <JointGroupSection
          title="Lower A-Arm" joints={LOWER_ARM_JOINTS}
          corner={corner} axle={axle} side={side}
          forceOpen={forceGroup === 'lower'}
        />
        <JointGroupSection
          title="Upper A-Arm" joints={UPPER_ARM_JOINTS}
          corner={corner} axle={axle} side={side}
          forceOpen={forceGroup === 'upper'}
        />
        <JointGroupSection
          title="Steering" joints={STEERING_JOINTS}
          corner={corner} axle={axle} side={side}
          forceOpen={forceGroup === 'steering'}
        />
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
function Section({
  title, defaultOpen = true, children,
}: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-b border-violet-100/80">
      <button onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 px-3 py-1.5 hover:bg-violet-50/60 transition-colors">
        <ChevronDown size={11}
          className={cn('text-violet-400 transition-transform shrink-0', !open && '-rotate-90')} />
        <span className="text-[10px] font-semibold text-violet-500 uppercase tracking-wider">{title}</span>
      </button>
      {open && <div>{children}</div>}
    </div>
  )
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!value)}
      className={cn('relative w-9 h-5 rounded-full transition-colors', value ? 'bg-violet-600' : 'bg-violet-200')}>
      <div className={cn(
        'absolute top-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform',
        value ? 'translate-x-4' : 'translate-x-0.5',
      )} />
    </button>
  )
}
