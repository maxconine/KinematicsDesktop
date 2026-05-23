/**
 * useProjectIO.ts — Save and load .fsaesusp project files.
 *
 * In Tauri: uses the Tauri dialog + fs APIs for native file picker.
 * In browser dev mode: uses file input / URL download fallback.
 */

import { useCallback } from 'react'
import { useSuspensionStore } from '@/stores/suspensionStore'

// Detect if we're running inside Tauri
const isTauri = typeof (window as Window & { __TAURI__?: unknown }).__TAURI__ !== 'undefined'

export function useProjectIO() {
  const exportProject = useSuspensionStore((s) => s.exportProject)
  const importProject = useSuspensionStore((s) => s.importProject)
  const solveAll      = useSuspensionStore((s) => s.solveAll)

  const saveProject = useCallback(async (name = 'suspension') => {
    const json = exportProject()

    if (isTauri) {
      try {
        const { save }       = await import('@tauri-apps/api/dialog')
        const { writeTextFile } = await import('@tauri-apps/api/fs')
        const path = await save({
          defaultPath: `${name}.fsaesusp`,
          filters: [{ name: 'FSAE Suspension Project', extensions: ['fsaesusp', 'json'] }],
        })
        if (path) await writeTextFile(path, json)
      } catch (e) {
        console.warn('Tauri save failed, falling back to browser download', e)
        browserDownload(json, `${name}.fsaesusp`)
      }
    } else {
      browserDownload(json, `${name}.fsaesusp`)
    }
  }, [exportProject])

  const loadProject = useCallback(async () => {
    if (isTauri) {
      try {
        const { open }       = await import('@tauri-apps/api/dialog')
        const { readTextFile } = await import('@tauri-apps/api/fs')
        const path = await open({
          multiple: false,
          filters: [{ name: 'FSAE Suspension Project', extensions: ['fsaesusp', 'json'] }],
        })
        if (typeof path === 'string') {
          const json = await readTextFile(path)
          importProject(json)
          await solveAll()
        }
      } catch (e) {
        console.warn('Tauri open failed', e)
      }
    } else {
      // Browser fallback: invisible file input
      const input = document.createElement('input')
      input.type  = 'file'
      input.accept = '.fsaesusp,.json'
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0]
        if (!file) return
        const text = await file.text()
        importProject(text)
        await solveAll()
      }
      input.click()
    }
  }, [importProject, solveAll])

  return { saveProject, loadProject }
}

function browserDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/json' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
