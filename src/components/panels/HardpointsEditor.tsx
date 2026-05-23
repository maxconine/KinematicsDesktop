/**
 * HardpointsEditor.tsx
 *
 * Renders the editable XYZ coordinate table for all hardpoints of one corner.
 * Clicking a joint row selects it (highlighted in the 3D viewport).
 * Clicking the lock icon pins that joint so the optimizer won't move it.
 */

import { useState, useCallback } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import type { HardpointData } from '@/lib/types'
import { Lock, Unlock, ChevronDown, ChevronRight } from 'lucide-react'

type Corner = 'front_left' | 'front_right' | 'rear_left' | 'rear_right'
type JointKey = keyof Omit<HardpointData, 'tire_radius'>

interface JointMeta {
  key: JointKey
  label: string
  description: string
  group: 'upper' | 'lower' | 'steering' | 'wheel'
}

const JOINTS: JointMeta[] = [
  { key: 'uaf', label: 'UAF', description: 'Upper A-arm Front Chassis Pickup', group: 'upper' },
  { key: 'uar', label: 'UAR', description: 'Upper A-arm Rear Chassis Pickup',  group: 'upper' },
  { key: 'ubj', label: 'UBJ', description: 'Upper Ball Joint',                  group: 'upper' },
  { key: 'laf', label: 'LAF', description: 'Lower A-arm Front Chassis Pickup', group: 'lower' },
  { key: 'lar', label: 'LAR', description: 'Lower A-arm Rear Chassis Pickup',  group: 'lower' },
  { key: 'lbj', label: 'LBJ', description: 'Lower Ball Joint',                  group: 'lower' },
  { key: 'tri', label: 'TRI', description: 'Tie Rod Inner (Rack End)',           group: 'steering' },
  { key: 'tro', label: 'TRO', description: 'Tie Rod Outer (Upright End)',        group: 'steering' },
  { key: 'wc',  label: 'WC',  description: 'Wheel Center',                      group: 'wheel' },
]

const GROUPS = {
  upper:    { label: 'Upper A-Arm', color: 'text-violet-600' },
  lower:    { label: 'Lower A-Arm', color: 'text-indigo-600' },
  steering: { label: 'Steering',    color: 'text-purple-600' },
  wheel:    { label: 'Wheel',       color: 'text-fuchsia-600' },
}

interface HardpointsEditorProps {
  corner:    Corner
  side:      'left' | 'right'
  axle:      'front' | 'rear'
}

