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

export class RetroArchClient {
  private socket: dgram.Socket | null = null
  private pending: Pending[] = []
  /** Bytes per read; shrinks automatically if RetroArch rejects or drops big reads */
  chunkSize = 16384

  constructor(readonly host = '127.0.0.1', readonly port = 55355) {}

  private ensureSocket(): dgram.Socket {
    if (this.socket) return this.socket
    const socket = dgram.createSocket('udp4')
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

  /** Reads `length` bytes at `address` (any size; chunked, up to 4 requests in flight). */
  async readMemory(address: number, length: number): Promise<Uint8Array> {
    const out = new Uint8Array(length)
    let next = 0
    const worker = async () => {
      while (next < length) {
        const start = next
        const n = Math.min(this.chunkSize, length - start)
        next += n
        try {
          out.set(await this.readChunk(address + start, n), start)
        } catch (err) {
          // Too big for RetroArch or for one datagram: retry this piece smaller
          if (err instanceof RetroArchError && this.chunkSize > 512 && n > 512) {
            // (parallel requests fail together: shrink relative to this request, not repeatedly)
            this.chunkSize = Math.min(this.chunkSize, Math.max(512, n >> 1))
            out.set(await this.readMemory(address + start, n), start)
          } else {
            throw err
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, Math.ceil(length / this.chunkSize)) }, worker))
    return out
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
