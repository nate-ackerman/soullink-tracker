/**
 * saveEdit.ts — puts Rare Candies in the bag of a Gen 4, 5 or 6 save file.
 *
 * Only the Medicine pocket and the checksums over it are changed. Where
 * things are depends on the game, so before anything is written the save's
 * own checksums must match at the places expected for that game: a file that
 * isn't one of these saves, is for another game, or hasn't been saved to yet
 * is refused.
 *
 *   Gen 4  two copies (0x00000 and 0x40000), each saved in turn; the general
 *          block ends in a footer with its save counters and a checksum
 *   Gen 5  blocks followed by a checksum, repeated in a table that has one too
 *   Gen 6  a table at the end ("BEEF") with each block's checksum
 *
 * The pocket is a list of u16 item, u16 count, ended by the first empty slot.
 */
import { decodeGen4String, decodeGen5String } from './live/pk4'

const RARE_CANDY = 50
export const CANDY_SLOTS = 3
export const CANDY_COUNT = 900

type Family = 'dp' | 'pt' | 'hgss' | 'bw' | 'b2w2' | 'xy' | 'oras'

const FAMILY: Record<string, Family> = {
  diamond: 'dp', pearl: 'dp', platinum: 'pt', heartgold: 'hgss', soulsilver: 'hgss',
  black: 'bw', white: 'bw', black2: 'b2w2', white2: 'b2w2',
  x: 'xy', y: 'xy', 'omega-ruby': 'oras', 'alpha-sapphire': 'oras',
}
const FAMILY_NAME: Record<Family, string> = {
  dp: 'Diamond / Pearl', pt: 'Platinum', hgss: 'HeartGold / SoulSilver', bw: 'Black / White', b2w2: 'Black 2 / White 2',
  xy: 'X / Y', oras: 'Omega Ruby / Alpha Sapphire',
}

/** Whether this run's game has saves that can be edited */
export const canEditSave = (gameId: string) => gameId in FAMILY

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0
const put16 = (b: Uint8Array, o: number, v: number) => { b[o] = v & 0xff; b[o + 1] = v >>> 8 }

/** CRC-16/CCITT, as all three generations use for their save blocks */
function crc16(b: Uint8Array, start: number, end: number): number {
  let top = 0xff
  let bot = 0xff
  for (let i = start; i < end; i++) {
    let x = b[i] ^ top
    x ^= x >> 4
    top = (bot ^ (x >> 3) ^ (x << 4)) & 0xff
    bot = (x ^ (x << 5)) & 0xff
  }
  return (top << 8) | bot
}

/** Where a save keeps what's needed here, once its checksums have been checked */
interface Layout {
  family: Family
  medicine: number
  slots: number
  trainer: string
  /** Writes the checksums over the Medicine pocket anew */
  seal: (b: Uint8Array) => void
}

const GEN4 = {
  dp: { size: 0xc100, footer: 0x14, medicine: 0xb40, name: 0x64 },
  pt: { size: 0xcf2c, footer: 0x14, medicine: 0xb4c, name: 0x68 },
  hgss: { size: 0xf628, footer: 0x10, medicine: 0xb64, name: 0x64 },
} as const

function gen4(b: Uint8Array, family: 'dp' | 'pt' | 'hgss'): Layout | null {
  const { size, footer, medicine, name } = GEN4[family]
  if (b.length < 0x80000) return null
  const seal = (at: number) => (d: Uint8Array) => put16(d, at + size - 2, crc16(d, at, at + size - footer))
  const copies = [0, 0x40000].filter((at) =>
    u32(b, at + size - 0xc) === size && u16(b, at + size - 2) === crc16(b, at, at + size - footer))
  if (!copies.length) return null
  // The copy the game loads: the one saved last, by its two save counters (all ones: never saved)
  const counters = (at: number) => [0, 4].slice(footer === 0x14 ? 0 : 1).map((o) => {
    const v = u32(b, at + size - 0x14 + o)
    return v === 0xffffffff ? -1 : v
  })
  const newer = (x: number[], y: number[]) => { const i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && x[i] > y[i] }
  const at = copies.length === 2 && newer(counters(copies[1]), counters(copies[0])) ? copies[1] : copies[0]
  return { family, medicine: at + medicine, slots: 40, trainer: decodeGen4String(b, at + name, 8), seal: seal(at) }
}

const GEN5 = {
  bw: { items: 0x9c0, table: 0x23f00, tableSize: 0x8c },
  b2w2: { items: 0x9ec, table: 0x25f00, tableSize: 0x94 },
} as const

