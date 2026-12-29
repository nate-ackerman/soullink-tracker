/**
 * rom3ds.ts — reads a decrypted 3DS game file (.3ds/.cci: a card; .cxi/.app:
 * the program in it) and turns changes to the files inside it into changes to
 * the game file. Nothing in it moves; the checksums over what changed are
 * worked out again.
 *
 * Layout: an NCCH header, the ExeFS (the program, ".code") and the RomFS (the
 * game's files), whose data has checksums in three levels, each over the last.
 */
import { createHash } from 'crypto'
import { fstatSync, readSync } from 'fs'
import { blzEdit, blzUnpack } from './blz'
import type { Code, Patch, Region } from './romMoves'

const UNIT = 0x200
const NONE = 0xffffffff
const DAMAGED = 'The game file is incomplete or damaged.'
const ENCRYPTED = 'This game file is encrypted, so it can\'t be read. It needs a decrypted copy.'
const ODD = 'Part of the game file isn\'t laid out as expected.'

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 0x100000000
const w32 = (v: number) => Uint8Array.of(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24)
const text = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)).replace(/\0+$/, '')
const align = (n: number, to: number) => Math.ceil(n / to) * to
const sha256 = (b: Uint8Array) => new Uint8Array(createHash('sha256').update(b).digest())
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

/** Whether a file is a 3DS game, by its first 0x104 bytes */
export const is3ds = (start: Uint8Array) => ['NCSD', 'NCCH'].includes(text(start, 0x100, 4))

export class Rom3ds {
  /** The game's title ID, the half that tells games apart */
  readonly title: number
  private size: number
  /** Where the program (NCCH) starts in the file */
  private base = 0
  private header: Uint8Array
  private exefs: Region
  private romfs: Region
  /** The RomFS's own start (level 3), and its tables */
  private level3 = 0
  private filesAt = 0
  private dirs: Uint8Array
  private files: Uint8Array
  private ivfc: Uint8Array

  constructor(private fd: number) {
    this.size = fstatSync(fd).size
    const start = this.read(0, 0x200)
    // A card holds up to 8 programs; the game is the first
    if (text(start, 0x100, 4) === 'NCSD') this.base = u32(start, 0x120) * UNIT
    this.header = this.read(this.base, 0x400)
    if (text(this.header, 0x100, 4) !== 'NCCH') throw new Error(DAMAGED)
    this.title = u32(this.header, 0x118)
    this.exefs = { at: this.base + u32(this.header, 0x1a0) * UNIT, size: u32(this.header, 0x1a4) * UNIT }
    this.romfs = { at: this.base + u32(this.header, 0x1b0) * UNIT, size: u32(this.header, 0x1b4) * UNIT }
    // The header's own word on being decrypted is often wrong, so go by whether it can be read
    this.ivfc = this.read(this.romfs.at, 0x60)
    if (text(this.ivfc, 0, 4) !== 'IVFC') throw new Error(ENCRYPTED)
    this.level3 = this.romfs.at + align(0x60 + u32(this.ivfc, 0x08), this.block(3))
    const tables = this.read(this.level3, 0x28)
    if (u32(tables, 0) !== 0x28) throw new Error(ODD)
    this.dirs = this.read(this.level3 + u32(tables, 0x0c), u32(tables, 0x10))
    this.files = this.read(this.level3 + u32(tables, 0x1c), u32(tables, 0x20))
    this.filesAt = this.level3 + u32(tables, 0x24)
  }

  read(at: number, length: number): Uint8Array {
    if (at < 0 || length < 0 || at + length > this.size) throw new Error(DAMAGED)
    const b = new Uint8Array(length)
    let done = 0
    while (done < length) {
      const n = readSync(this.fd, b, done, length - done, at + done)
      if (!n) throw new Error(DAMAGED)
      done += n
    }
    return b
  }

  /** The size each checksum of a level (1 to 3) is over */
  private block(level: number): number {
    const bits = u32(this.ivfc, 0x1c + (level - 1) * 0x18)
    if (bits < 5 || bits > 20) throw new Error(ODD)
    return 1 << bits
  }

  /** A file by its path, such as "a/2/1/4" */
  file(path: string): Region {
    const parts = path.split('/')
    const name = parts.pop()!
    /** Steps through a folder's entries, which each say where the next is */
    const find = (table: Uint8Array, first: number, wanted: string, lengthAt: number): number => {
      for (let o = first, n = 0; o !== NONE; o = u32(table, o + 4), n++) {
        if (n > 5000 || o + lengthAt + 4 > table.length) throw new Error(ODD)
        const length = u32(table, o + lengthAt)
        if (length === wanted.length * 2 && [...wanted].every((c, i) => u16(table, o + lengthAt + 4 + i * 2) === c.charCodeAt(0))) return o
      }
      throw new Error(ODD)
    }
    let folder = 0
    for (const part of parts) folder = find(this.dirs, u32(this.dirs, folder + 8), part, 0x14)
    const o = find(this.files, u32(this.dirs, folder + 0x0c), name, 0x1c)
    return { at: this.filesAt + u64(this.files, o + 8), size: u64(this.files, o + 0x10) }
  }

