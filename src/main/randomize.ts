/**
 * randomize.ts — makes a new randomized game for a run, by running the
 * player's own copy of the Universal Pokémon Randomizer (a Java program) on a
 * clean DS or 3DS game file with their settings file. The clean file is only read.
 *
 * Works with FVX, which brings its own Java and can be given a seed, and with
 * ZX (4.2 and newer), which FVX continues.
 */
import { randomBytes } from 'crypto'
import { spawn, execFile } from 'child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, extname, join } from 'path'
import { promisify } from 'util'
import { app } from 'electron'
import { setSaveAside } from './candies'
import { findRunning } from './emulator'
import { programPath, type LaunchConfig } from './launch'
import { replaceMovesIn } from './romEdit'
import { find3dsUpdate, findSave, is3dsGame } from './saveFile'

export interface RandomizeOptions {
  /** UPR-FVX.jar or PokeRandoZX.jar */
  jar: string
  /** The .rnqs settings file */
  settings: string
  /** The clean .nds file (or .3ds, .cci, .cxi, .cia) */
  source: string
  /** The new file's name; left out, the clean game's with the run's added */
  name?: string
  /** The folder to save it in; left out, the clean game's */
  folder?: string
  runName: string
  gameId: string
  /** Also take Dragon Rage and Sonic Boom out */
  replaceMoves: boolean
  /** FVX only: the same seed, settings and clean game make the same game. Left out, a new one is picked */
  seed?: string
  /** Keep the randomizer's log, which says where everything is */
  log: boolean
  /** 3DS games: move the save all copies of the game share out of the way, so the new one starts from the beginning */
  newSave?: boolean
  /** How the run's game is launched, if that's known: where its save is found */
  launch?: LaunchConfig
}

export interface Randomized {
  game: string
  log: string | null
  /** What was used, for others to make the same game; null if the randomizer can't be given one */
  seed: string | null
  /** Places Dragon Rage and Sonic Boom were replaced in; null if not asked for, or it couldn't be done */
  replaced: number | null
  /** Where the save from before was moved to, if it was */
  oldSave: string | null
  notes: string[]
}

const run = promisify(execFile)
/** Far longer than a game takes (a 3DS one is up to 2 GB): something is stuck */
const TIMEOUT_MS = { ds: 10 * 60_000, '3ds': 30 * 60_000 }
type System = keyof typeof TIMEOUT_MS
const EXTENSIONS = { ds: ['.nds'], '3ds': ['.3ds', '.cci', '.cxi', '.cia', '.app'] }

export type RandomizerKind = 'fvx' | 'zx'

/** Where to get the randomizer this was tested with, for this computer (FVX comes with Java, so it differs) */
export function randomizerDownload(): { version: string; url: string } {
  const arm = process.arch === 'arm64' || app.runningUnderARM64Translation
  const system = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? (arm ? 'Mac_ARM' : 'Mac_x86') : arm ? 'Linux_ARM' : 'Linux_x86'
  return { version: '1.6.3', url: `https://github.com/upr-fvx/universal-pokemon-randomizer-fvx/releases/download/vFVX1.6.3/UPR_FVX-v1_6_3-${system}.zip` }
}

/** Which randomizer a .jar is; null if it isn't one that can be run from here */
export function randomizerKind(jar: string): RandomizerKind | null {
  try {
    // File names inside a jar are plain text: this one is what understands the arguments (a launcher .jar, or 1.7.2, doesn't have it)
    const b = readFileSync(jar.trim())
    return !b.includes('CliRandomizer') ? null : b.includes('com/uprfvx/') ? 'fvx' : 'zx'
  } catch { return null }
}

const CANT_SAVE = 'The new game can\'t be saved in that folder. Choose another one under "Save in".'

const isFile = (p: string) => { try { return statSync(p).isFile() } catch { return false } }
const isFolder = (p: string) => { try { return statSync(p).isDirectory() } catch { return false } }
const inEach = (folder: string, ...rest: string[]) => { try { return readdirSync(folder).sort().reverse().map((d) => join(folder, d, ...rest)) } catch { return [] } }

