import { useSuspensionStore } from '@/stores/suspensionStore'
import { cn } from '@/lib/utils'
import type { AxleTab } from '@/lib/types'
import { ChevronLeft, ChevronRight, BarChart3, Car, TrendingUp, Ruler } from 'lucide-react'

const TABS: { id: AxleTab; label: string; icon: React.ReactNode }[] = [
  { id: 'front',    label: 'Front Suspension', icon: <FrontIcon /> },
  { id: 'rear',     label: 'Rear Suspension',  icon: <RearIcon /> },
  { id: 'fullcar',  label: '3D Full Car',       icon: <Car size={13} /> },
  { id: 'analysis', label: 'Analysis',          icon: <TrendingUp size={13} /> },
  { id: 'viewer',   label: '2D Viewer',         icon: <Ruler size={13} /> },
]

export function TabBar() {
  const activeTab        = useSuspensionStore((s) => s.activeTab)
  const setActiveTab     = useSuspensionStore((s) => s.setActiveTab)
  const metricsOpen      = useSuspensionStore((s) => s.metricsOpen)
  const setMetricsOpen   = useSuspensionStore((s) => s.setMetricsOpen)
  const sidebarCollapsed = useSuspensionStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useSuspensionStore((s) => s.setSidebarCollapsed)

  return (
    <div
      className="flex items-end px-3 h-9 flex-none
                 bg-violet-50/60 border-b border-violet-200/60
                 gap-0.5"
    >
      {/* Sidebar toggle */}
      <button
        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        className="flex items-center justify-center w-6 h-6 mb-0.5 mr-1
                   rounded-md text-violet-400 hover:text-violet-700
                   hover:bg-violet-100/80 transition-colors"
        title={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
      >
        {sidebarCollapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
      </button>

      {/* Main tabs */}
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => setActiveTab(tab.id)}
          className={cn(
            'app-tab',
            activeTab === tab.id && 'app-tab-active',
          )}
        >
          {tab.icon}
          {tab.label}
        </button>
      ))}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Metrics panel toggle */}
      <button
        onClick={() => setMetricsOpen(!metricsOpen)}
        className={cn(
          'flex items-center gap-1.5 px-3 py-1.5 mb-0.5 rounded-lg',
          'text-xs font-medium transition-colors duration-150',
          metricsOpen
            ? 'bg-violet-600 text-white shadow-sm'
            : 'text-violet-600 hover:bg-violet-100/80 border border-violet-200/60',
        )}
      >
        <BarChart3 size={12} />
        View Metrics
      </button>
    </div>
  )
}

function FrontIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="flex-none">
      <rect x="1" y="5" width="11" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" fill="none" />
      <circle cx="3"  cy="10" r="1.5" stroke="currentColor" strokeWidth="1.1" fill="none" />
      <circle cx="10" cy="10" r="1.5" stroke="currentColor" strokeWidth="1.1" fill="none" />
    </svg>
  )
}

function RearIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="flex-none">
      <rect x="1" y="5" width="11" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" fill="none" />
      <circle cx="3"  cy="10" r="1.5" fill="currentColor" opacity="0.4" />
      <circle cx="10" cy="10" r="1.5" fill="currentColor" opacity="0.4" />
      <line x1="6.5" y1="1" x2="6.5" y2="5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  )
}
