/**
 * RearSuspensionPanel.tsx — Left sidebar content for the Rear Suspension tab.
 *
 * Shows accordion folders: Double A-Arm, Wheels, Direct CoilOver, U-Bar, Stiffness.
 * Optimize button is pinned at the bottom.
 */

import { useState, useEffect } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { SuspensionAccordion } from './SuspensionAccordion'
import { TargetsEditor }       from './TargetsEditor'
import { OptimizeButton }      from './OptimizeButton'
import { cn } from '@/lib/utils'
import { Settings2, Focus } from 'lucide-react'

type Tab = 'setup' | 'targets'

export function RearSuspensionPanel() {
  const [activeTab, setActiveTab] = useState<Tab>('setup')
  const corner = 'rear_left' as const
  const selectedJoint  = useSuspensionStore((s) => s.selectedJoint)
  const isolateAxle    = useSuspensionStore((s) => s.isolateAxle)
  const setIsolateAxle = useSuspensionStore((s) => s.setIsolateAxle)

  useEffect(() => {
    if (selectedJoint?.axle === 'rear') setActiveTab('setup')
  }, [selectedJoint])

  const isolated = isolateAxle === 'rear'

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Panel header */}
      <div className="px-3 pt-3 pb-2 border-b border-violet-100/80 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-indigo-100 flex items-center justify-center">
            <Settings2 size={11} className="text-indigo-600" />
          </div>
          <span className="text-xs font-semibold text-violet-900">Rear Suspension</span>
          <div className="flex-1" />
          <button
            onClick={() => setIsolateAxle(isolated ? null : 'rear')}
            title={isolated ? 'Show full car' : 'Isolate rear axle in viewport'}
            className={cn(
              'flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors',
              isolated
                ? 'bg-indigo-600 text-white'
                : 'text-indigo-400 hover:text-indigo-700 hover:bg-indigo-100',
            )}
          >
            <Focus size={10} />
            {isolated ? 'Isolated' : 'Isolate'}
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-violet-100/80 shrink-0">
        <TabBtn active={activeTab === 'setup'}   onClick={() => setActiveTab('setup')}   label="Setup"   />
        <TabBtn active={activeTab === 'targets'} onClick={() => setActiveTab('targets')} label="Targets" />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto custom-scroll">
        {activeTab === 'setup' ? (
          <SuspensionAccordion axle="rear" />
        ) : (
          <div className="py-1">
            <TargetsEditor axle="rear" />
          </div>
        )}
      </div>

      {/* Optimize button */}
      <div className="px-3 py-2.5 border-t border-violet-100/80 bg-white/60 shrink-0">
        <OptimizeButton corner={corner} accentColor="indigo" />
      </div>
    </div>
  )
}

function TabBtn({
  active, onClick, label,
}: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex-1 py-1.5 text-[11px] font-medium transition-colors',
        active
          ? 'text-indigo-800 border-b-2 border-indigo-500'
          : 'text-violet-400 hover:text-violet-600',
      )}
    >
      {label}
    </button>
  )
}
