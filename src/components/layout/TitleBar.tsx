import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import { Loader2, Save, FolderOpen, RotateCcw, Activity } from 'lucide-react'
import type { Units } from '@/lib/types'

interface TitleBarProps {
  backendReady: boolean
  lastError: string | null
}

export function TitleBar({ backendReady, lastError }: TitleBarProps) {
  const isSolving    = useSuspensionStore((s) => s.isSolving)
  const isOptimizing = useSuspensionStore((s) => s.isOptimizing)
  const exportProject = useSuspensionStore((s) => s.exportProject)
  const resetToDefaults = useSuspensionStore((s) => s.resetToDefaults)
  const solveAll     = useSuspensionStore((s) => s.solveAll)
  const units        = useSuspensionStore((s) => s.units)
  const setUnits     = useSuspensionStore((s) => s.setUnits)

  const handleSave = () => {
    const json = exportProject()
    const blob = new Blob([json], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = 'suspension.fsaesusp'
    a.click()
    URL.revokeObjectURL(url)
  }

  const statusColor = lastError ? 'bg-red-400'
                    : !backendReady ? 'bg-amber-400 animate-pulse-ring'
                    : isSolving || isOptimizing ? 'bg-violet-400 animate-pulse-ring'
                    : 'bg-emerald-400'

  const statusLabel = lastError ? 'Error'
                    : !backendReady ? 'Connecting…'
                    : isSolving ? 'Solving…'
                    : isOptimizing ? 'Optimizing…'
                    : 'Ready'

  return (
    <header
      className="flex items-center justify-between px-4 h-10 flex-none
                 bg-white/90 border-b border-violet-200/60
                 backdrop-blur-sm"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* App identity */}
      <div className="flex items-center gap-2.5" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {/* Icon */}
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="flex-none">
          <circle cx="9" cy="9" r="8" stroke="#8b5cf6" strokeWidth="1.5" fill="none" />
          <circle cx="9" cy="9" r="3" fill="#8b5cf6" opacity="0.9" />
          <line x1="9" y1="1" x2="9" y2="4"  stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="9" y1="14" x2="9" y2="17" stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="1" y1="9" x2="4"  y2="9"  stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="14" y1="9" x2="17" y2="9" stroke="#8b5cf6" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="text-sm font-semibold text-violet-900 tracking-tight">
          KinematicsDesktop
        </span>
        <span className="text-[10px] font-medium text-violet-400/70 mt-0.5">FSAE Suspension CAD</span>
      </div>

      {/* Toolbar actions */}
      <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <ToolbarButton icon={<FolderOpen size={13} />} label="Open" onClick={() => {}} />
        <ToolbarButton icon={<Save size={13} />} label="Save" onClick={handleSave} />
        <ToolbarButton
          icon={isSolving ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
          label="Re-Solve"
          onClick={solveAll}
          disabled={!backendReady || isSolving}
        />
        <div className="w-px h-4 bg-violet-200/60 mx-1" />

        {/* Units toggle */}
        <div className="flex rounded-md overflow-hidden border border-violet-200/80 h-6 mr-1">
          {(['mm', 'in'] as Units[]).map((u) => (
            <button
              key={u}
              onClick={() => setUnits(u)}
              className={cn(
                'px-2.5 text-[10px] font-semibold transition-colors',
                units === u
                  ? 'bg-violet-600 text-white'
                  : 'text-violet-500 hover:bg-violet-50',
              )}
            >
              {u}
            </button>
          ))}
        </div>

        <ToolbarButton icon={<RotateCcw size={13} />} label="Defaults" onClick={resetToDefaults} />

        {/* Status indicator */}
        <div className="flex items-center gap-1.5 ml-3 px-2 py-1 rounded-full bg-violet-50 border border-violet-200/60">
          <div className={cn('w-1.5 h-1.5 rounded-full', statusColor)} />
          <span className="text-[10px] font-medium text-violet-600">{statusLabel}</span>
        </div>
      </div>
    </header>
  )
}

function ToolbarButton({
  icon,
  label,
  onClick,
  disabled = false,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={cn(
        'flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium',
        'text-violet-600 hover:text-violet-900 hover:bg-violet-100/80',
        'transition-colors duration-100',
        disabled && 'opacity-40 cursor-not-allowed',
      )}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}
