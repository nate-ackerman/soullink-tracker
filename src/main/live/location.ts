/**
 * Working out which route a battle is on, from the game's own data.
 *
 * When a battle starts, the game fills in a block of battle settings that
 * points to each side's party and records where the battle takes place; the
 * catch code later copies that into the caught Pokémon's "met location". We
 * find the block through its pointer to the opponent's party (which the
 * battle reader already knows), keep the bytes around it, and once that wild
 * Pokémon turns up in the player's party, its met location tells us which
 * field held the answer. That field (an offset from the pointer) is learned
 * once and reused for every later battle.
 *
 * The field may hold the location name directly, or the map number, which
 * the game turns into a location name through its map header table. That
 * table is static data in RAM, found by its shape (see findMapTable).
 */

export const WINDOW_BEFORE = 0x200
export const WINDOW_AFTER = 0x400
const MAX_WINDOWS = 8
/** Location names run 0–125 in Diamond, Pearl and Platinum, and to 234 in HeartGold and SoulSilver; 0 is "Mystery Zone" */
const MAX_LOCATION = 125
export const MAX_LOCATION_JOHTO = 234

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Bytes around one pointer to the opponent's party */
export interface PointerWindow {
  /** Address of the pointer itself */
  address: number
  /** WINDOW_BEFORE bytes before it to WINDOW_AFTER after it */
  bytes: Uint8Array
  /**
   * Fingerprint of the structure: offsets (from the pointer) of every pointer
   * to any party. Several structures point to the opponent's party; a field
   * learned in one is only read from structures shaped the same way.
   */
  shape: string
}

/** Every place in RAM holding a pointer to one of `targets`; `parties` are all party addresses, for the fingerprint. */
export function pointerWindows(ram: Uint8Array, base: number, targets: number[], parties: number[]): PointerWindow[] {
  const want = new Set(targets)
  const anyParty = new Set(parties)
  const out: PointerWindow[] = []
  for (let o = 0; o + 4 <= ram.length && out.length < MAX_WINDOWS; o += 4) {
    if (!want.has(u32(ram, o))) continue
    const bytes = new Uint8Array(WINDOW_BEFORE + WINDOW_AFTER)
    const from = o - WINDOW_BEFORE
    bytes.set(ram.subarray(Math.max(0, from), Math.min(ram.length, o + WINDOW_AFTER)), Math.max(0, -from))
    const offsets: number[] = []
    for (let i = 0; i + 4 <= bytes.length; i += 4) if (anyParty.has(u32(bytes, i))) offsets.push(i - WINDOW_BEFORE)
    out.push({ address: base + o, bytes, shape: offsets.join(',') })
  }
  return out
}

// ── Map header table ─────────────────────────────────────────────────────────

export interface MapTable {
  address: number
  /** Number of map headers */
  length: number
  stride: number
  /** Byte offset of the location-name field within a header */
  labelOffset: number
  labels: number[]
}

const STRIDE = 24

/**
 * Finds the map header table: several hundred 24-byte records made of small
 * 16-bit values, one byte column of which is the location name — values
 * 0–125 with many distinct values (each location has at least one map).
 */
export function findMapTable(ram: Uint8Array, base: number): MapTable | null {
  // Prefix count of "big" u16 words (≥ 0x1000 and not 0xFFFF), per word
  const words = ram.length >> 1
  const bigBefore = new Uint32Array(words + 1)
  for (let w = 0; w < words; w++) {
    const v = u16(ram, w * 2)
    bigBefore[w + 1] = bigBefore[w] + (v >= 0x1000 && v !== 0xffff ? 1 : 0)
  }
  const good = (o: number) => o + STRIDE <= ram.length && bigBefore[(o + STRIDE) >> 1] - bigBefore[o >> 1] === 0

  let best: MapTable | null = null
  for (let r = 0; r < STRIDE; r += 4) {
    let o = r
    while (o + STRIDE <= ram.length) {
      if (!good(o)) { o += STRIDE; continue }
      let end = o
      while (good(end)) end += STRIDE
      const count = (end - o) / STRIDE
      if (count >= 300) {
        const table = labelColumn(ram, o, count)
        if (table && (!best || count > best.length)) best = { address: base + o, length: count, stride: STRIDE, ...table }
      }
      o = end + STRIDE
    }
  }
  return best
}

