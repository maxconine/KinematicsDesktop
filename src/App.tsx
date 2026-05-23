import { useEffect } from 'react'
import { AppLayout } from '@/components/layout/AppLayout'
import { useSuspensionStore } from '@/stores/suspensionStore'

export default function App() {
  const initBackend = useSuspensionStore((s) => s.initBackend)
  const backendReady = useSuspensionStore((s) => s.backendReady)
  const lastError = useSuspensionStore((s) => s.lastError)

  useEffect(() => {
    initBackend()
  }, [initBackend])

  return (
    <div className="h-screen w-screen overflow-hidden bg-[hsl(var(--background))]">
      {/* Very subtle grain texture overlay */}
      <div
        className="pointer-events-none fixed inset-0 z-50 opacity-[0.015]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
        }}
      />
      <AppLayout backendReady={backendReady} lastError={lastError} />
    </div>
  )
}
