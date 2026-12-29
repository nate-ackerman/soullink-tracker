/**
 * launch.ts — starts the run's game in an emulator.
 *
 * A launch is an emulator (RetroArch, Citra, Azahar, melonDS…), an optional
 * libretro core (for RetroArch) and the game file. RetroArch is started as
 * `retroarch -L <core> <game>`, with network commands turned on for the
 * session so Live Game can connect; any other emulator as `<emulator> <game>`.
 * On a Mac, a picked .app runs the program inside it.
 */
import { spawn } from 'child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { basename, join } from 'path'
import { app, dialog, type BrowserWindow } from 'electron'
import { RETROARCH_PORT } from './emulator'
import { retroarchConfig } from './saveFile'

export interface LaunchConfig {
  emulator: string
  core?: string
  game: string
  /** Its save file; left out, it's looked for where the emulator keeps them */
  save?: string
}

export type PickKind = 'emulator' | 'core' | 'game' | 'save' | 'randomizer' | 'settings' | 'clean' | 'folder'

/** The program to run: a Mac .app's executable (from its Info.plist), else the path as given */
export function programPath(emulator: string): string {
  if (!/\.app\/?$/i.test(emulator)) return emulator
  const bundle = emulator.replace(/\/$/, '')
  let name = basename(bundle).replace(/\.app$/i, '')
  try {
    const plist = readFileSync(join(bundle, 'Contents', 'Info.plist'), 'utf8')
    const m = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)
    if (m) name = m[1]
  } catch { /* no readable Info.plist: the bundle's own name */ }
  return join(bundle, 'Contents', 'MacOS', name)
}

const isFile = (p: string) => { try { return statSync(p).isFile() } catch { return false } }

/**
 * RetroArch settings for a launch: network commands on, for Live Game, and
 * saves written every few seconds (by default only when it closes), so a save
 * made in the game can be found while it's running. `freshStart`: don't load a
 * save state over the save file, which has just been edited; RetroArch's own
 * settings aren't saved that time, so that this one doesn't stick.
 */
function retroarchAppendConfig(emulator: string, freshStart: boolean): string {
  const file = join(app.getPath('userData'), 'retroarch-live.cfg')
  const own = retroarchConfig(emulator)
  const lines = ['network_cmd_enable = "true"', `network_cmd_port = "${RETROARCH_PORT}"`]
  if (!(Number(own.autosave_interval) > 0)) lines.push('autosave_interval = "10"')
  if (freshStart && own.savestate_auto_load === 'true') lines.push('savestate_auto_load = "false"', 'config_save_on_exit = "false"')
  writeFileSync(file, lines.join('\n') + '\n')
  return file
}

/**
 * Starts the emulator, detached so it keeps running if the tracker closes.
 * Rejects with a message to show if a file is missing, the program can't be
 * started, or it quits within a couple of seconds.
 */
export async function launchGame(config: LaunchConfig, freshStart = false): Promise<void> {
  const program = programPath(config.emulator.trim())
  const game = config.game.trim()
  const core = config.core?.trim() || undefined
  if (!program || !isFile(program)) throw new Error(`Couldn't find the emulator at ${config.emulator}`)
  if (!game || !isFile(game)) throw new Error(`Couldn't find the game file at ${config.game}`)
  if (core && !isFile(core)) throw new Error(`Couldn't find the core at ${core}`)
  const args = core ? ['-L', core, '--appendconfig', retroarchAppendConfig(config.emulator.trim(), freshStart), game] : [game]

  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, args, { detached: true, stdio: 'ignore' })
    const timer = setTimeout(() => { child.removeAllListeners(); child.unref(); resolve() }, 2000)
    child.once('error', (err) => { clearTimeout(timer); reject(new Error(`Couldn't start ${basename(program)}: ${err.message}`)) })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`${basename(program)} closed straight away (${signal ?? `exit code ${code}`}). Check that the core and game file are right.`))
    })
  })
}

/** Usual install places, for filling in a new launch: the first that exists of each */
export function launchDefaults(system: 'ds' | '3ds'): Partial<LaunchConfig> {
  const home = homedir()
  const first = (paths: string[]) => paths.find((p) => existsSync(p))
  if (process.platform === 'darwin') {
    return system === 'ds'
      ? {
          emulator: first(['/Applications/RetroArch.app', join(home, 'Applications/RetroArch.app')]),
          core: first([join(home, 'Library/Application Support/RetroArch/cores/melondsds_libretro.dylib')]),
        }
      : { emulator: first(['/Applications/Azahar.app', '/Applications/Citra.app', '/Applications/citra-qt.app', join(home, 'Applications/Azahar.app')]) }
  }
  if (process.platform === 'win32') {
    const roots = ['C:\\RetroArch-Win64', 'C:\\RetroArch', join(home, 'AppData\\Roaming\\RetroArch')]
    return system === 'ds'
      ? {
          emulator: first(roots.map((r) => join(r, 'retroarch.exe'))),
          core: first(roots.map((r) => join(r, 'cores', 'melondsds_libretro.dll'))),
        }
      : { emulator: first([join(home, 'AppData\\Local\\Programs\\Azahar\\azahar.exe'), 'C:\\Program Files\\Azahar\\azahar.exe', join(home, 'AppData\\Local\\Citra\\nightly\\citra-qt.exe')]) }
  }
  return system === 'ds'
    ? { emulator: first(['/usr/bin/retroarch', '/usr/local/bin/retroarch']), core: first([join(home, '.config/retroarch/cores/melondsds_libretro.so')]) }
    : { emulator: first(['/usr/bin/azahar', '/usr/local/bin/azahar', '/usr/bin/citra-qt']) }
}

/** A file picker for one part of a launch; resolves to the chosen path, or null */
export async function pickLaunchFile(win: BrowserWindow | null, kind: PickKind, current?: string): Promise<string | null> {
  const filters = {
    emulator: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : process.platform === 'darwin' ? [{ name: 'Apps', extensions: ['app'] }] : [],
    core: [{ name: 'Libretro cores', extensions: ['dylib', 'dll', 'so'] }],
    game: [{ name: 'Games', extensions: ['nds', '3ds', 'cci', 'cxi', 'cia', 'app'] }],
    save: [],
    randomizer: [{ name: 'Randomizer', extensions: ['jar'] }],
    settings: [{ name: 'Randomizer settings', extensions: ['rnqs'] }],
    clean: [{ name: 'Games', extensions: ['nds', '3ds', 'cci', 'cxi', 'cia', 'app'] }],
    folder: [],
  }[kind]
  const titles = { emulator: 'Choose your emulator', core: 'Choose the RetroArch core', game: 'Choose your game file', save: 'Choose the save file', randomizer: 'Choose the randomizer (UPR-FVX.jar or PokeRandoZX.jar)', settings: 'Choose your randomizer settings', clean: 'Choose a clean game file', folder: 'Choose where to save the new game' }
  const options: Electron.OpenDialogOptions = {
    title: titles[kind],
    defaultPath: current || undefined,
    properties: kind === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile'],
    filters: filters.length ? [...filters, { name: 'All files', extensions: ['*'] }] : undefined,
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}
