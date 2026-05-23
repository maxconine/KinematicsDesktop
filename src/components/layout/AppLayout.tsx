import { useState, useRef, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { TitleBar } from './TitleBar'
import { TabBar } from './TabBar'
import { MetricsPanel } from '@/components/panels/MetricsPanel'
import { FrontSuspensionPanel } from '@/components/panels/FrontSuspensionPanel'
import { RearSuspensionPanel } from '@/components/panels/RearSuspensionPanel'
import { SetupPanel } from '@/components/panels/SetupPanel'
import { AnalysisPanel } from '@/components/panels/AnalysisPanel'
import { SuspensionViewport } from '@/components/viewport/SuspensionViewport'
import { TwoDViewer } from '@/components/viewer/TwoDViewer'
import { cn } from '@/lib/utils'

interface AppLayoutProps {
  backendReady: boolean
  lastError: string | null
}

export function AppLayout({ backendReady, lastError }: AppLayoutProps) {
  const activeTab      = useSuspensionStore((s) => s.activeTab)
  const metricsOpen    = useSuspensionStore((s) => s.metricsOpen)
  const sidebarCollapsed = useSuspensionStore((s) => s.sidebarCollapsed)

  return (
    <div className="flex flex-col h-screen select-none">
      {/* Title bar */}
      <TitleBar backendReady={backendReady} lastError={lastError} />

      {/* Tab bar */}
      <TabBar />

      {/* Main content area */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── Analysis tab: full-width panel, no sidebar/viewport split ── */}
        {activeTab === 'analysis' && (
          <div className="flex-1 overflow-hidden">
            <AnalysisPanel />
          </div>
        )}

        {/* ── 2D Viewer tab: full-width drawing canvas ── */}
        {activeTab === 'viewer' && (
          <div className="flex-1 overflow-hidden">
            <TwoDViewer />
          </div>
        )}

        {/* ── All other tabs: sidebar + viewport ── */}
        {activeTab !== 'analysis' && activeTab !== 'viewer' && (
          <>
            {/* Left sidebar: input panel */}
            <motion.aside
              animate={{ width: sidebarCollapsed ? 0 : 320 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="flex-none overflow-hidden border-r border-violet-200/60 bg-white/60"
            >
              <div className="w-[320px] h-full overflow-hidden flex flex-col">
                <AnimatePresence mode="wait">
                  {activeTab === 'front' && (
                    <motion.div
                      key="front"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18 }}
                      className="flex-1 overflow-hidden flex flex-col"
                    >
                      <FrontSuspensionPanel />
                    </motion.div>
                  )}
                  {activeTab === 'rear' && (
                    <motion.div
                      key="rear"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18 }}
                      className="flex-1 overflow-hidden flex flex-col"
                    >
                      <RearSuspensionPanel />
                    </motion.div>
                  )}
                  {activeTab === 'fullcar' && (
                    <motion.div
                      key="setup"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18 }}
                      className="flex-1 overflow-hidden flex flex-col"
                    >
                      <SetupPanel />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.aside>

            {/* Centre: 3D viewport */}
            <main className="flex-1 relative overflow-hidden bg-gradient-to-br from-slate-50 via-violet-50/30 to-slate-50">
              <SuspensionViewport />
            </main>
          </>
        )}

        {/* Right panel: live metrics */}
        <AnimatePresence>
          {metricsOpen && (
            <motion.aside
              key="metrics"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 340, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 28 }}
              className="flex-none overflow-hidden border-l border-violet-200/60 bg-white/60"
            >
              <div className="w-[340px] h-full overflow-hidden">
                <MetricsPanel />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Error toast */}
      <AnimatePresence>
        {lastError && (
          <motion.div
            key="error"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50
                       bg-red-50 border border-red-200 text-red-700
                       text-xs font-medium px-4 py-2 rounded-full shadow-lg"
          >
            {lastError}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
