/**
 * CoiloverFolder.tsx — Placeholder for "Direct CoilOver" accordion section.
 * Full spring/damper rate inputs planned for v0.2.
 */

import { Wrench } from 'lucide-react'

type Axle = 'front' | 'rear'

export function CoiloverFolder({ axle: _axle }: { axle: Axle }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-violet-300">
      <Wrench size={22} strokeWidth={1.5} />
      <p className="text-[11px] text-violet-400">Spring &amp; damper inputs — coming in v0.2</p>
    </div>
  )
}
