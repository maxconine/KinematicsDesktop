/**
 * StiffnessFolder.tsx — Placeholder for "Stiffness" accordion section.
 * Corner stiffness, motion ratio, and TLLTD inputs planned for v0.2.
 */

import { BarChart2 } from 'lucide-react'

type Axle = 'front' | 'rear'

export function StiffnessFolder({ axle: _axle }: { axle: Axle }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-violet-300">
      <BarChart2 size={22} strokeWidth={1.5} />
      <p className="text-[11px] text-violet-400">Stiffness &amp; TLLTD inputs — coming in v0.2</p>
    </div>
  )
}
