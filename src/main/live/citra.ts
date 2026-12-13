import dgram from 'node:dgram'
import { randomInt } from 'node:crypto'

/**
 * Client for the RPC server of Citra and its successors (Lime3DS, Azahar), a
 * UDP service on port 45987 that reads the emulated 3DS's memory.
 *
 * Each request and reply starts with a 16-byte header — u32 version, u32 id,
 * u32 type, u32 size of what follows — and a memory read (type 1) carries a
 * u32 address and a u32 length. A reply echoes the id; a request the server
 * won't serve gets an empty reply. The builds differ in what they take:
 *
 *   Citra (to 2024)            version 1, reads of at most 32 bytes; always on
 *   Lime3DS, Azahar 2121–2127  version 1, reads of at most 1 KB; can list the
 *                              running processes and pick the one to read
 *                              (Azahar: "Enable RPC server", off by default)
 *   Azahar after 2127          version 2 only, reads of at most 32 KB
 *
 * detect() works out which one is answering by trying the largest first.
 */

export const CITRA_PORT = 45987

const HEADER = 16
const TYPE_READ = 1
const TYPE_PROCESS_LIST = 3
const TYPE_SET_GET_PROCESS = 4
/** Requests in flight at once: the server answers them one by one */
const IN_FLIGHT = 8
const TIMEOUT_MS = 1000

export class CitraError extends Error {}

export interface CitraProtocol {
  version: 1 | 2
  /** Largest read the server takes */
  chunk: number
}

export interface CitraProcess {
  pid: number
  titleId: bigint
  name: string
}

