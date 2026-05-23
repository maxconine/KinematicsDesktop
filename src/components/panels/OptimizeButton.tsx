/**
 * OptimizeButton.tsx — Fires the backend optimizer for the given corner.
 * Shows locked joint count, convergence status, and progress indication.
 */

import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import { Zap, Loader2, CheckCircle2, AlertCircle } from 'lucide-react'
import { useState } from 'react'

type Corner = 'front_left' | 'front_right' | 'rear_left' | 'rear_right'

interface OptimizeButtonProps {
  corner: Corner
  accentColor?: 'violet' | 'indigo'
}

export function OptimizeButton({ corner, accentColor = 'violet' }: OptimizeButtonProps) {
  const optimizeCorner = useSuspensionStore((s) => s.optimizeCorner)
  const isOptimizing   = useSuspensionStore((s) => s.isOptimizing)
  const lockedJoints   = useSuspensionStore((s) => s.lockedJoints[corner])
  const backendReady   = useSuspensionStore((s) => s.backendReady)
  const [lastResult, setLastResult] = useState<'success' | 'error' | null>(null)

  const handleOptimize = async () => {
    setLastResult(null)
    try {
      await optimizeCorner(corner)
      setLastResult('success')
      setTimeout(() => setLastResult(null), 3000)
    } catch {
      setLastResult('error')
    }
  }

  const freeCount   = 9 - lockedJoints.length   // 9 joints total
  const lockedCount = lockedJoints.length

  const colorMap = {
    violet: {
      bg:       'bg-violet-600 hover:bg-violet-700',
      bgDis:    'bg-violet-300',
      text:     'text-white',
      badge:    'bg-violet-500/30 text-violet-100',
      info:     'text-violet-500',
    },
    indigo: {
      bg:       'bg-indigo-600 hover:bg-indigo-700',
      bgDis:    'bg-indigo-300',
      text:     'text-white',
      badge:    'bg-indigo-500/30 text-indigo-100',
      info:     'text-indigo-500',
    },
  }
  const c = colorMap[accentColor]

  return (
    <div className="flex flex-col gap-1.5">
      {/* Info row */}
      <div className="flex items-center justify-between text-[10px]">
        <span className={c.info}>
          {freeCount} free joint{freeCount !== 1 ? 's' : ''} · {lockedCount} locked
        </span>
        {lastResult === 'success' && (
          <span className="flex items-center gap-1 text-emerald-600 font-medium">
            <CheckCircle2 size={10} /> Converged
          </span>
        )}
        {lastResult === 'error' && (
          <span className="flex items-center gap-1 text-red-500 font-medium">
            <AlertCircle size={10} /> Failed
          </span>
        )}
      </div>

      {/* Main button */}
      <button
        onClick={handleOptimize}
        disabled={isOptimizing || !backendReady}
        className={cn(
          'w-full h-8 flex items-center justify-center gap-2',
          'rounded-lg text-xs font-semibold tracking-wide',
          'transition-all duration-150 shadow-sm',
          isOptimizing || !backendReady
            ? cn(c.bgDis, c.text, 'cursor-not-allowed')
            : cn(c.bg, c.text, 'active:scale-[0.98]'),
        )}
      >
        {isOptimizing ? (
          <>
            <Loader2 size={12} className="animate-spin" />
            Optimizing…
          </>
        ) : (
          <>
            <Zap size={12} />
            Optimize for Targets
          </>
        )}
      </button>

      <p className="text-[9px] text-violet-400/70 text-center leading-tight">
        Lock joints before optimizing to fix their position.
        SciPy SLSQP solver, ±30 mm search radius.
      </p>
    </div>
  )
}
