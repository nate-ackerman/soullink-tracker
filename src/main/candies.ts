/**
 * candies.ts — the "Add Rare Candies" button: closes the emulator, puts the
 * candies in the save file and opens the game again. The save as it was is
 * kept in the tracker's save-backups folder.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, extname, join } from 'path'
import { app } from 'electron'
import { closeEmulator } from './emulator'
import { launchGame, programPath, type LaunchConfig } from './launch'
import { addRareCandies, checkSave, type SaveCheck } from './saveEdit'
import { findSave, isRetroArch } from './saveFile'

export interface SaveStatus {
  /** The save file, or null if there isn't one yet */
  path: string | null
  /** When it was last written (ms) */
  savedAt: number | null
  check: SaveCheck | null
}

let last: { key: string; status: SaveStatus } | null = null

/** The run's save file as it is now; only read again when it has changed */
export function saveStatus(config: LaunchConfig, gameId: string): SaveStatus {
  const path = findSave(config, gameId)
  if (!path) return { path: null, savedAt: null, check: null }
  const { mtimeMs, size } = statSync(path)
  const key = [path, mtimeMs, size, gameId].join('|')
  if (last?.key !== key) {
    // The largest is under 1 MB: don't read something else that was picked by mistake
    const check: SaveCheck = size > 0x200000 ? { ok: false, reason: 'This isn\'t a save file.' } : checkSave(readFileSync(path), gameId)
    last = { key, status: { path, savedAt: mtimeMs, check } }
  }
  return last.status
}

/** A place for a copy of a save */
function backupPlace(name: string, ext = ''): string {
  const dir = join(app.getPath('userData'), 'save-backups')
  mkdirSync(dir, { recursive: true })
  return join(dir, `${name} ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}${ext}`)
}

function backUp(path: string, config: LaunchConfig): string {
  const game = config.game.trim()
  const file = backupPlace(basename(game, extname(game)), extname(path))
  copyFileSync(path, file)
  return file
}

/**
 * Every copy of a 3DS game uses the same save, so a new one would open the
 * last run's: moves that save, with everything in its folder, to the backups,
 * as if the game had never been played. Resolves to where it is now, or null
 * if there wasn't one. The emulator must be closed.
 */
export function setSaveAside(config: LaunchConfig, gameId: string): string | null {
  const save = findSave({ ...config, save: undefined }, gameId)
  if (!save) return null
  const folder = dirname(save)
  const place = backupPlace(`${gameId} save`)
  const parts = [folder, `${folder}.metadata`].filter((p) => existsSync(p))
  for (const p of parts) cpSync(p, join(place, basename(p)), { recursive: true })
  if (!readFileSync(join(place, basename(folder), basename(save))).equals(readFileSync(save))) throw new Error('The old save couldn\'t be copied.')
  for (const p of parts) rmSync(p, { recursive: true, force: true })
  return place
}

/** Writes beside the file and swaps it in, so a failure can't leave half a save */
function replaceFile(path: string, bytes: Uint8Array): void {
  const real = realpathSync(path)
  const temp = `${real}.tracker-tmp`
  try {
    writeFileSync(temp, bytes)
    renameSync(temp, real)
  } finally {
    rmSync(temp, { force: true })
  }
}

/** Resolves to where the save as it was is kept; rejects with a message to show */
export async function addCandiesToSave(config: LaunchConfig, gameId: string): Promise<{ backup: string }> {
  // Everything that could be wrong with the save, before anything is closed
  const before = saveStatus(config, gameId)
  if (!before.path || !before.check) throw new Error('There\'s no save file yet. Save in the game first.')
  if (!before.check.ok) throw new Error(before.check.reason)

  const wasRunning = await closeEmulator(programPath(config.emulator.trim()), before.path, isRetroArch(config))
  let backup: string
  try {
    // Read afresh: RetroArch writes the save as it closes
    const path = findSave(config, gameId) ?? before.path
    const edited = addRareCandies(readFileSync(path), gameId)
    backup = backUp(path, config)
    replaceFile(path, edited)
    const after = checkSave(readFileSync(path), gameId)
    if (!after.ok || !after.full) {
      replaceFile(path, readFileSync(backup))
      throw new Error('The save couldn\'t be changed, so it was put back as it was.')
    }
  } catch (err) {
    if (wasRunning) await launchGame(config).catch(() => { /* the first error matters more */ })
    throw err
  }
  try {
    await launchGame(config, true)
  } catch (err) {
    throw new Error(`The Rare Candies are in the save, but the game couldn't be opened again. ${(err as Error).message}`)
  }
  return { backup }
}
