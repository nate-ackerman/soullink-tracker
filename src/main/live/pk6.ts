import type { DecodedMon } from './pk4'

/**
 * Gen 6 (X / Y / Omega Ruby / Alpha Sapphire) Pokémon data.
 *
 * Each Pokémon is a 232-byte structure, plus battle stats when it is in a party:
 *
 *   0x00 u32  encryption constant (EC)
 *   0x04 u16  sanity (0 for a valid Pokémon)
 *   0x06 u16  checksum: sum of the 112 decrypted u16 words of 0x08–0xE7
 *   0x08      four 56-byte blocks (A–D), shuffled by the EC and XOR-encrypted
 *             with the Gen 4 PRNG seeded by the EC
 *   0xE8      party-only battle stats, XOR-encrypted with the same PRNG
 *             restarted from the EC
 *
 * In RAM the game keeps the party six slots of 484 bytes apart; where the
 * battle stats sit in a slot depends on which copy is read, so they are
 * decoded from a separate buffer.
 *
 * References: PKHeX (PK6.cs, PokeCrypto.cs), Project Pokémon "Pokémon data
 * structure (Generation VI)".
 */

export const PK6_SIZE = 232
/** The battle stats this tracker uses: status, level, HP, max HP and the five stats */
export const PK6_STATS_SIZE = 22
export const MAX_SPECIES_6 = 721
export const MAX_MOVE_6 = 621

const BLOCK = 56

// Stored order of blocks A–D for each shuffle value ((EC >> 13) & 31) % 24
const BLOCK_ORDERS = [
  'ABCD', 'ABDC', 'ACBD', 'ACDB', 'ADBC', 'ADCB',
  'BACD', 'BADC', 'BCAD', 'BCDA', 'BDAC', 'BDCA',
  'CABD', 'CADB', 'CBAD', 'CBDA', 'CDAB', 'CDBA',
  'DABC', 'DACB', 'DBAC', 'DBCA', 'DCAB', 'DCBA',
]

const nextSeed = (seed: number) => (Math.imul(0x41c64e6d, seed) + 0x6073) >>> 0

function cryptWords(buf: Uint8Array, start: number, length: number, seed: number): void {
  let s = seed >>> 0
  for (let i = start; i < start + length; i += 2) {
    s = nextSeed(s)
    const key = s >>> 16
    buf[i] ^= key & 0xff
    buf[i + 1] ^= key >>> 8
  }
}

/**
 * Gen 6 keeps a Pokémon's status as a number in RAM (1 paralyzed, 2 asleep,
 * 3 frozen, 4 burned, 5 poisoned, 6 badly poisoned; as Citra trackers read
 * it); this turns it into the Gen 4/5 flags the rest of the tracker uses.
 * Larger values are taken to be flags already.
 */
export function gen6Status(value: number): number {
  return [0, 0x40, 0x01, 0x20, 0x10, 0x08, 0x80][value] ?? (value >= 8 ? value : 0)
}

/**
 * The status, level and HP in a Pokémon's battle stats block (encrypted with
 * its encryption constant). Null when it doesn't read as one.
 */