/** Places Java may be: an app opened from the desktop doesn't always see what a terminal would */
async function javaPlaces(): Promise<string[]> {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const places = process.env.JAVA_HOME ? [join(process.env.JAVA_HOME, 'bin', exe)] : []
  if (process.platform === 'darwin') {
    // The java in /usr/bin only points to an installed one, which this names
    const found = await run('/usr/libexec/java_home').then((r) => r.stdout.trim(), () => '')
    if (found) places.push(join(found, 'bin', exe))
    places.push('/opt/homebrew/opt/openjdk/bin/java', '/usr/local/opt/openjdk/bin/java')
  } else if (process.platform === 'win32') {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Programs')]) {
      if (root) for (const maker of ['Eclipse Adoptium', 'Java', 'Microsoft', 'Zulu', 'Amazon Corretto', 'BellSoft']) places.push(...inEach(join(root, maker), 'bin', exe))
    }
  }
  places.push(join(homedir(), '.sdkman', 'candidates', 'java', 'current', 'bin', exe))
  return [exe, ...places.filter(isFile)]
}

interface Java { path: string; wide: boolean }

/** The Java that comes in FVX's folder, if it can be used */
async function ownJava(jar: string): Promise<string | null> {
  const path = join(dirname(jar), 'java', 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
  if (!isFile(path)) return null
  if (process.platform === 'darwin') {
    // Just downloaded: the Mac would block it, with a warning, until FVX's own launcher has been opened once
    const blocked = await run('/usr/bin/xattr', ['-p', 'com.apple.quarantine', path]).then(() => true, () => false)
    if (blocked) return null
  }
  // Unzipping doesn't always leave it runnable
  if (process.platform !== 'win32') try { chmodSync(path, statSync(path).mode | 0o111) } catch { /* it may be already */ }
  return path
}

/** The Javas that run, best first: the randomizer's own, then 64-bit ones (they can use more memory) */
async function findJavas(jar: string): Promise<Java[]> {
  const own = await ownJava(jar)
  const found: Java[] = []
  for (const path of [...(own ? [own] : []), ...await javaPlaces()]) {
    try {
      const { stdout, stderr } = await run(path, ['-version'], { windowsHide: true, timeout: 20_000 })
      found.push({ path, wide: /64-Bit/i.test(stdout + stderr) })
      if (path === own) break
    } catch { /* not there, or not a working one */ }
  }
  return found.sort((a, b) => Number(b.wide) - Number(a.wide))
}

function noJava(kind: RandomizerKind, jar: string): string {
  if (kind === 'zx') return 'The randomizer needs Java, which wasn\'t found on this computer. Install it from adoptium.net, then try again.'
  if (process.platform === 'darwin') {
    // The launcher unblocks what comes with it; run this way it works even if the Mac won't open it
    return `The Java that comes with this randomizer couldn't be used. Open the randomizer once with its launcher, then try again. If the launcher won't open, run this in Terminal: bash "${join(dirname(jar), 'launcher.command')}" (If that doesn't help, check that you downloaded the right one: ARM for Apple chips, x86 for Intel.)`
  }
  return 'The Java that comes with this randomizer couldn\'t be used. Check that you unzipped the whole download and kept its files together, and that it\'s the one for this computer.'
}

/** The randomizer needs a newer Java than the one it was run with */
class OldJava extends Error {}

/** What went wrong, from what the randomizer printed */
function reasonFrom(printed: string): string {
  // Java starts by listing any options set for the whole computer, and the randomizer ends with
  // how to use it (which mentions settings files), whatever went wrong
  const output = printed.replace(/^Picked up .*$/gm, '').replace(/^Usage: [\s\S]*/m, '')
  const known: [RegExp, string][] = [
    [/settings from a newer version/i, 'The settings file was made with a newer version of the randomizer than this one. Update the randomizer, or save the settings again with this version.'],
    [/settings file is too old/i, 'The settings file is from a very old version of the randomizer, or isn\'t a .rnqs file. Make it again in this version.'],
    [/OutOfMemoryError|reserve enough space|Invalid maximum heap/i, 'The randomizer ran out of memory. Close some programs and try again.'],
    [/No space left|not enough space/i, 'There isn\'t enough disk space for another copy of the game file.'],
    [/not writable|Permission denied|Access is denied/i, CANT_SAVE],
    [/ENCRYPTED_ROM/, 'This game file is encrypted, so the randomizer can\'t use it. It needs a decrypted copy.'],
    [/not a supported ROM|UNSUPPORTED_ROM|INVALID_(TOO_SHORT|\w+_FILE)/i, 'The randomizer doesn\'t support this game file. Check that it\'s a clean copy of a Pokémon game.'],
    [/Could not read (source ROM|settings) file|No such file|FileNotFound/i, 'The randomizer couldn\'t open one of the files. If a file or folder name has unusual characters, rename it and try again.'],
    [/fromString|Base64|settings (string|length|file)|Settings\.read/i, 'The randomizer couldn\'t read the settings file. Files saved by another randomizer or version may not work: make the settings again in this one, and save them as a new .rnqs file.'],
  ]
  const match = known.find(([pattern]) => pattern.test(output))
  if (match) return match[1]
  const line = output.split(/\r?\n/).find((l) => /exception|error/i.test(l) && !/^ERROR: Randomization failed/.test(l))
  return `The randomizer couldn't make the game${line ? `: ${line.trim().slice(0, 200)}` : '.'}`
}

/** Java reads file names by the language settings, which an app opened from the desktop may not have: without them "Pokémon.nds" isn't found */
function javaEnv(): NodeJS.ProcessEnv {
  const { LC_ALL, LC_CTYPE, LANG } = process.env
  if (process.platform === 'win32' || /utf-?8/i.test(LC_ALL || LC_CTYPE || LANG || '')) return process.env
  return { ...process.env, LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
}

function runJar(java: Java, jar: string, args: string[], system: System): Promise<void> {
  return new Promise((resolve, reject) => {
    // Headless: a randomizer that doesn't know these arguments stops, instead of opening its window
    const child = spawn(java.path, [`-Xmx${system === '3ds' ? 4096 : java.wide ? 2048 : 1024}M`, '-Djava.awt.headless=true', '-jar', jar, 'cli', ...args], { cwd: dirname(jar), env: javaEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    const keep = (d: Buffer) => { if (output.length < 200_000) output += d.toString() }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    let stuck = false
    const timer = setTimeout(() => { stuck = true; child.kill('SIGKILL') }, TIMEOUT_MS[system])
    // Closing the tracker stops it too
    const exits: NodeJS.EventEmitter = process
    const stop = () => child.kill('SIGKILL')
    exits.once('exit', stop)
    const done = () => { clearTimeout(timer); exits.removeListener('exit', stop) }
    child.once('error', (err) => { done(); reject(new Error(`Couldn't start Java: ${err.message}`)) })
    child.once('close', (code) => {
      done()
      if (stuck) reject(new Error('The randomizer took too long, so it was stopped.'))
      else if (/UnsupportedClassVersionError/.test(output)) reject(new OldJava('The Java on this computer is too old for this randomizer. Install a newer one from adoptium.net, then try again.'))
      else if (code !== 0) reject(new Error(reasonFrom(output)))
      else resolve()
    })
  })
}

/** Text as a file name that works on any computer; empty if nothing is left of it */
export function asFileName(text: string): string {
  const name = text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').slice(0, 100).replace(/[. ]+$/, '')
  // Names Windows keeps for itself
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `${name} game` : name
}

/** The name asked for, or "Black 2 - Our run.nds"; numbered if there's a game by that name, or (DS) a save the new game would pick up */
function newGamePath(o: RandomizeOptions, source: string, folder: string, ext: string): string {
  const name = asFileName((o.name ?? '').trim().replace(/\.(nds|3ds|cci|cxi|cia)$/i, '')) || `${basename(source, extname(source))} - ${asFileName(o.runName).slice(0, 60).trim() || 'randomized'}`
  const base = join(folder, name)
  for (let n = 1; ; n++) {
    const game = `${base}${n > 1 ? ` (${n})` : ''}${ext}`
    if (existsSync(game) || existsSync(`${game}.log`)) continue
    let save: string | null = null
    try { save = o.launch && ext === '.nds' ? findSave({ ...o.launch, game, save: undefined }, o.gameId) : null } catch { /* can't be looked for: not a reason to stop */ }
    if (!save) return game
  }
}

let busy = false

export async function randomize(o: RandomizeOptions): Promise<Randomized> {
  const [jar, settings, source] = [o.jar.trim(), o.settings.trim(), o.source.trim()]
  if (!isFile(jar)) throw new Error(`Couldn't find the randomizer at ${o.jar}`)
  if (!isFile(settings)) throw new Error(`Couldn't find the settings file at ${o.settings}`)
  if (!isFile(source)) throw new Error(`Couldn't find the clean game file at ${o.source}`)
  const system: System = is3dsGame(o.gameId) ? '3ds' : 'ds'
  if (!EXTENSIONS[system].includes(extname(source).toLowerCase())) throw new Error(`The clean game has to be ${system === 'ds' ? 'a .nds' : 'a .3ds, .cci, .cxi or .cia'} file. If yours is in a zip, unpack it first.`)
  const folder = o.folder?.trim() || dirname(source)
  if (!isFolder(folder)) throw new Error(`Couldn't find the folder to save in at ${folder}`)
  const kind = randomizerKind(jar)
  if (!kind) throw new Error('That isn\'t the randomizer, or it\'s too old to be run from here. Choose UPR-FVX.jar, or PokeRandoZX.jar version 4.2 or newer (not the launcher).')
  const asked = o.seed?.trim()
  if (asked && kind !== 'fvx') throw new Error('This randomizer can\'t be given a seed. FVX can.')
  if (asked && !/^-?\d{1,18}$/.test(asked)) throw new Error('A seed is a whole number of up to 18 digits.')
  const emulator = o.launch && programPath(o.launch.emulator.trim())
  const moveSave = system === '3ds' && !!o.newSave
  if (moveSave && emulator && (await findRunning(emulator)).length) throw new Error('Close the emulator first: the old save can only be moved while the game isn\'t open.')
  if (busy) throw new Error('A game is already being randomized.')
  busy = true
  // What the randomizer writes; for 3DS, the game without the card around it
  const ext = system === '3ds' ? '.cxi' : '.nds'
  const temp = join(folder, `tracker-randomizing${ext}`)
  const tempLog = `${temp}.log`
  const clean = () => { for (const f of [temp, tempLog]) rmSync(f, { force: true }) }
  try {
    try { clean(); writeFileSync(temp, '') } catch (err) {
      throw new Error((err as NodeJS.ErrnoException).code === 'ENOSPC' ? 'There isn\'t enough space on the disk for the new game.' : CANT_SAVE)
    }
    const found = await findJavas(jar)
    if (!found.length) throw new Error(noJava(kind, jar))
    const javas = system === '3ds' ? found.filter((j) => j.wide) : found
    if (!javas.length) throw new Error('3DS games need a 64-bit Java, and the one on this computer is 32-bit. Install the 64-bit one from adoptium.net, then try again.')
    const seed = kind === 'fvx' ? asked || String(randomBytes(6).readUIntBE(0, 6)) : null
    const args = ['-s', settings, '-i', source, '-o', temp, '-l', ...(seed ? ['-z', seed] : [])]
    for (const [i, java] of javas.entries()) {
      clean()
      try { await runJar(java, jar, args, system); break } catch (err) {
        if (!(err instanceof OldJava)) throw err
        if (i === javas.length - 1) throw kind === 'fvx' ? new Error(noJava(kind, jar)) : err
      }
    }
    // FVX says it succeeded even if it stopped partway; it writes in its log only once the game is saved
    const unfinished = kind === 'fvx' && !(isFile(tempLog) && statSync(tempLog).size > 100)
    if (unfinished || !isFile(temp) || statSync(temp).size < 0x4000) {
      throw new Error(`The randomizer couldn't finish the game with these settings. ${asked ? 'Try another seed' : 'Try again'}; if it keeps happening, loosen the strictest settings, or randomize in its own window to see what's wrong.`)
    }

    const notes: string[] = []
    let replaced: number | null = null
    if (o.replaceMoves) {
      try {
        const plan = replaceMovesIn(temp)
        replaced = plan.changes.length
        notes.push(...plan.notes)
      } catch (err) {
        // It may be half changed, so it isn't kept
        throw new Error(`The game was randomized, but Dragon Rage and Sonic Boom couldn't be replaced in it, so it wasn't kept: ${(err as Error).message} You can turn that off and try again.`)
      }
    }
    const game = newGamePath(o, source, folder, ext)
    renameSync(temp, game)
    let log: string | null = null
    if (o.log && isFile(tempLog)) { log = `${game}.log`; renameSync(tempLog, log) }
    let oldSave: string | null = null
    if (system === '3ds') {
      if (moveSave) {
        const byHand = 'If the new game opens an old save, erase it at the title screen: hold Up, X and B.'
        try {
          if (!o.launch) notes.push(byHand)
          else if (emulator && (await findRunning(emulator)).length) notes.push(`The emulator was opened in the meantime, so the old save wasn't moved. ${byHand}`)
          else oldSave = setSaveAside({ ...o.launch, game }, o.gameId)
        } catch (err) { notes.push(`The old save couldn't be moved (${(err as Error).message}). ${byHand}`) }
      }
      const update = o.launch && find3dsUpdate({ ...o.launch, game }, o.gameId)
      if (update) notes.push(`An official update for this game is installed in the emulator. It goes on top of the randomized game, so it can undo parts of it (such as TMs) or crash it. To remove it, close the emulator and delete this folder: ${update}`)
    }
    return { game, log, seed, replaced, oldSave, notes }
  } finally {
    busy = false
    try { clean() } catch { /* in use: it's replaced next time */ }
  }
}
