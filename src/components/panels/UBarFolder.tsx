/**
 * UBarFolder.tsx — Placeholder for "U-Bar" (anti-roll bar) accordion section.
 * ARB rate and motion-ratio inputs planned for v0.2.
 */

import { Activity } from 'lucide-react'

type Axle = 'front' | 'rear'

export function UBarFolder({ axle: _axle }: { axle: Axle }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-violet-300">
      <Activity size={22} strokeWidth={1.5} />
      <p className="text-[11px] text-violet-400">Anti-roll bar inputs — coming in v0.2</p>
    </div>
  )
}