export function HardpointsEditor({ corner, side, axle }: HardpointsEditorProps) {
  const hardpoints     = useSuspensionStore((s) => s.hardpoints[corner])
  const lockedJoints   = useSuspensionStore((s) => s.lockedJoints[corner])
  const selectedJoint  = useSuspensionStore((s) => s.selectedJoint)
  const updateHardpoint = useSuspensionStore((s) => s.updateHardpoint)
  const toggleLock     = useSuspensionStore((s) => s.toggleLockJoint)
  const setSelectedJoint = useSuspensionStore((s) => s.setSelectedJoint)
  const solveAll       = useSuspensionStore((s) => s.solveAll)

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())

  const toggleGroup = (g: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(g)) next.delete(g)
      else next.add(g)
      return next
    })

  const handleCoordChange = useCallback(
    (joint: JointKey, axis: 0 | 1 | 2, rawValue: string) => {
      const num = parseFloat(rawValue)
      if (isNaN(num)) return
      const current = [...hardpoints[joint]] as [number, number, number]
      current[axis] = num
      updateHardpoint(corner, joint, current)
      // Debounced solve happens via the store
      setTimeout(() => solveAll(), 600)
    },
    [corner, hardpoints, updateHardpoint, solveAll],
  )

  const isSelected = (key: JointKey) =>
    selectedJoint?.joint === key &&
    selectedJoint?.side === side &&
    selectedJoint?.axle === axle

  const isLocked = (key: JointKey) => lockedJoints.includes(key)

  // Group joints
  const grouped = JOINTS.reduce<Record<string, JointMeta[]>>((acc, j) => {
    if (!acc[j.group]) acc[j.group] = []
    acc[j.group].push(j)
    return acc
  }, {})

  return (
    <div className="flex flex-col gap-0.5">
      {/* Column header */}
      <div className="grid grid-cols-[1fr_2.2rem_3rem_3rem_3rem] gap-1 px-3 pb-1">
        <span className="text-[9px] font-semibold uppercase tracking-widest text-violet-400/70">Joint</span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-violet-400/70 text-center">🔒</span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-violet-400/70 text-center">X</span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-violet-400/70 text-center">Y</span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-violet-400/70 text-center">Z</span>
      </div>

      {(Object.keys(grouped) as Array<keyof typeof grouped>).map((groupKey) => {
        const meta      = GROUPS[groupKey as keyof typeof GROUPS]
        const collapsed = collapsedGroups.has(groupKey)

        return (
          <div key={groupKey}>
            {/* Group header */}
            <button
              onClick={() => toggleGroup(groupKey)}
              className="flex items-center gap-1.5 w-full px-3 py-0.5
                         hover:bg-violet-50/60 transition-colors rounded"
            >
              {collapsed ? <ChevronRight size={10} className="text-violet-400" /> : <ChevronDown size={10} className="text-violet-400" />}
              <span className={cn('text-[10px] font-semibold uppercase tracking-widest', meta.color)}>
                {meta.label}
              </span>
            </button>

            {/* Joint rows */}
            {!collapsed &&
              grouped[groupKey].map((j) => {
                const vals = hardpoints[j.key] as [number, number, number]
                const selected = isSelected(j.key)
                const locked   = isLocked(j.key)

                return (
                  <div
                    key={j.key}
                    onClick={() =>
                      setSelectedJoint(
                        selected
                          ? null
                          : { axle, side, joint: j.key as keyof HardpointData },
                      )
                    }
                    className={cn(
                      'grid grid-cols-[1fr_2.2rem_3rem_3rem_3rem] items-center gap-1 px-3 py-0.5',
                      'rounded cursor-pointer transition-colors group',
                      selected
                        ? 'bg-violet-100/80 border border-violet-300/60'
                        : 'hover:bg-violet-50/50',
                    )}
                  >
                    {/* Label + tooltip */}
                    <div className="flex flex-col min-w-0">
                      <span className={cn(
                        'font-mono text-[11px] font-semibold leading-tight',
                        selected ? 'text-violet-800' : 'text-violet-700',
                      )}>
                        {j.label}
                      </span>
                      <span className="text-[8px] text-violet-400/70 truncate">{j.description}</span>
                    </div>

                    {/* Lock toggle */}
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleLock(corner, j.key) }}
                      className={cn(
                        'flex items-center justify-center w-5 h-5 rounded mx-auto',
                        'transition-colors',
                        locked
                          ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                          : 'text-violet-300 hover:text-violet-500 hover:bg-violet-100/60',
                      )}
                      title={locked ? 'Unlock joint' : 'Lock joint (optimizer won\'t move this)'}
                    >
                      {locked ? <Lock size={9} /> : <Unlock size={9} />}
                    </button>

                    {/* XYZ inputs */}
                    {([0, 1, 2] as const).map((axis) => (
                      <input
                        key={axis}
                        type="number"
                        step={0.5}
                        value={vals[axis].toFixed(1)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleCoordChange(j.key, axis, e.target.value)}
                        className={cn(
                          'input-coord text-center',
                          locked && 'opacity-50 cursor-not-allowed',
                        )}
                        disabled={locked}
                      />
                    ))}
                  </div>
                )
              })}
          </div>
        )
      })}

      {/* Tire radius */}
      <div className="px-3 pt-1.5 pb-0.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-violet-400/70">
            Tire Radius (mm)
          </span>
          <input
            type="number"
            step={1}
            value={hardpoints.tire_radius.toFixed(0)}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              if (!isNaN(v)) updateHardpoint(corner, 'tire_radius', v)
            }}
            className="input-coord w-20 text-center"
          />
        </div>
      </div>
    </div>
  )
}