export function decodePk6Stats(stats: Uint8Array, ec: number): { status: number; level: number; hp: number; maxHp: number } | null {
  if (stats.length < PK6_STATS_SIZE) return null
  const s = stats.slice(0, PK6_STATS_SIZE)
  cryptWords(s, 0, PK6_STATS_SIZE, ec)
  const out = { status: gen6Status(u32(s, 0)), level: s[4], hp: u16(s, 8), maxHp: u16(s, 10) }
  return out.level && out.level <= 100 && out.maxHp && out.hp <= out.maxHp ? out : null
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/**
 * Decrypts the Pokémon at `offset` into canonical order (the full 232 bytes,
 * header included). Null when it isn't a valid Pokémon or the slot is empty.
 */
export function decryptPk6(raw: Uint8Array, offset = 0): Uint8Array | null {
  if (offset + PK6_SIZE > raw.length) return null
  const ec = u32(raw, offset)
  if (u16(raw, offset + 4) !== 0) return null
  const checksum = u16(raw, offset + 6)
  const data = raw.slice(offset + 8, offset + PK6_SIZE)
  cryptWords(data, 0, BLOCK * 4, ec)
  let sum = 0
  for (let i = 0; i < BLOCK * 4; i += 2) sum = (sum + u16(data, i)) & 0xffff
  if (sum !== checksum) return null
  // An all-zero slot passes the checksum; it is empty
  if (ec === 0 && checksum === 0) return null

  const order = BLOCK_ORDERS[((ec >>> 13) & 31) % 24]
  const out = new Uint8Array(PK6_SIZE)
  out.set(raw.subarray(offset, offset + 8), 0)
  for (let k = 0; k < 4; k++) {
    const stored = order.indexOf('ABCD'[k])
    out.set(data.subarray(stored * BLOCK, stored * BLOCK + BLOCK), 8 + k * BLOCK)
  }
  return out
}

/** Gen 6 nicknames are UTF-16, with the gender signs at private code points */
function decodeString(b: Uint8Array, o: number, maxChars: number): string {
  let s = ''
  for (let i = 0; i < maxChars; i++) {
    const c = u16(b, o + i * 2)
    if (c === 0) break
    s += c === 0xe08e ? '♂' : c === 0xe08f ? '♀' : c < 0x20 ? '?' : String.fromCharCode(c)
  }
  return s
}

/**
 * Decodes one Pokémon from `raw` at `offset`; with `stats` (the 22 encrypted
 * bytes that hold its battle stats) also its level, HP and stats. Null if invalid.
 */
export function decodePk6(raw: Uint8Array, offset = 0, stats?: Uint8Array): DecodedMon | null {
  const d = decryptPk6(raw, offset)
  if (!d) return null
  const species = u16(d, 0x08)
  if (species === 0 || species > MAX_SPECIES_6) return null

  const moves: number[] = []
  const pp: number[] = []
  for (let i = 0; i < 4; i++) {
    const m = u16(d, 0x5a + i * 2)
    if (m > MAX_MOVE_6) return null
    if (m) { moves.push(m); pp.push(d[0x62 + i]) }
  }
  const nature = d[0x1c]
  if (nature > 24) return null

  const ivWord = u32(d, 0x74)
  const genderByte = d[0x1d]
  const pid = u32(d, 0x18)
  const otId = u16(d, 0x0c)
  const otSecretId = u16(d, 0x0e)
  // Friendship toward whoever holds it now: the original trainer's, or the current handler's
  const friendship = d[0x93] === 0 ? d[0xca] : d[0xa2]

  const mon: DecodedMon = {
    ec: u32(d, 0),
    pid,
    species,
    heldItem: u16(d, 0x0a),
    otId,
    otSecretId,
    exp: u32(d, 0x10),
    friendship,
    ability: d[0x14],
    hiddenAbility: d[0x15] === 4,
    moves,
    pp,
    isEgg: !!(ivWord & 0x40000000),
    isNicknamed: !!(ivWord & 0x80000000),
    nickname: decodeString(d, 0x40, 12),
    gender: (['male', 'female', 'genderless', 'genderless'] as const)[(genderByte >>> 1) & 3],
    form: genderByte >>> 3,
    metLocation: u16(d, 0xda),
    metLevel: d[0xdd] & 0x7f,
    ball: d[0xdc],
    ivs: {
      hp: ivWord & 31, attack: (ivWord >>> 5) & 31, defense: (ivWord >>> 10) & 31,
      speed: (ivWord >>> 15) & 31, spAttack: (ivWord >>> 20) & 31, spDefense: (ivWord >>> 25) & 31,
    },
    evs: {
      hp: d[0x1e], attack: d[0x1f], defense: d[0x20],
      speed: d[0x21], spAttack: d[0x22], spDefense: d[0x23],
    },
    nature,
    // Gen 6 widened the shiny odds' window from 8 to 16
    shiny: ((otId ^ otSecretId ^ (pid >>> 16) ^ (pid & 0xffff)) >>> 0) < 16,
    version: d[0xdf],
  }

  if (stats) {
    if (stats.length < PK6_STATS_SIZE) return null
    const s = stats.slice(0, PK6_STATS_SIZE)
    cryptWords(s, 0, PK6_STATS_SIZE, u32(d, 0))
    mon.status = gen6Status(u32(s, 0))
    mon.level = s[4]
    mon.hp = u16(s, 8)
    mon.maxHp = u16(s, 10)
    mon.stats = { attack: u16(s, 12), defense: u16(s, 14), speed: u16(s, 16), spAttack: u16(s, 18), spDefense: u16(s, 20) }
    if (!mon.level || mon.level > 100 || !mon.maxHp || mon.hp > mon.maxHp) return null
  }
  return mon
}

/**
 * Encrypts a canonical 232-byte Pokémon (and its battle stats, 0xE8 onward
 * when present) in place — the inverse of decodePk6 (used by tests).
 */
export function encryptPk6(buf: Uint8Array): void {
  const ec = u32(buf, 0)
  let sum = 0
  for (let i = 8; i < PK6_SIZE; i += 2) sum = (sum + u16(buf, i)) & 0xffff
  buf[6] = sum & 0xff
  buf[7] = sum >>> 8
  const order = BLOCK_ORDERS[((ec >>> 13) & 31) % 24]
  const shuffled = new Uint8Array(BLOCK * 4)
  for (let p = 0; p < 4; p++) {
    const k = 'ABCD'.indexOf(order[p])
    shuffled.set(buf.subarray(8 + k * BLOCK, 8 + k * BLOCK + BLOCK), p * BLOCK)
  }
  cryptWords(shuffled, 0, BLOCK * 4, ec)
  buf.set(shuffled, 8)
  if (buf.length > PK6_SIZE) cryptWords(buf, PK6_SIZE, (buf.length - PK6_SIZE) & ~1, ec)
}
