/**
 * Gen 4 (Diamond / Pearl / Platinum / HeartGold / SoulSilver) and Gen 5
 * (Black / White / Black 2 / White 2) Pokémon data.
 *
 * Each Pokémon is a 136-byte "box" structure, plus battle stats when it is in
 * a party: 100 bytes in Gen 4 (236 total), 84 in Gen 5 (220 total). Gen 5
 * keeps the same encryption and block layout, with these differences: the
 * nature is a byte of its own (0x41) instead of the PID mod 25, nicknames are
 * UTF-16, and only the 0x80 met-location field is used.
 *
 *
 *   0x00 u32  personality value (PID)
 *   0x04 u16  flags (bit 0: party stats stored decrypted, bit 1: box data stored decrypted)
 *   0x06 u16  checksum: sum of the 64 decrypted u16 words of 0x08–0x87
 *   0x08      four 32-byte blocks (A–D), shuffled by the PID and XOR-encrypted
 *             with a PRNG seeded by the checksum
 *   0x88      party-only battle stats, XOR-encrypted with a PRNG seeded by the PID
 *
 * References: Project Pokémon / Bulbapedia "Pokémon data structure (Generation IV/V)".
 */

export const BOX_SIZE = 136
/** Gen 4 party Pokémon size; use the format's partyMonSize for other games */
export const PARTY_MON_SIZE = 236

/** What differs between the generations' Pokémon data */
export interface PkmFormat {
  gen: 4 | 5
  /** Bytes per party Pokémon */
  partyMonSize: number
  maxSpecies: number
  maxMove: number
}
export const GEN4: PkmFormat = { gen: 4, partyMonSize: 236, maxSpecies: 493, maxMove: 467 }
export const GEN5: PkmFormat = { gen: 5, partyMonSize: 220, maxSpecies: 649, maxMove: 559 }

// Stored order of blocks A–D for each shuffle value ((PID >> 13) & 31) % 24
const BLOCK_ORDERS = [
  'ABCD', 'ABDC', 'ACBD', 'ACDB', 'ADBC', 'ADCB',
  'BACD', 'BADC', 'BCAD', 'BCDA', 'BDAC', 'BDCA',
  'CABD', 'CADB', 'CBAD', 'CBDA', 'CDAB', 'CDBA',
  'DABC', 'DACB', 'DBAC', 'DBCA', 'DCAB', 'DCBA',
]

const nextSeed = (seed: number) => (Math.imul(0x41c64e6d, seed) + 0x6073) >>> 0

