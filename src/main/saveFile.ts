/**
 * saveFile.ts — finds the save file of a run's game.
 *
 * RetroArch names it after the game file, in its saves folder, in a folder
 * for the core (and/or the game's folder) inside it, or next to the game,
 * depending on its settings. Citra and Azahar keep it by title ID on their
 * virtual SD card. Other DS emulators put it next to the game.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, extname, join } from 'path'
import type { LaunchConfig } from './launch'

const home = homedir()
const isRetroArch = (config: LaunchConfig) => !!config.core?.trim() || /retroarch/i.test(basename(config.emulator.trim()))
export { isRetroArch }

/** The settings folder and default saves folder, for where RetroArch is installed */
function retroarchPlaces(emulator: string): { cfg: string[]; saves: string[] } {
  if (process.platform === 'win32') {
    const dir = dirname(emulator)
    const roaming = join(process.env.APPDATA ?? join(home, 'AppData\\Roaming'), 'RetroArch')
    return { cfg: [join(dir, 'retroarch.cfg'), join(roaming, 'retroarch.cfg')], saves: [join(dir, 'saves')] }
  }
  if (process.platform === 'darwin') {
    const support = join(home, 'Library/Application Support/RetroArch')
    return { cfg: [join(support, 'config/retroarch.cfg'), join(support, 'retroarch.cfg')], saves: [join(home, 'Documents/RetroArch/saves'), join(support, 'saves')] }
  }
  const config = join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'retroarch')
  return { cfg: [join(config, 'retroarch.cfg')], saves: [join(config, 'saves')] }
}

/** RetroArch's own settings (empty if they can't be read) */
export function retroarchConfig(emulator: string): Record<string, string> {
  for (const file of retroarchPlaces(emulator).cfg) {
    try {
      const out: Record<string, string> = {}
      for (const m of readFileSync(file, 'utf8').matchAll(/^\s*(\w+)\s*=\s*"([^"]*)"/gm)) out[m[1]] = m[2]
      return out
    } catch { /* not there: the next place */ }
  }
  return {}
}

/** Its saves folders: the one it's set to use, or the usual ones */
function retroarchSaveDirs(emulator: string): string[] {
  const set = retroarchConfig(emulator).savefile_directory
  if (!set || set === 'default') return retroarchPlaces(emulator).saves
  // ":" at the start is RetroArch's own folder, "~" is the home folder
  if (/^:[\\/]/.test(set)) return [join(dirname(emulator), set.slice(2))]
  return [set.replace(/^~(?=[\\/])/, home)]
}

const modified = (p: string) => { try { const s = statSync(p); return s.isFile() ? s.mtimeMs : 0 } catch { return 0 } }
const newest = (paths: string[]) => paths.map((p) => ({ p, at: modified(p) })).filter((f) => f.at).sort((a, b) => b.at - a.at)[0]?.p ?? null
const folders = (dir: string) => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)) } catch { return [] } }

function findDsSave(config: LaunchConfig): string | null {
  const game = config.game.trim()
  const name = basename(game, extname(game))
  const dirs = [dirname(game)]
  if (isRetroArch(config)) {
    for (const base of retroarchSaveDirs(config.emulator.trim())) {
      const inside = folders(base)
      dirs.push(base, ...inside, ...inside.flatMap(folders))
    }
  }
  return newest(dirs.flatMap((d) => ['.srm', '.sav', '.dsv'].map((ext) => join(d, name + ext))))
}

const TITLE_LOW: Record<string, string> = { x: '00055d00', y: '00055e00', 'omega-ruby': '0011c400', 'alpha-sapphire': '0011c500' }

/** The title ID in a 3DS game file's header, as the two folder names it gives */
function titleOf(game: string): [string, string] | null {
  try {
    const b = Buffer.alloc(0x120)
    const f = openSync(game, 'r')
    try { readSync(f, b, 0, b.length, 0) } finally { closeSync(f) }
    // .3ds / .cci start with NCSD (its media ID is the title's), .cxi / .app with NCCH
    const at = { NCSD: 0x108, NCCH: 0x118 }[b.toString('latin1', 0x100, 0x104)]
    if (!at) return null
    const hex = (o: number) => b.readUInt32LE(o).toString(16).padStart(8, '0')
    return [hex(at + 4), hex(at)]
  } catch { return null }
}

/** The virtual SD cards of this Citra (or Azahar, Lime3DS…) */
function sdCards(emulator: string): string[] {
  const name = /azahar/i.test(basename(emulator)) ? 'azahar' : /lime/i.test(basename(emulator)) ? 'lime' : /citra/i.test(basename(emulator)) ? 'citra' : null
  const folder = { azahar: ['Azahar', 'azahar-emu'], lime: ['Lime3DS', 'lime3ds-emu'], citra: ['Citra', 'citra-emu'] }
  const kinds = name ? [folder[name]] : Object.values(folder)
  const users = kinds.flatMap(([proper, unix]) =>
    process.platform === 'win32' ? [join(process.env.APPDATA ?? join(home, 'AppData\\Roaming'), proper)]
      : process.platform === 'darwin' ? [join(home, 'Library/Application Support', proper)]
        : [join(process.env.XDG_DATA_HOME ?? join(home, '.local/share'), unix)])
  // A "user" folder beside the program makes it portable, and is used instead
  const portable = join(dirname(/\.app\/?$/i.test(emulator) ? emulator.replace(/\/$/, '') : emulator), 'user')
  const roots = existsSync(portable) ? [portable] : users
  return roots.flatMap((root) => {
    const unixConfig = join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), basename(root), 'qt-config.ini')
    for (const ini of [join(root, 'config', 'qt-config.ini'), unixConfig]) {
      try {
        const text = readFileSync(ini, 'utf8')
        const custom = /^use_custom_storage=true/m.test(text) && /^sdmc_directory=(.+)$/m.exec(text)?.[1].trim().replace(/^"|"$/g, '').replace(/\\\\/g, '\\')
        if (custom) return [custom]
      } catch { /* no settings file there */ }
    }
    return [join(root, 'sdmc')]
  })
}

export const is3dsGame = (gameId: string) => gameId in TITLE_LOW

/** What each virtual SD card may have of this game: 0004000e has the official updates, in place of 00040000 */
function titleFolders(config: LaunchConfig, gameId: string, kind?: '0004000e'): string[] {
  const title = titleOf(config.game.trim()) ?? (TITLE_LOW[gameId] ? ['00040000', TITLE_LOW[gameId]] : null)
  if (!title) return []
  const zeros = '0'.repeat(32)
  return sdCards(config.emulator.trim()).map((sd) => join(sd, 'Nintendo 3DS', zeros, zeros, 'title', kind ?? title[0], title[1]))
}

const find3dsSave = (config: LaunchConfig, gameId: string) => newest(titleFolders(config, gameId).map((d) => join(d, 'data', '00000001', 'main')))

/** The folder of an official update for this game, if one is installed in the emulator */
export function find3dsUpdate(config: LaunchConfig, gameId: string): string | null {
  return titleFolders(config, gameId, '0004000e').find((d) => {
    try { return readdirSync(join(d, 'content')).some((f) => /\.(tmd|app)$/i.test(f)) } catch { return false }
  }) ?? null
}

/** The save file of this launch's game, or null if there isn't one yet */
export function findSave(config: LaunchConfig, gameId: string): string | null {
  const chosen = config.save?.trim()
  if (chosen) return modified(chosen) ? chosen : null
  return is3dsGame(gameId) ? find3dsSave(config, gameId) : findDsSave(config)
}
