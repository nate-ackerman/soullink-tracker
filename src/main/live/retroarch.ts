import dgram from 'node:dgram'

/**
 * Client for RetroArch's Network Commands (Settings → Network → Network
 * Commands, UDP port 55355 by default).
 *
 *   VERSION                     → "1.22.2"
 *   READ_CORE_MEMORY <hex> <n>  → "READ_CORE_MEMORY <hex> AA BB CC …"
 *                                 or "READ_CORE_MEMORY <hex> -1 <error>"
 *
 * The address is in the system's memory map (DS main RAM is 0x02000000–
 * 0x023FFFFF); the length is decimal. Replies come back over UDP, so large
 * reads are split into chunks that fit in one datagram.
 */

interface Pending {
  match: (reply: string) => boolean
  resolve: (reply: string) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class RetroArchError extends Error {}

/**
 * Read sizes to try, largest first. RetroArch serves up to 16384 bytes at a
 * time; a reply is 3 characters per byte in one datagram, and macOS by default
 * won't send a datagram over 9216 bytes, so there 3000 is the largest that fits.
 */
const CHUNK_SIZES = [16384, 3000, 1024, 512]
/** Bytes asked for at once, across parallel reads: RetroArch answers every waiting read once a frame */
const BYTES_IN_FLIGHT = 64 * 1024
const MAX_IN_FLIGHT = 24
/** Asking for this much socket buffer keeps a burst of replies from being dropped */
const RECV_BUFFER = 4 * 1024 * 1024

export class RetroArchClient {
  private socket: dgram.Socket | null = null
  private pending: Pending[] = []
  /** Bytes per read; shrinks automatically if RetroArch rejects or drops big reads */
  chunkSize = CHUNK_SIZES[0]
  /** A read of chunkSize has worked: a missing reply now is a dropped one, not one too big to send */
  private chunkWorks = false
  /** Parallel reads, lowered if replies get dropped */
  private maxInFlight = MAX_IN_FLIGHT

  constructor(readonly host = '127.0.0.1', readonly port = 55355) {}

  private ensureSocket(): dgram.Socket {
    if (this.socket) return this.socket
    const socket = dgram.createSocket('udp4')
    // Bound by the first send; the system may cap or refuse the size, which only means more retries
    socket.on('listening', () => { try { socket.setRecvBufferSize(RECV_BUFFER) } catch { /* keep the default */ } })
    socket.on('message', (msg) => this.onReply(msg.toString('latin1').trim()))
    socket.on('error', (err) => {
      for (const p of this.pending.splice(0)) { clearTimeout(p.timer); p.reject(err) }
      this.close()
    })
    this.socket = socket
    return socket
  }

  private onReply(reply: string): void {
    const i = this.pending.findIndex((p) => p.match(reply))
    if (i === -1) return  // a late reply to a request that already timed out
    const [p] = this.pending.splice(i, 1)
    clearTimeout(p.timer)
    p.resolve(reply)
  }

  private send(command: string, match: (reply: string) => boolean, timeoutMs: number): Promise<string> {
    const socket = this.ensureSocket()
    return new Promise((resolve, reject) => {
      const entry: Pending = {
        match, resolve, reject,
        timer: setTimeout(() => {
          this.pending.splice(this.pending.indexOf(entry), 1)
          reject(new RetroArchError(`No reply from RetroArch to ${command.split(' ')[0]}`))
        }, timeoutMs),
      }
      this.pending.push(entry)
      socket.send(command, this.port, this.host, (err) => {
        if (!err) return
        clearTimeout(entry.timer)
        this.pending.splice(this.pending.indexOf(entry), 1)
        reject(err)
      })
    })
  }

  /** RetroArch's version string; throws if RetroArch isn't reachable. */
  async version(timeoutMs = 1000): Promise<string> {
    // The reply has no prefix, so take the first reply that isn't a memory read
    return this.send('VERSION', (r) => !r.startsWith('READ_CORE'), timeoutMs)
  }

  /** How many reads to have waiting at once for the current chunk size */
  get parallelReads(): number { return this.inFlight() }

  private inFlight(): number {
    return Math.max(2, Math.min(this.maxInFlight, Math.round(BYTES_IN_FLIGHT / this.chunkSize)))
  }

  /**
   * Reads `length` bytes at `address` (any size; split into chunks, several in
   * flight). Aborting `signal` stops it asking for more (it then rejects).
   */
  async readMemory(address: number, length: number, signal?: AbortSignal): Promise<Uint8Array> {
    const out = new Uint8Array(length)
    let next = 0
    const worker = async () => {
      while (next < length) {
        if (signal?.aborted) throw new RetroArchError('Read cancelled')
        const start = next
        const n = Math.min(this.chunkSize, length - start)
        next += n
        out.set(await this.readPiece(address + start, n), start)
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.inFlight(), Math.ceil(length / this.chunkSize)) }, worker))
    return out
  }

  /** One chunk, retried smaller if it was too big, or again if its reply was lost */
  private async readPiece(address: number, length: number): Promise<Uint8Array> {
    for (let attempt = 0; ; attempt++) {
      const size = this.chunkSize
      try {
        const bytes = await this.readChunk(address, length)
        if (length >= size) this.chunkWorks = true
        return bytes
      } catch (err) {
        if (!(err instanceof RetroArchError) || !/No reply/.test(err.message)) throw err
        // The size went down while this was waiting: read it in smaller pieces
        if (length > this.chunkSize) return this.readMemory(address, length)
        // No reply: too big to send (until a read this size has worked), or dropped
        const smaller = CHUNK_SIZES.find((c) => c < length)
        if (!this.chunkWorks && smaller && (length > CHUNK_SIZES[1] || attempt >= 2)) {
          this.chunkSize = smaller
          return this.readMemory(address, length)
        }
        if (attempt >= 2) throw err
        this.maxInFlight = Math.max(2, this.maxInFlight >> 1)
      }
    }
  }

  private async readChunk(address: number, length: number): Promise<Uint8Array> {
    const hex = address.toString(16)
    const reply = await this.send(
      `READ_CORE_MEMORY ${hex} ${length}`,
      (r) => {
        const [cmd, addr] = r.split(' ', 2)
        return cmd === 'READ_CORE_MEMORY' && parseInt(addr, 16) === address
      },
      2000,
    )
    const parts = reply.split(' ')
    if (parts[2] === '-1') throw new RetroArchError(`RetroArch couldn't read memory: ${parts.slice(3).join(' ') || 'unknown error'}`)
    const bytes = parts.slice(2)
    if (bytes.length !== length) throw new RetroArchError(`Short read (${bytes.length} of ${length} bytes)`)
    return Uint8Array.from(bytes, (b) => parseInt(b, 16))
  }

  close(): void {
    for (const p of this.pending.splice(0)) { clearTimeout(p.timer); p.reject(new RetroArchError('Disconnected')) }
    this.socket?.close()
    this.socket = null
  }
}