/** XORs `length` bytes (an even count) at `start` in place with the Gen 4 PRNG stream. */
function cryptWords(buf: Uint8Array, start: number, length: number, seed: number): void {
  let s = seed >>> 0
  for (let i = start; i < start + length; i += 2) {
    s = nextSeed(s)
    const key = s >>> 16
    buf[i] ^= key & 0xff
    buf[i + 1] ^= key >>> 8
  }
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

export interface DecodedMon {
  pid: number
  species: number          // National Dex number
  heldItem: number
  otId: number
  otSecretId: number
  exp: number
  friendship: number
  ability: number
  moves: number[]          // move IDs, 0 = empty slot (omitted)
  pp: number[]
  isEgg: boolean
  isNicknamed: boolean
  nickname: string
  gender: 'male' | 'female' | 'genderless'
  form: number
  /** Location ID in the generation's own list (Gen 4: the Platinum field, falling back to the DP one) */
  metLocation: number
  metLevel: number
  ball: number
  /** Individual values, 0–31 */
  ivs: StatSpread
  /** Effort values, 0–255 */
  evs: StatSpread
  /** Nature index 0–24 (Hardy … Quirky): the PID mod 25 in Gen 4, its own byte in Gen 5 */
  nature: number
  /** Gen 5 and 6: has its hidden ability */
  hiddenAbility?: boolean
  /** Gen 6: the encryption constant (the Pokémon's first four bytes, unencrypted) */
  ec?: number
  /** Gen 6: shiny, worked out by the decoder (the odds' window differs by generation) */
  shiny?: boolean
  /** Gen 6: the game it was caught in (24 X, 25 Y, 26 Alpha Sapphire, 27 Omega Ruby) */
  version?: number
  /** Party-only fields (undefined for box Pokémon) */
  level?: number
  hp?: number
  maxHp?: number
  status?: number
  /** The other five stats as the game computed them (party only) */
  stats?: Omit<StatSpread, 'hp'>
}

export interface StatSpread {
  hp: number
  attack: number
  defense: number
  speed: number
  spAttack: number
  spDefense: number
}

/**
 * Decrypts the 128-byte block area of the Pokémon at `offset` into canonical
 * A-B-C-D order. Returns null when the checksum doesn't match (not a Pokémon,
 * or an empty slot).
 */
function decryptBlocks(raw: Uint8Array, offset: number): Uint8Array | null {
  if (offset + BOX_SIZE > raw.length) return null
  const pid = u32(raw, offset)
  const flags = u16(raw, offset + 4)
  const checksum = u16(raw, offset + 6)

  const data = raw.slice(offset + 8, offset + BOX_SIZE)
  if (!(flags & 0x2)) cryptWords(data, 0, 128, checksum)

  let sum = 0
  for (let i = 0; i < 128; i += 2) sum = (sum + u16(data, i)) & 0xffff
  if (sum !== checksum) return null

  const order = BLOCK_ORDERS[((pid & 0x3e000) >>> 13) % 24]
  const out = new Uint8Array(128)
  for (let k = 0; k < 4; k++) {
    const stored = order.indexOf('ABCD'[k])
    out.set(data.subarray(stored * 32, stored * 32 + 32), k * 32)
  }
  return out
}

/** Decodes one Pokémon; `withPartyStats` for the party form. Null if invalid. */
export function decodeMon(raw: Uint8Array, offset: number, withPartyStats: boolean, format: PkmFormat = GEN4): DecodedMon | null {
  const blocks = decryptBlocks(raw, offset)
  if (!blocks) return null
  // Offsets below are relative to the start of the Pokémon (blocks begin at 0x08)
  const at = (o: number) => o - 8
  const species = u16(blocks, at(0x08))
  if (species === 0 || species > format.maxSpecies) return null

  const ivWord = u32(blocks, at(0x38))
  const genderByte = blocks[at(0x40)]
  const metPt = u16(blocks, at(0x46))
  const metDp = u16(blocks, at(0x80))

  const moves: number[] = []
  const pp: number[] = []
  for (let i = 0; i < 4; i++) {
    const m = u16(blocks, at(0x28) + i * 2)
    if (m > format.maxMove) return null
    if (m) { moves.push(m); pp.push(blocks[at(0x30) + i]) }
  }
  const gen5 = format.gen === 5

  const mon: DecodedMon = {
    pid: u32(raw, offset),
    species,
    heldItem: u16(blocks, at(0x0a)),
    otId: u16(blocks, at(0x0c)),
    otSecretId: u16(blocks, at(0x0e)),
    exp: u32(blocks, at(0x10)),
    friendship: blocks[at(0x14)],
    ability: blocks[at(0x15)],
    moves,
    pp,
    isEgg: !!(ivWord & 0x40000000),
    isNicknamed: !!(ivWord & 0x80000000),
    nickname: gen5 ? decodeGen5String(blocks, at(0x48), 11) : decodeGen4String(blocks, at(0x48), 11),
    gender: genderByte & 0x4 ? 'genderless' : genderByte & 0x2 ? 'female' : 'male',
    form: genderByte >>> 3,
    metLocation: gen5 ? metDp : metPt || metDp,
    metLevel: blocks[at(0x84)] & 0x7f,
    ball: blocks[at(0x83)],
    // IVs: 5 bits each in HP, Atk, Def, Spe, SpA, SpD order
    ivs: {
      hp: ivWord & 31, attack: (ivWord >>> 5) & 31, defense: (ivWord >>> 10) & 31,
      speed: (ivWord >>> 15) & 31, spAttack: (ivWord >>> 20) & 31, spDefense: (ivWord >>> 25) & 31,
    },
    // EVs: one byte each, same order
    evs: {
      hp: blocks[at(0x18)], attack: blocks[at(0x19)], defense: blocks[at(0x1a)],
      speed: blocks[at(0x1b)], spAttack: blocks[at(0x1c)], spDefense: blocks[at(0x1d)],
    },
    nature: gen5 ? blocks[at(0x41)] : u32(raw, offset) % 25,
  }
  if (gen5) {
    if (mon.nature > 24) return null
    mon.hiddenAbility = !!(blocks[at(0x42)] & 1)
  }

  if (withPartyStats) {
    const size = format.partyMonSize
    if (offset + size > raw.length) return null
    const stats = raw.slice(offset + BOX_SIZE, offset + size)
    const flags = u16(raw, offset + 4)
    if (!(flags & 0x1)) cryptWords(stats, 0, size - BOX_SIZE, mon.pid)
    mon.status = u32(stats, 0)
    mon.level = stats[4]
    mon.hp = u16(stats, 6)
    mon.maxHp = u16(stats, 8)
    mon.stats = { attack: u16(stats, 10), defense: u16(stats, 12), speed: u16(stats, 14), spAttack: u16(stats, 16), spDefense: u16(stats, 18) }
    // Sanity check: corrupt or half-written stats would show nonsense
    if (!mon.level || mon.level > 100 || mon.hp! > mon.maxHp!) return null
  }
  return mon
}

/** Encrypts a canonical Pokémon in place — the inverse of decodeMon (used by tests). */
export function encryptMon(buf: Uint8Array, offset: number, withPartyStats: boolean, format: PkmFormat = GEN4): void {
  const pid = u32(buf, offset)
  const canonical = buf.slice(offset + 8, offset + BOX_SIZE)
  let sum = 0
  for (let i = 0; i < 128; i += 2) sum = (sum + u16(canonical, i)) & 0xffff
  buf[offset + 6] = sum & 0xff
  buf[offset + 7] = sum >>> 8
  const order = BLOCK_ORDERS[((pid & 0x3e000) >>> 13) % 24]
  const shuffled = new Uint8Array(128)
  for (let p = 0; p < 4; p++) {
    const k = 'ABCD'.indexOf(order[p])
    shuffled.set(canonical.subarray(k * 32, k * 32 + 32), p * 32)
  }
  cryptWords(shuffled, 0, 128, sum)
  buf.set(shuffled, offset + 8)
  if (withPartyStats) cryptWords(buf, offset + BOX_SIZE, format.partyMonSize - BOX_SIZE, pid)
}

// ── Text ──────────────────────────────────────────────────────────────────────
// Gen 4 uses its own 16-bit character set. Only the Latin letters, digits and
// common punctuation are mapped here; anything else shows as '?'.

function gen4Char(c: number): string {
  if (c >= 0x0121 && c <= 0x012a) return String.fromCharCode(48 + c - 0x0121)   // 0-9
  if (c >= 0x012b && c <= 0x0144) return String.fromCharCode(65 + c - 0x012b)   // A-Z
  if (c >= 0x0145 && c <= 0x015e) return String.fromCharCode(97 + c - 0x0145)   // a-z
  switch (c) {
    case 0x01de: return ' '
    case 0x01ab: return '!'
    case 0x01ac: return '?'
    case 0x01ad: return ','
    case 0x01ae: return '.'
    case 0x01af: return '…'
    case 0x01b3: return "'"
    case 0x01be: return '-'
    case 0x01b4: return '♂'
    case 0x01b5: return '♀'
    default: return '?'
  }
}

export function decodeGen4String(b: Uint8Array, o: number, maxChars: number): string {
  let s = ''
  for (let i = 0; i < maxChars; i++) {
    const c = u16(b, o + i * 2)
    if (c === 0xffff) break
    s += gen4Char(c)
  }
  return s
}

/** Gen 5 text is UTF-16, with the gender signs at private code points */
export function decodeGen5String(b: Uint8Array, o: number, maxChars: number): string {
  let s = ''
  for (let i = 0; i < maxChars; i++) {
    const c = u16(b, o + i * 2)
    if (c === 0xffff || c === 0) break
    s += c === 0x246d ? '♂' : c === 0x246e ? '♀' : c < 0x20 ? '?' : String.fromCharCode(c)
  }
  return s
}