  /** The files inside a GARC archive, as places in the game file; null for an empty place */
  garc(path: string): ((Region & { data: Uint8Array }) | null)[] {
    const whole = this.file(path)
    const b = this.read(whole.at, whole.size)
    if (text(b, 0, 4) !== 'CRAG') throw new Error(ODD)
    const contents = u32(b, 0x10)
    const order = u32(b, 4)
    if (text(b, order, 4) !== 'OTAF') throw new Error(ODD)
    const list = order + u32(b, order + 4)
    if (text(b, list, 4) !== 'BTAF') throw new Error(ODD)
    const out: ((Region & { data: Uint8Array }) | null)[] = []
    let o = list + 12
    for (let n = u32(b, list + 8); n > 0; n--) {
      // One bit for each language or variant a file has; these archives have one of each
      const has = u32(b, o)
      o += 4
      let first: (Region & { data: Uint8Array }) | null = null
      for (let bit = 0; bit < 32; bit++) {
        if (!((has >>> bit) & 1)) continue
        if (o + 12 > b.length) throw new Error(ODD)
        const start = contents + u32(b, o)
        const size = u32(b, o + 8)
        if (start + size > b.length) throw new Error(ODD)
        first ??= { at: whole.at + start, size, data: b.subarray(start, start + size) }
        o += 12
      }
      out.push(first)
    }
    return out
  }

  /** The program */
  code(): Code {
    const head = this.read(this.exefs.at, UNIT)
    const entries = Array.from({ length: 10 }, (_, i) => ({ i, name: text(head, i * 16, 8), at: u32(head, i * 16 + 8), size: u32(head, i * 16 + 12) })).filter((e) => e.name)
    const entry = entries.find((e) => e.name === '.code')
    if (!entry) throw new Error(ODD)
    const at = this.exefs.at + UNIT + entry.at
    const raw = this.read(at, entry.size)
    const room = Math.min(this.exefs.size - UNIT, ...entries.filter((e) => e.at > entry.at).map((e) => e.at)) - entry.at
    const packed = (this.header[0x20d] & 1) !== 0
    // Each round of changes includes the ones before
    const all: Patch[] = []
    return {
      data: packed ? blzUnpack(raw) : raw,
      edit: (more) => {
        const edits = [...all, ...more]
        let next: Uint8Array
        const put = (d: Uint8Array) => { for (const e of edits) d.set(e.bytes, e.at) }
        if (packed) next = blzEdit(raw, put)
        else { next = Uint8Array.from(raw); put(next) }
        if (next.length > room) return null
        all.push(...more)
        // The program's checksum is in the ExeFS header (they're in reverse order), and that header's in the NCCH's
        const top = Uint8Array.from(head)
        top.set(w32(next.length), entry.i * 16 + 12)
        const sumAt = UNIT - (entry.i + 1) * 0x20
        if (same(head.subarray(sumAt, sumAt + 0x20), sha256(raw))) top.set(sha256(next), sumAt)
        const patches: Patch[] = [{ at, bytes: next }, { at: this.exefs.at, bytes: top }]
        if (u32(this.header, 0x1a8) === 1 && same(this.header.subarray(0x1c0, 0x1e0), sha256(head))) patches.push({ at: this.base + 0x1c0, bytes: sha256(top) })
        return patches
      },
    }
  }

  /**
   * The checksums that go with changes to the game's files. Emulators don't
   * look at them, so a file whose checksums are already wrong is left so.
   */
  checksums(patches: Patch[]): Patch[] {
    const out: Patch[] = []
    try {
      const [b1, b2, b3] = [1, 2, 3].map((l) => this.block(l))
      const [size1, size2, size3] = [0x14, 0x2c, 0x44].map((o) => u64(this.ivfc, o))
      const [at1, at0] = [this.level3 + align(size3, b3), this.romfs.at + 0x60]
      const levels = [
        { at: this.level3, size: size3, block: b3, sums: at1 + align(size1, b1) },
        { at: at1 + align(size1, b1), size: size2, block: b2, sums: at1 },
        { at: at1, size: size1, block: b1, sums: at0 },
      ]
      let changed = patches.filter((p) => p.at >= this.level3 && p.at + p.bytes.length <= this.level3 + size3)
      if (!changed.length) return []
      const now = (at: number, length: number, changes: Patch[]) => {
        const b = this.read(at, length)
        for (const c of changes) for (let i = Math.max(0, at - c.at); i < c.bytes.length && c.at + i < at + length; i++) b[c.at + i - at] = c.bytes[i]
        return b
      }
      for (const { at, size, block, sums } of levels) {
        const next: Patch[] = []
        const blocks = new Set(changed.flatMap((c) => {
          const [from, to] = [Math.floor((c.at - at) / block), Math.floor((c.at + c.bytes.length - 1 - at) / block)]
          return Array.from({ length: to - from + 1 }, (_, i) => from + i)
        }))
        for (const n of blocks) {
          if (n * block >= size) return []
          const near = changed.filter((c) => c.at < at + (n + 1) * block && c.at + c.bytes.length > at + n * block)
          // The last block is filled up with zeros, which are also what's in the file
          if (!same(this.read(sums + n * 0x20, 0x20), sha256(this.read(at + n * block, block)))) return []
          next.push({ at: sums + n * 0x20, bytes: sha256(now(at + n * block, block, near)) })
        }
        out.push(...next)
        changed = next
      }
      // The header's checksum is over the RomFS's first part, with the last level's in it
      const length = u32(this.header, 0x1b8) * UNIT
      if (length && same(this.header.subarray(0x1e0, 0x200), sha256(this.read(this.romfs.at, length)))) {
        out.push({ at: this.base + 0x1e0, bytes: sha256(now(this.romfs.at, length, changed)) })
      }
      return out
    } catch { return [] }
  }
}
