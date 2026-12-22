/**
 * randomize.ts — makes a new randomized game for a run, by running the
 * player's own copy of the Universal Pokémon Randomizer (a Java program) on a
 * clean DS game file with their settings file. The clean file is only read.
 */
import { spawn, execFile } from 'child_process'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, extname, join } from 'path'
import { promisify } from 'util'
import type { LaunchConfig } from './launch'
import { replaceMovesIn } from './romEdit'
import { findSave } from './saveFile'

export interface RandomizeOptions {
  /** PokeRandoZX.jar */
  jar: string
  /** The .rnqs settings file */
  settings: string
  /** The clean .nds file */
  source: string
  /** Added to the new file's name */
  runName: string
  gameId: string
  /** Also take Dragon Rage and Sonic Boom out */
  replaceMoves: boolean
  /** Keep the randomizer's log, which says where everything is */
  log: boolean
  /** How the run's game is launched, if that's set up: a name whose save already exists isn't used */
  launch?: LaunchConfig
}

export interface Randomized {
  game: string
  log: string | null
  /** Places Dragon Rage and Sonic Boom were replaced in; null if not asked for, or it couldn't be done */
  replaced: number | null
  notes: string[]
}

const run = promisify(execFile)
/** Far longer than a DS game takes: something is stuck */
const TIMEOUT_MS = 10 * 60_000

const isFile = (p: string) => { try { return statSync(p).isFile() } catch { return false } }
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

/** A Java that runs, a 64-bit one if there is one (it can use more memory) */
async function findJava(): Promise<{ path: string; wide: boolean }> {
  let narrow: string | null = null
  for (const path of await javaPlaces()) {
    try {
      const { stdout, stderr } = await run(path, ['-version'], { windowsHide: true, timeout: 20_000 })
      if (/64-Bit/i.test(stdout + stderr)) return { path, wide: true }
      narrow ??= path
    } catch { /* not there, or not a working one */ }
  }
  if (narrow) return { path: narrow, wide: false }
  throw new Error('The randomizer needs Java, which wasn\'t found on this computer. Install it from adoptium.net, then try again.')
}

/** What went wrong, from what the randomizer printed */
function reasonFrom(printed: string): string {
  // Java starts by listing any options set for the whole computer, and the randomizer ends with
  // how to use it (which mentions settings files), whatever went wrong
  const output = printed.replace(/^Picked up .*$/gm, '').replace(/^Usage: [\s\S]*/m, '')
  const known: [RegExp, string][] = [
    [/settings from a newer version/i, 'The settings file was made with a newer version of the randomizer than this one. Update the randomizer, or save the settings again with this version.'],
    [/settings file is too old/i, 'The settings file is from a very old version of the randomizer, or isn\'t a .rnqs file. Make it again in this version.'],
    [/UnsupportedClassVersionError/, 'The Java on this computer is too old for this randomizer. Install a newer one from adoptium.net, then try again.'],
    [/OutOfMemoryError|reserve enough space|Invalid maximum heap/i, 'The randomizer ran out of memory. Close some programs and try again.'],
    [/No space left|not enough space/i, 'There isn\'t enough disk space for another copy of the game file.'],
    [/not writable|Permission denied|Access is denied/i, 'The new game goes in the same folder as the clean one, and that folder can\'t be written to. Move the clean game file somewhere else.'],
    [/not a supported ROM/i, 'The randomizer doesn\'t support this game file. Check that it\'s a clean copy of a Pokémon game.'],
    [/Could not read (source ROM|settings) file|No such file|FileNotFound/i, 'The randomizer couldn\'t open one of the files. If a file or folder name has unusual characters, rename it and try again.'],
    [/fromString|Base64|settings (string|length|file)|Settings\.read/i, 'The randomizer couldn\'t read the settings file. Check that it\'s a .rnqs file saved by this randomizer.'],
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

function runJar(java: { path: string; wide: boolean }, jar: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    // Headless: a randomizer that doesn't know these arguments stops, instead of opening its window
    const child = spawn(java.path, [`-Xmx${java.wide ? 2048 : 1024}M`, '-Djava.awt.headless=true', '-jar', jar, 'cli', ...args], { cwd: dirname(jar), env: javaEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    const keep = (d: Buffer) => { if (output.length < 200_000) output += d.toString() }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    let stuck = false
    const timer = setTimeout(() => { stuck = true; child.kill('SIGKILL') }, TIMEOUT_MS)
    // Closing the tracker stops it too
    const exits: NodeJS.EventEmitter = process
    const stop = () => child.kill('SIGKILL')
    exits.once('exit', stop)
    const done = () => { clearTimeout(timer); exits.removeListener('exit', stop) }
    child.once('error', (err) => { done(); reject(new Error(`Couldn't start Java: ${err.message}`)) })
    child.once('close', (code) => {
      done()
      if (stuck) reject(new Error('The randomizer took too long, so it was stopped.'))
      else if (code !== 0) reject(new Error(reasonFrom(output)))
      else resolve()
    })
  })
}

/** "Black 2 - Our run.nds" beside the clean game: a name with no game yet, nor a save the new game would pick up */
function newGamePath(o: RandomizeOptions, source: string): string {
  const runName = o.runName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '') || 'randomized'
  const base = join(dirname(source), `${basename(source, extname(source))} - ${runName}`)
  for (let n = 1; ; n++) {
    const game = `${base}${n > 1 ? ` (${n})` : ''}.nds`
    if (existsSync(game)) continue
    let save: string | null = null
    try { save = o.launch ? findSave({ ...o.launch, game, save: undefined }, o.gameId) : null } catch { /* can't be looked for: not a reason to stop */ }
    if (!save) return game
  }
}

let busy = false

export async function randomize(o: RandomizeOptions): Promise<Randomized> {
  const [jar, settings, source] = [o.jar.trim(), o.settings.trim(), o.source.trim()]
  if (!isFile(jar)) throw new Error(`Couldn't find the randomizer at ${o.jar}`)
  if (!isFile(settings)) throw new Error(`Couldn't find the settings file at ${o.settings}`)
  if (!isFile(source)) throw new Error(`Couldn't find the clean game file at ${o.source}`)
  if (extname(source).toLowerCase() !== '.nds') throw new Error('The clean game has to be a .nds file. If yours is in a zip, unpack it first.')
  // File names inside a jar are plain text: this one is what understands the arguments (the launcher .jar doesn't have it)
  if (!readFileSync(jar).includes('CliRandomizer')) throw new Error('That isn\'t the randomizer, or it\'s too old to be run from here. Choose PokeRandoZX.jar, version 4.2 or newer (not the launcher).')
  if (busy) throw new Error('A game is already being randomized.')
  busy = true
  const temp = join(dirname(source), 'tracker-randomizing.nds')
  const tempLog = `${temp}.log`
  const clean = () => { for (const f of [temp, tempLog]) rmSync(f, { force: true }) }
  try {
    const java = await findJava()
    clean()
    await runJar(java, jar, ['-s', settings, '-i', source, '-o', temp, ...(o.log ? ['-l'] : [])])
    if (!isFile(temp) || statSync(temp).size < 0x4000) throw new Error('The randomizer finished, but didn\'t make a game file.')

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
    const game = newGamePath(o, source)
    renameSync(temp, game)
    let log: string | null = null
    if (o.log && isFile(tempLog)) { log = `${game}.log`; renameSync(tempLog, log) }
    return { game, log, replaced, notes }
  } finally {
    busy = false
    try { clean() } catch { /* in use: it's replaced next time */ }
  }
}