function labelColumn(ram: Uint8Array, start: number, count: number): { labelOffset: number; labels: number[] } | null {
  let best: { labelOffset: number; labels: number[]; distinct: number } | null = null
  for (let k = 0; k < STRIDE; k++) {
    const labels: number[] = []
    let ok = true
    for (let i = 0; i < count && ok; i++) {
      const v = ram[start + i * STRIDE + k]
      if (v > MAX_LOCATION) ok = false
      labels.push(v)
    }
    if (!ok) continue
    const distinct = new Set(labels).size
    if (distinct >= 50 && (!best || distinct > best.distinct)) best = { labelOffset: k, labels, distinct }
  }
  // A zeroed region looks "small" too, but never has many distinct values
  return best && { labelOffset: best.labelOffset, labels: best.labels }
}

// ── Learning and using the location field ──────────────────────────────────────

/**
 * Learned from a real Platinum game: the battle settings hold the location
 * itself, 336 bytes after their pointer to the opponent's party, which
 * follows the pointer to the player's. The same code runs on every Platinum
 * ROM, so this is the starting point; catches still check it and replace it
 * if it's ever wrong.
 */
export const DEFAULT_LOCATION_FIELDS: LocationField[] = ['-4,0|label:2:336']

/**
 * HeartGold / SoulSilver: the same settings without Platinum's journal, as the
 * pokeheartgold decompilation has them (party[1] at 0x8, mapSection at 0x154)
 */
export const JOHTO_LOCATION_FIELDS: LocationField[] = ['-4,0|label:2:332']

/**
 * "<shape>|label:<size>:<d>" (holds the location) or "<shape>|map:<size>:<d>"
 * (holds the map number); d is relative to the pointer, shape as in PointerWindow
 */
export type LocationField = string

function read(w: PointerWindow, d: number, size: number): number | null {
  const o = WINDOW_BEFORE + d
  if (o < 0 || o + size > w.bytes.length) return null
  return size === 2 ? u16(w.bytes, o) : u32(w.bytes, o)
}

/**
 * Whether a structure is shaped like the one a field was learned in: it has
 * party pointers at the same offsets, and none just before them (so in a
 * double battle, the pointer to the second opponent's party, which has the
 * first one's just before it, isn't mistaken for the first).
 */
function sameShape(learned: string, actual: string): boolean {
  if (learned === actual) return true
  if (!learned) return false
  const want = learned.split(',').map(Number)
  const have = new Set(actual ? actual.split(',').map(Number) : [])
  return want.every((o) => have.has(o)) && !have.has(Math.min(...want) - 4)
}

function locationFrom(field: LocationField, w: PointerWindow, table: MapTable | null, max: number): number | null {
  const [shape, spec] = field.split('|')
  if (!sameShape(shape, w.shape)) return null
  const [kind, size, d] = spec.split(':')
  const v = read(w, Number(d), Number(size))
  if (v === null) return null
  if (kind === 'label') return v >= 1 && v <= max ? v : null
  if (!table || v >= table.length) return null
  const loc = table.labels[v]
  return loc >= 1 ? loc : null
}

/** Every field, in any of the windows, that gives `location`. */
export function fieldsMatching(windows: PointerWindow[], location: number, table: MapTable | null, max = MAX_LOCATION): LocationField[] {
  const out = new Set<LocationField>()
  for (const w of windows) {
    for (let d = -WINDOW_BEFORE; d < WINDOW_AFTER; d += 2) {
      // 16-bit reads only: location and map numbers are small, so a 32-bit
      // field holding one reads the same through its low half
      for (const kind of table ? ['label', 'map'] : ['label']) {
        const field = `${w.shape}|${kind}:2:${d}`
        if (locationFrom(field, w, table, max) === location) out.add(field)
      }
    }
  }
  return [...out]
}

/** Whether `field` gives `location` in any of the windows (structures shaped like the one it was learned in). */
export function fieldGives(field: LocationField, windows: PointerWindow[], location: number, table: MapTable | null, max = MAX_LOCATION): boolean {
  return windows.some((w) => locationFrom(field, w, table, max) === location)
}

/** The location the learned fields agree on, or null if they don't (yet). */
export function locationOf(fields: LocationField[], windows: PointerWindow[], table: MapTable | null, max = MAX_LOCATION): number | null {
  const found = new Set<number>()
  for (const f of fields) {
    for (const w of windows) {
      const loc = locationFrom(f, w, table, max)
      if (loc !== null) found.add(loc)
    }
  }
  return found.size === 1 ? [...found][0] : null
}