interface Pending {
  type: number
  resolve: (data: Buffer) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class CitraClient {
  private socket: dgram.Socket | null = null
  private pending = new Map<number, Pending>()
  protocol: CitraProtocol | null = null

  constructor(readonly host = '127.0.0.1', readonly port = CITRA_PORT) {}

  /** Which build this is, for showing */
  get label(): string {
    if (!this.protocol) return 'not connected'
    if (this.protocol.version === 2) return 'Azahar (RPC v2)'
    return this.protocol.chunk >= 1024 ? 'Azahar / Lime3DS (RPC v1)' : 'Citra (RPC v1)'
  }

  private ensureSocket(): dgram.Socket {
    if (this.socket) return this.socket
    const socket = dgram.createSocket('udp4')
    socket.on('message', (msg) => this.onReply(msg))
    socket.on('error', (err) => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err) }
      this.pending.clear()
      this.close()
    })
    this.socket = socket
    return socket
  }

  private onReply(msg: Buffer): void {
    if (msg.length < HEADER) return
    const id = msg.readUInt32LE(4)
    const type = msg.readUInt32LE(8)
    const size = msg.readUInt32LE(12)
    const p = this.pending.get(id)
    if (!p || p.type !== type || size !== msg.length - HEADER) return   // late, or not ours
    this.pending.delete(id)
    clearTimeout(p.timer)
    p.resolve(msg.subarray(HEADER))
  }

  /** One request; resolves to the reply's data (empty if the server refused it) */
  private request(version: number, type: number, payload: Buffer, timeoutMs = TIMEOUT_MS): Promise<Buffer> {
    const socket = this.ensureSocket()
    let id = randomInt(1, 0xffffffff)
    while (this.pending.has(id)) id = randomInt(1, 0xffffffff)
    const header = Buffer.alloc(HEADER)
    header.writeUInt32LE(version, 0)
    header.writeUInt32LE(id, 4)
    header.writeUInt32LE(type, 8)
    header.writeUInt32LE(payload.length, 12)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new CitraError(`No reply from the emulator at ${this.host}:${this.port}`))
      }, timeoutMs)
      this.pending.set(id, { type, resolve, reject, timer })
      socket.send(Buffer.concat([header, payload]), this.port, this.host, (err) => {
        if (!err) return
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err)
      })
    })
  }

  private readRequest(version: number, address: number, length: number): Promise<Buffer> {
    const payload = Buffer.alloc(8)
    payload.writeUInt32LE(address >>> 0, 0)
    payload.writeUInt32LE(length, 4)
    return this.request(version, TYPE_READ, payload)
  }

  /**
   * Works out the protocol by reading at `address` (somewhere mapped): a
   * 1 KB version 1 read (Lime3DS, older Azahar), else 32 bytes (Citra), else
   * version 2 (newer Azahar). Builds that list processes then read from the
   * one `pick` chooses (the game), so they don't guess. Throws if nothing answers.
   */
  async detect(address: number, pick?: (processes: CitraProcess[]) => CitraProcess | undefined): Promise<CitraProtocol> {
    let answered = false
    const attempt = async (version: 1 | 2, length: number): Promise<boolean> => {
      for (let tries = 0; tries < 2; tries++) {
        try {
          const data = await this.readRequest(version, address, length)
          answered = true
          return data.length === length
        } catch (err) {
          if (!(err instanceof CitraError)) throw err
        }
      }
      return false
    }
    // Picks the game's process where the build lists them; true if it did
    const choose = async (version: 1 | 2): Promise<boolean> => {
      const list = await this.listProcesses(version).catch(() => null)
      const game = list && pick?.(list)
      if (!game) return false
      await this.setProcess(version, game.pid)
      return true
    }
    let protocol: CitraProtocol | null = null
    if (await attempt(1, 1024)) protocol = { version: 1, chunk: 1024 }
    // Lime3DS reads nothing until a process is picked
    else if (answered && await choose(1) && await attempt(1, 1024)) protocol = { version: 1, chunk: 1024 }
    else if (answered && await attempt(1, 32)) protocol = { version: 1, chunk: 32 }
    else if (await attempt(2, 1024)) protocol = { version: 2, chunk: 32 * 1024 }
    if (!protocol) {
      throw new CitraError(answered
        ? 'The emulator answered but would not read memory. Make sure the game is running.'
        : `No reply from the emulator at ${this.host}:${this.port}. Is Citra open with the game running? (Azahar: turn on Enable RPC server in its settings.)`)
    }
    // Builds that can pick a process log an error on every read until one is picked
    if (protocol.chunk >= 1024) await choose(protocol.version)
    this.protocol = protocol
    return protocol
  }

  /** Reads `length` bytes at `address`, in pieces the server takes, a few in flight (more for a long read) */
  async readMemory(address: number, length: number, inFlight = IN_FLIGHT): Promise<Uint8Array> {
    const protocol = this.protocol
    if (!protocol) throw new CitraError('Not connected')
    const out = new Uint8Array(length)
    let next = 0
    const worker = async () => {
      while (next < length) {
        const start = next
        const n = Math.min(protocol.chunk, length - start)
        next += n
        out.set(await this.readPiece(protocol.version, address + start, n), start)
      }
    }
    await Promise.all(Array.from({ length: Math.min(inFlight, Math.ceil(length / protocol.chunk)) }, worker))
    return out
  }

  private async readPiece(version: number, address: number, length: number): Promise<Uint8Array> {
    for (let tries = 0; ; tries++) {
      try {
        const data = await this.readRequest(version, address, length)
        if (data.length !== length) throw new CitraError(`The emulator didn't read 0x${address.toString(16)} (${data.length} of ${length} bytes)`)
        return data
      } catch (err) {
        // UDP can drop a request or its reply: ask again before giving up
        if (!(err instanceof CitraError) || !/No reply/.test(err.message) || tries >= 2) throw err
      }
    }
  }

  /** The running processes (newer builds only; null where the server doesn't list them) */
  async processes(): Promise<CitraProcess[] | null> {
    if (!this.protocol || this.protocol.chunk < 1024) return null
    return this.listProcesses(this.protocol.version)
  }

  private async listProcesses(version: number): Promise<CitraProcess[] | null> {
    const out: CitraProcess[] = []
    for (;;) {
      const payload = Buffer.alloc(8)
      payload.writeUInt32LE(out.length, 0)
      payload.writeUInt32LE(0x7fffffff, 4)
      const data = await this.request(version, TYPE_PROCESS_LIST, payload)
      if (data.length < 4) return out.length ? out : null
      const count = data.readUInt32LE(0)
      if (count === 0 || data.length < 4 + count * 0x14) return out.length || count === 0 ? out : null
      for (let i = 0; i < count; i++) {
        const o = 4 + i * 0x14
        out.push({
          pid: data.readUInt32LE(o),
          titleId: data.readBigUInt64LE(o + 4),
          name: data.subarray(o + 12, o + 20).toString('latin1').replace(/\0+$/, ''),
        })
      }
      if (out.length > 256) return out
    }
  }

  private async setProcess(version: number, pid: number): Promise<void> {
    const payload = Buffer.alloc(8)
    payload.writeUInt32LE(1, 0)
    payload.writeUInt32LE(pid, 4)
    await this.request(version, TYPE_SET_GET_PROCESS, payload)
  }

  close(): void {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new CitraError('Disconnected')) }
    this.pending.clear()
    this.socket?.close()
    this.socket = null
    this.protocol = null
  }
}