function gen5(b: Uint8Array, family: 'bw' | 'b2w2'): Layout | null {
  if (b.length < 0x80000) return null
  const { items, table, tableSize } = GEN5[family]
  const at = 0x18400
  // The checksum after the block, the same in the table (25th block), and the table's own
  const own = at + items + 2
  const listed = table + 25 * 2
  const tableOwn = table + tableSize + 0xe
  const crc = crc16(b, at, at + items)
  if (u16(b, own) !== crc || u16(b, listed) !== crc || u16(b, tableOwn) !== crc16(b, table, table + tableSize)) return null
  return {
    family, medicine: at + 0x7d8, slots: 48, trainer: decodeGen5String(b, 0x19404, 8),
    seal: (d) => {
      const c = crc16(d, at, at + items)
      put16(d, own, c)
      put16(d, listed, c)
      put16(d, tableOwn, crc16(d, table, table + tableSize))
    },
  }
}

const GEN6 = {
  xy: { size: 0x65600, items: 0xb88, medicine: 0x968 },
  oras: { size: 0x76000, items: 0xb90, medicine: 0x970 },
} as const

function gen6(b: Uint8Array, family: 'xy' | 'oras'): Layout | null {
  const { size, items, medicine } = GEN6[family]
  if (b.length !== size) return null
  const beef = size - 0x1f0
  if (u32(b, beef) !== 0x42454546) return null
  // The bag is the second block, at 0x400 (each starts on a 0x200 boundary)
  const entry = beef + 4 + 8
  const at = 0x400
  if (u16(b, entry + 6) !== crc16(b, at, at + items)) return null
  return {
    family, medicine: at + medicine, slots: 64, trainer: decodeGen5String(b, 0x14048, 12),
    seal: (d) => put16(d, entry + 6, crc16(d, at, at + items)),
  }
}

function layoutOf(b: Uint8Array): Layout | null {
  return gen6(b, 'oras') ?? gen6(b, 'xy') ?? gen5(b, 'b2w2') ?? gen5(b, 'bw') ?? gen4(b, 'pt') ?? gen4(b, 'dp') ?? gen4(b, 'hgss')
}

export type SaveCheck =
  | { ok: true; trainer: string; /** Rare Candy in each slot that has any */ candies: number[]; full: boolean }
  | { ok: false; reason: string }

function find(b: Uint8Array, gameId: string): Layout | string {
  // RetroArch's "SaveRAM Compression"
  if (String.fromCharCode(...b.subarray(0, 6)) === '#RZIPv') return 'This save is compressed. Turn off Settings → Saving → SaveRAM Compression in RetroArch, then save in the game again.'
  const layout = layoutOf(b)
  if (!layout) return 'There\'s no finished save in this file yet. Save in the game first.'
  const want = FAMILY[gameId]
  if (layout.family !== want) return `This save is from ${FAMILY_NAME[layout.family]}, but the run is ${want ? FAMILY_NAME[want] : 'for another game'}.`
  return layout
}

function candySlots(b: Uint8Array, l: Layout): number[] {
  const out: number[] = []
  for (let i = 0; i < l.slots; i++) if (u16(b, l.medicine + i * 4) === RARE_CANDY) out.push(l.medicine + i * 4)
  return out
}

/** What's in a save, or why it can't be edited */
export function checkSave(b: Uint8Array, gameId: string): SaveCheck {
  const l = find(b, gameId)
  if (typeof l === 'string') return { ok: false, reason: l }
  const candies = candySlots(b, l).map((o) => u16(b, o + 2))
  return { ok: true, trainer: l.trainer, candies, full: candies.filter((n) => n >= CANDY_COUNT).length >= CANDY_SLOTS }
}

/**
 * A copy of the save with CANDY_SLOTS slots of CANDY_COUNT Rare Candies in the
 * Medicine pocket. Slots that have some are filled up; the rest go after
 * whatever else is in the pocket. Throws, with a message to show, if it can't.
 */
export function addRareCandies(b: Uint8Array, gameId: string): Uint8Array {
  const l = find(b, gameId)
  if (typeof l === 'string') throw new Error(l)
  const out = Uint8Array.from(b)
  const slots = candySlots(b, l).slice(0, CANDY_SLOTS)
  for (let i = 0; i < l.slots && slots.length < CANDY_SLOTS; i++) {
    const o = l.medicine + i * 4
    if (u16(b, o) === 0) slots.push(o)
  }
  if (slots.length < CANDY_SLOTS) throw new Error('The Medicine pocket is full.')
  for (const o of slots) {
    put16(out, o, RARE_CANDY)
    put16(out, o + 2, Math.max(CANDY_COUNT, u16(b, o) === RARE_CANDY ? u16(b, o + 2) : 0))
  }
  l.seal(out)
  return out
}
