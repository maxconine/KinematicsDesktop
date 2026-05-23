/**
 * SuspensionAccordion.tsx — Top-level accordion for suspension setup sidebar.
 *
 * Folders:
 *   1. Double A-Arm  — hardpoints, colours, symmetry
 *   2. Wheels        — wheel/tire dimensions, offsets, alignment
 *   3. Direct CoilOver — spring/damper (v0.2 placeholder)
 *   4. U-Bar           — anti-roll bar (v0.2 placeholder)
 *   5. Stiffness       — corner stiffness (v0.2 placeholder)
 */

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DoubleAArmFolder }  from './DoubleAArmFolder'
import { WheelsFolder }       from './WheelsFolder'
import { CoiloverFolder }     from './CoiloverFolder'
import { UBarFolder }         from './UBarFolder'
import { StiffnessFolder }    from './StiffnessFolder'
import { SteeringFolder }     from './SteeringFolder'

type Axle = 'front' | 'rear'

interface Props {
  axle: Axle
}

// ---------------------------------------------------------------------------
// Accordion item definition
// ---------------------------------------------------------------------------

interface FolderDef {
  id: string
  label: string
  badge?: string
  component: React.ComponentType<{ axle: Axle }>
  defaultOpen?: boolean
}

const FOLDERS: FolderDef[] = [
  {
    id: 'double-a-arm',
    label: 'Double A-Arm',
    component: DoubleAArmFolder,
    defaultOpen: true,
  },
  {
    id: 'wheels',
    label: 'Wheels',
    component: WheelsFolder,
    defaultOpen: true,
  },
  {
    id: 'coilover',
    label: 'Direct CoilOver',
    badge: 'v0.2',
    component: CoiloverFolder,
    defaultOpen: false,
  },
  {
    id: 'ubar',
    label: 'U-Bar',
    badge: 'v0.2',
    component: UBarFolder,
    defaultOpen: false,
  },
  {
    id: 'stiffness',
    label: 'Stiffness',
    badge: 'v0.2',
    component: StiffnessFolder,
    defaultOpen: false,
  },
]

const FRONT_ONLY_FOLDERS: FolderDef[] = [
  {
    id: 'steering',
    label: 'Steering',
    component: SteeringFolder,
    defaultOpen: false,
  },
]

// ---------------------------------------------------------------------------
// AccordionItem
// ---------------------------------------------------------------------------

function AccordionItem({
  folder,
  axle,
}: {
  folder: FolderDef
  axle: Axle
}) {
  const [open, setOpen] = useState(folder.defaultOpen ?? false)
  const Component = folder.component

  return (
    <div className="border-b border-violet-100/80 last:border-b-0">
      {/* Header */}
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-2.5 transition-colors',
          open ? 'bg-violet-50/80' : 'hover:bg-violet-50/40',
        )}
      >
        <ChevronDown
          size={12}
          className={cn(
            'text-violet-400 transition-transform shrink-0',
            !open && '-rotate-90',
          )}
        />
        <span className="flex-1 text-left text-xs font-semibold text-violet-800">
          {folder.label}
        </span>
        {folder.badge && (
          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-500">
            {folder.badge}
          </span>
        )}
      </button>

      {/* Content */}
      {open && (
        <div className="bg-white/60">
          <Component axle={axle} />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function SuspensionAccordion({ axle }: Props) {
  const allFolders = axle === 'front'
    ? [...FOLDERS, ...FRONT_ONLY_FOLDERS]
    : FOLDERS

  return (
    <div className="divide-y-0">
      {allFolders.map((folder) => (
        <AccordionItem key={folder.id} folder={folder} axle={axle} />
      ))}
    </div>
  )
}
