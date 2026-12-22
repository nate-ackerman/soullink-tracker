/**
 * emulator.ts — finds the running emulator and closes it.
 *
 * RetroArch may write the save file only as it closes, so it's asked to quit
 * (over its network commands, or on Windows as its window's X would) and is
 * never forced to: if it won't, the player closes it. Other emulators have
 * written the save by the time the game says it has saved; asking them brings
 * up an "are you sure" box, so once the save has been left alone for a moment
 * they're simply ended.
 */
import { execFile } from 'child_process'
import dgram from 'dgram'
import { readdirSync, readFileSync, readlinkSync, statSync } from 'fs'
import { basename } from 'path'
import { promisify } from 'util'

const run = promisify(execFile)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const RETROARCH_PORT = 55355
/** The save must not have changed for this long before an emulator is ended */
const SAVE_QUIET_MS = 3000

/** The process IDs of a running program, by its file name */
export async function findRunning(program: string): Promise<number[]> {
  const name = basename(program)
  if (process.platform === 'win32') {
    const { stdout } = await run('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/FO', 'CSV', '/NH'], { windowsHide: true })
    return [...stdout.matchAll(/^"([^"]*)","(\d+)"/gm)].filter((m) => m[1].toLowerCase() === name.toLowerCase()).map((m) => Number(m[2]))
  }
  if (process.platform === 'darwin') {
    const { stdout } = await run('ps', ['-axo', 'pid=,comm='], { maxBuffer: 16 * 1024 * 1024 })
    return [...stdout.matchAll(/^\s*(\d+)\s+(.+)$/gm)].filter((m) => basename(m[2].trim()) === name).map((m) => Number(m[1]))
  }
  return readdirSync('/proc').filter((d) => /^\d+$/.test(d)).filter((pid) => {
    try {
      if (basename(readlinkSync(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, '') === name) return true
      // Started by a script: the script is what was launched
      return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').slice(0, 2).includes(program)
    } catch { return false }
  }).map(Number)
}

async function waitClosed(program: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms
  do {
    if (!(await findRunning(program)).length) return true
    await sleep(250)
  } while (Date.now() < until)
  return false
}

/** Asks RetroArch to quit; twice, as by default it wants its quit key pressed again to confirm */
async function askRetroArch(port: number): Promise<void> {
  const socket = dgram.createSocket('udp4')
  socket.on('error', () => { /* nothing listening */ })
  const send = () => new Promise<void>((r) => socket.send('QUIT', port, '127.0.0.1', () => r()))
  await send()
  await sleep(700)
  await send()
  await sleep(300)
  socket.close()
}

/** Closes the emulator if it's running; resolves to whether it was. Rejects, with a message to show, if it can't. */
export async function closeEmulator(program: string, save: string, retroarch: boolean, port = RETROARCH_PORT): Promise<boolean> {
  const pids = await findRunning(program)
  if (!pids.length) return false
  const name = basename(program).replace(/\.exe$/i, '')
  if (retroarch) {
    await askRetroArch(port)
    if (await waitClosed(program, 6000)) return true
    if (process.platform === 'win32') {
      for (const pid of await findRunning(program)) await run('taskkill', ['/PID', String(pid)], { windowsHide: true }).catch(() => { /* gone, or it refused */ })
      if (await waitClosed(program, 6000)) return true
    }
    throw new Error('RetroArch didn\'t close. Close it yourself, then press the button again. (Nothing was changed.)')
  }
  const until = Date.now() + 15_000
  while (Date.now() - statSync(save).mtimeMs < SAVE_QUIET_MS) {
    if (Date.now() > until) throw new Error('The game is still saving. Try again in a moment.')
    await sleep(500)
  }
  for (const pid of pids) try { process.kill(pid) } catch { /* it has just closed */ }
  if (!(await waitClosed(program, 6000))) throw new Error(`${name} didn't close. Close it yourself, then press the button again. (Nothing was changed.)`)
  return true
}
