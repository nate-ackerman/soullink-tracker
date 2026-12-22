/**
 * runBackup.ts — keeps a run's data in a file before the run is reset.
 * Same format as Export Run, so Import on the Home screen reads it.
 */
import { app } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { asFileName } from './randomize'

/** Saves it in the app's own folder, under a name that isn't taken; resolves to its path */
export function saveRunBackup(data: { run?: { name?: string } }): string {
  const folder = join(app.getPath('userData'), 'run-backups')
  mkdirSync(folder, { recursive: true })
  const d = new Date()
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  const base = join(folder, `${asFileName(data.run?.name ?? '').slice(0, 60).trim() || 'Run'} ${day}`)
  for (let n = 1; ; n++) {
    const path = `${base}${n > 1 ? ` (${n})` : ''}.slrun.json`
    if (existsSync(path)) continue
    writeFileSync(path, JSON.stringify(data, null, 2), { flag: 'wx' })
    return path
  }
}
