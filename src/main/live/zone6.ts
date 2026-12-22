/**
 * Where a Gen 6 battle is, from the map the player is on.
 *
 * A wild Pokémon's met location isn't set until it's caught, so the route of
 * a wild battle comes from the current map instead: the player's map (zone)
 * ID. Two places are known to hold it: where Gen6CTRPFrameworkOverhauled's
 * teleporter reads it (confirmed in ORAS as Mauville City = 278, Slateport =
 * 265, Petalburg = 259, Granite Cave = 78; the X/Y address is its X/Y twin)
 * and where PKMN-NTR's breeding bot does. They're read while the player
 * walks around: in a battle the overworld's memory may be reused (Alpha
 * Sapphire 1.0 read 7260 at the first place during one), so a battle takes
 * the map last read outside it. A value that can't be a map is ignored.
 *
 * A zone's location (the met-location ID shown as the place name) is in the
 * game's zone data: 56 bytes per zone, the location in the low 9 bits of the
 * u16 at +0x1C (as pk3DS reads it). The game holds that table in memory, so
 * it's searched for once by places whose zone and location are known (the
 * teleporter's destinations) and its address kept between sessions.
 */

export type Series = 'xy' | 'oras'

export const MAP_ID_ADDRESSES: Record<Series, number[]> = { oras: [0x8c6e884, 0x8187bd4], xy: [0x8c67190, 0x81828ec] }
/** Maps go up to about 0x220 in ORAS (0x170 in X/Y) */
export const isMapId = (v: number) => v > 0 && v < 0x300

export const ZONE_SIZE = 56
const LOCATION_AT = 0x1c

/** [zone, location] of places known in each game; the first few are confirmed on hardware and must all match */
const ANCHORS: Record<Series, { sure: [number, number][]; others: [number, number][] }> = {
  oras: {
    sure: [[0x116, 188], [0x109, 186], [0x103, 184], [0x4e, 280]],
    others: [
      [0xdf, 170], [0xe4, 172], [0xe8, 174], [0xf0, 178], [0xf6, 180], [0xfd, 182], [0x11c, 190], [0x12d, 192],
      [0x135, 194], [0x14a, 196], [0x155, 198], [0x161, 200], [0x47, 272], [0x4b, 274], [0x4d, 278], [0x52, 282],
      [0x7b, 298], [0x8b, 302], [0x92, 304], [0x9e, 306], [0x9f, 308], [0xa3, 310], [0xa7, 312], [0xb0, 316],
      [0x70, 296], [0x16c, 202], [0x206, 318],
    ],
  },
  xy: {
    sure: [],
    others: [
      [0x2f, 44], [0xd6, 86], [0x0d, 30], [0xbe, 64], [0x28, 90], [0x9f, 40], [0x21, 76], [0x18, 52], [0xea, 108],
      [0xca, 70], [0x167, 22], [0x36, 18], [0x11e, 14], [0xae, 58], [0xe1, 94], [0x02, 6], [0x15a, 140], [0x15f, 146],
      [0x155, 138], [0x163, 148],
    ],
  },
}

/** How many zones each game has, at least (the highest known zone, plus one) */
export const ZONE_COUNT: Record<Series, number> = { oras: 0x207 + 32, xy: 0x168 + 32 }
/** Bytes the table takes up to its highest known zone */
export const tableSpan = (series: Series) => ZONE_COUNT[series] * ZONE_SIZE

export const zoneLocation = (buf: Uint8Array, at: number, zone: number) =>
  buf[at + zone * ZONE_SIZE + LOCATION_AT] | ((buf[at + zone * ZONE_SIZE + LOCATION_AT + 1] & 1) << 8)

/** How many of the known places a table at `at` in `buf` gets right, or -1 if it misses a sure one */
export function anchorScore(buf: Uint8Array, at: number, series: Series): number {
  const { sure, others } = ANCHORS[series]
  for (const [z, loc] of sure) if (zoneLocation(buf, at, z) !== loc) return -1
  return others.filter(([z, loc]) => zoneLocation(buf, at, z) === loc).length
}

/** Whether a table at `at` is the zone data: every sure place right, and most of the others */
export function isZoneTable(buf: Uint8Array, at: number, series: Series): boolean {
  if (at < 0 || at + tableSpan(series) > buf.length) return false
  const score = anchorScore(buf, at, series)
  return score >= 0 && score >= Math.ceil(ANCHORS[series].others.length * 0.75)
}

/**
 * Looks for the zone data in `buf` (memory from `base`), at 4-byte steps
 * from `from` (an offset into buf). The address it's at, or null.
 */
export function findZoneTable(buf: Uint8Array, base: number, series: Series, from = 0): number | null {
  const last = buf.length - tableSpan(series)
  const [z0, l0] = ANCHORS[series].sure[0] ?? ANCHORS[series].others[0]
  const [z1, l1] = ANCHORS[series].sure[1] ?? ANCHORS[series].others[1]
  for (let at = from + ((4 - ((base + from) & 3)) & 3); at <= last; at += 4) {
    // Two places checked first, then the rest
    if (zoneLocation(buf, at, z0) !== l0) {
      if (series === 'oras' || zoneLocation(buf, at, z1) !== l1) continue
    }
    if (isZoneTable(buf, at, series)) return base + at
  }
  return null
}

/** Each zone's location, from the table's bytes */
export function zoneLocations(table: Uint8Array, series: Series): number[] {
  return Array.from({ length: ZONE_COUNT[series] }, (_, z) => zoneLocation(table, 0, z))
}

/** Where to search for the table: the game's heap, near where its other data is */
export const ZONE_SEARCH_START = 0x8000000
export const ZONE_SEARCH_END = 0x9000000

/** What's kept between sessions */
export interface Gen6Learned {
  /** Where each game's zone data was found */
  zoneTables?: Partial<Record<Series, number>>
  /** How far the search for the zone data got, to carry on from after a restart */
  zoneSearchedTo?: Partial<Record<Series, number>>
  /** Map ID → location, learned from catches, for each game */
  mapLocations?: Partial<Record<Series, Record<string, number>>>
  /** Places battles were found by searching, newest first (battle6.ts) */
  battleSpots?: Partial<Record<Series, { party: number; opp: number; pp: number }[]>>
}

export interface Gen6LearnedStore {
  load(): Gen6Learned | null
  save(value: Gen6Learned): void
}
