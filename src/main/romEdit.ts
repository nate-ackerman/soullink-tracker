/**
 * romEdit.ts — the "Replace Dragon Rage and Sonic Boom" button: changes the
 * run's DS or 3DS game file, under the same name so its save and launch setup
 * still fit, and keeps the original beside it.
 */
import { closeSync, constants, existsSync, fsyncSync, openSync, realpathSync, renameSync, rmSync, statSync, writeSync } from 'fs'
import { copyFile } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import { findRunning } from './emulator'
import { programPath, type LaunchConfig } from './launch'
import type { MoveChange, RomPlan } from './romMoves'
import { planMovesIn } from './romMoves6'

function gameFile(config: LaunchConfig): string {
  const game = config.game.trim()
  if (!existsSync(game) || !statSync(game).isFile()) throw new Error(`Couldn't find the game file at ${config.game}`)
  const ext = extname(game).toLowerCase()
  if (ext === '.cia') throw new Error('This can\'t change .cia files. It works on .nds, .3ds, .cci and .cxi files.')
  if (!['.nds', '.3ds', '.cci', '.cxi', '.app'].includes(ext)) throw new Error('This works on .nds, .3ds, .cci and .cxi game files. If yours is in a zip, unpack it first.')
  return realpathSync(game)
}

export function scanMoves(config: LaunchConfig): { changes: MoveChange[]; notes: string[] } {
  const { changes, notes } = planMovesIn(gameFile(config))
  return { changes, notes }
}

/** A name beside the game that isn't taken: "Black 2 (original).nds", "(original 2)"… */
function backupName(game: string): string {
  const ext = extname(game)
  const base = join(dirname(game), basename(game, ext))
  for (let n = 1; ; n++) {
    const file = `${base} (original${n > 1 ? ` ${n}` : ''})${ext}`
    if (!existsSync(file)) return file
  }
}

/** Changes the moves in a file as it stands; if that fails, the file is no good any more */
export function replaceMovesIn(file: string): RomPlan {
  const plan = planMovesIn(file)
  if (!plan.changes.length) return plan
  const fd = openSync(file, 'r+')
  try {
    for (const { at, bytes } of plan.patches) if (writeSync(fd, bytes, 0, bytes.length, at) !== bytes.length) throw new Error('Couldn\'t write the changed game file.')
    fsyncSync(fd)
  } finally { closeSync(fd) }
  // Read the result through afresh: it must still make sense, with nothing left but what's in the notes
  if (planMovesIn(file).changes.length) throw new Error('The changed game file didn\'t come out right.')
  return plan
}

/** Resolves to where the original is and how many places changed; rejects with a message to show */
export async function replaceMoves(config: LaunchConfig): Promise<{ backup: string; count: number }> {
  const game = gameFile(config)
  if ((await findRunning(programPath(config.emulator.trim()))).length) throw new Error('Save in the game and close the emulator first, then try again.')
  if (!planMovesIn(game).changes.length) throw new Error('There\'s nothing to replace in this game file.')

  const temp = `${game}.tracker-tmp`
  const backup = backupName(game)
  let count: number
  try {
    // A 3DS game is a gigabyte or two; where the disk can, the copy shares its space
    await copyFile(game, temp, constants.COPYFILE_FICLONE)
    count = replaceMovesIn(temp).changes.length
    renameSync(game, backup)
    try { renameSync(temp, game) } catch (err) { renameSync(backup, game); throw err }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOSPC') throw new Error('There isn\'t enough disk space for a second copy of the game file.')
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') throw new Error('The game file can\'t be changed: it\'s in use, or its folder is read-only. Close the emulator and try again.')
    throw err
  } finally {
    rmSync(temp, { force: true })
  }
  return { backup, count }
}
