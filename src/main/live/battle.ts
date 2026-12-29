import { decodeMon, PARTY_MON_SIZE, type DecodedMon } from './pk4'
import type { PartyCandidate } from './liveGame'

/**
 * In-battle Pokémon (Gen 4 "BattleMon").
 *
 * During a battle the game keeps an unencrypted working copy of each active
 * Pokémon, in an array of 4 indexed by battler: 0 = you, 1 = opponent,
 * 2 = your second (doubles), 3 = opponent's second. It holds the live HP,
 * stat stages, status and the moves actually in use.
 *
 * The field offsets below are our best understanding of Platinum's layout.
 * Every struct is validated (species, level, HP range, and the personality
 * value matching a Pokémon we already decoded), so a wrong guess shows
 * nothing rather than nonsense, and the debug dump carries the bytes needed
 * to correct it.
 */

export const BATTLE_MON_SIZE = 0xc0
const OFF = {
  species: 0x00,
  moves: 0x0c,
  statStages: 0x18,   // s8[8]: HP, Atk, Def, Spe, SpA, SpD, Acc, Eva; 6 = no change
  pp: 0x2c,
  level: 0x34,
  hp: 0x4c,
  maxHp: 0x50,
  pid: 0x68,
  status: 0x6c,
  heldItem: 0x78,
}
const MAX_MOVE_ID = 467

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

export interface BattleMon {
  battler: number          // 0–3
  side: 'player' | 'opponent'
  pid: number
  species: number
  level: number
  hp: number
  maxHp: number
  status: number
  heldItem: number
  moves: number[]
  pp: number[]
  /** Stage changes for Atk, Def, Spe, SpA, SpD, Acc, Eva (−6…+6); null if unreadable */
  statStages: number[] | null
}

/** Decodes the BattleMon at `offset`, or null if it doesn't look like one. */
export function decodeBattleMon(buf: Uint8Array, offset: number, battler: number): BattleMon | null {
  if (offset < 0 || offset + BATTLE_MON_SIZE > buf.length) return null
  const species = u16(buf, offset + OFF.species)
  const level = buf[offset + OFF.level]
  const hp = u32(buf, offset + OFF.hp)
  const maxHp = u32(buf, offset + OFF.maxHp)
  if (species < 1 || species > 493 || level < 1 || level > 100 || maxHp < 1 || maxHp > 999 || hp > maxHp) return null
  const moves: number[] = []
  const pp: number[] = []
  for (let i = 0; i < 4; i++) {
    const m = u16(buf, offset + OFF.moves + i * 2)
    if (m > MAX_MOVE_ID) return null
    if (m) { moves.push(m); pp.push(buf[offset + OFF.pp + i]) }
  }
  const raw = Array.from(buf.subarray(offset + OFF.statStages + 1, offset + OFF.statStages + 8))
  return {
    battler,
    side: battler % 2 === 0 ? 'player' : 'opponent',
    pid: u32(buf, offset + OFF.pid),
    species, level, hp, maxHp,
    status: u32(buf, offset + OFF.status),
    heldItem: u16(buf, offset + OFF.heldItem),
    moves, pp,
    statStages: raw.every((s) => s <= 12) ? raw.map((s) => s - 6) : null,
  }
}

/**
 * Decodes a battler array (4 × BattleMon) at `offset`. Valid only if battler 0
 * is one of `playerPids` and battler 1 decodes too; returns the active
 * battlers (2 in singles, up to 4 in doubles).
 */
export function decodeBattleArray(buf: Uint8Array, offset: number, playerPids: Set<number>): BattleMon[] | null {
  const you = decodeBattleMon(buf, offset, 0)
  if (!you || !playerPids.has(you.pid)) return null
  const foe = decodeBattleMon(buf, offset + BATTLE_MON_SIZE, 1)
  if (!foe || playerPids.has(foe.pid)) return null
  const out = [you, foe]
  for (const b of [2, 3]) {
    const m = decodeBattleMon(buf, offset + b * BATTLE_MON_SIZE, b)
    // Doubles only; in singles these slots are empty or left over
    if (m && m.pid !== you.pid && m.pid !== foe.pid && (b === 3 || playerPids.has(m.pid))) out.push(m)
  }
  return out
}

export interface PidHit {
  address: number
  pid: number
  side: 'player' | 'opponent'
  /** 0xC0 bytes before the hit and 0x40 after, hex — for working out the layout from a report */
  context: string
}

export interface BattleScan {
  /** RAM address of the battle (Gen 4: the battler array), if one was found */
  arrayAddress: number | null
  battlers: BattleMon[]
  /** Parties that aren't the player's (opponents, current or left over) */
  otherParties: PartyCandidate[]
  hits: PidHit[]
  /** Set by readers that know these from the battle itself (Gen 5); undefined otherwise */
  opponentParty?: DecodedMon[] | null
  kind?: 'wild' | 'trainer' | null
  location?: number | null
  /** Gen 5: the start of the battle's settings, which has the zone it's in */
  settings?: Uint8Array | null
  /** Notes for the debug dump */
  debug?: string[]
}

export type MemRead = (address: number, length: number) => Promise<Uint8Array>

/** One look at a battle being followed */
export interface BattleRead {
  battlers: BattleMon[]
  /** As in BattleScan: set only by readers that know them */
  opponentParty?: DecodedMon[] | null
  kind?: 'wild' | 'trainer' | null
  location?: number | null
  /** Gen 5: the start of the battle's settings, which has the zone it's in */
  settings?: Uint8Array | null
}

/** Finds and follows battles for one game's layout */
export interface BattleReader {
  /** Searches a dump of main RAM for a battle with the player's Pokémon in it */
  scan(ram: Uint8Array, base: number, parties: PartyCandidate[], playerPids: Set<number>): Promise<BattleScan>
  /** Reads the battle at `address` (from a scan); null if there is none there (any more) */
  read(read: MemRead, address: number, playerPids: Set<number>): Promise<BattleRead | null>
}

/**
 * Searches a RAM dump for a battle in progress: finds every unencrypted copy
 * of a known Pokémon's personality value outside the encrypted Pokémon
 * themselves, and checks whether a battler array sits around it.
 */
export function scanForBattle(ram: Uint8Array, base: number, parties: PartyCandidate[], playerPids: Set<number>): BattleScan {
  const otherParties = parties.filter((p) => !p.pids.some((pid) => playerPids.has(pid)))
  const sideOf = new Map<number, 'player' | 'opponent'>()
  for (const pid of playerPids) sideOf.set(pid, 'player')
  for (const p of otherParties) for (const pid of p.pids) if (!sideOf.has(pid)) sideOf.set(pid, 'opponent')

  const monStarts = new Set<number>()
  for (const p of parties) for (let i = 0; i < p.count; i++) monStarts.add(p.address - base + 8 + i * PARTY_MON_SIZE)

  const hits: PidHit[] = []
  const arrays: { offset: number; battlers: BattleMon[] }[] = []
  for (let o = 0; o + 4 <= ram.length; o += 4) {
    const v = u32(ram, o)
    const side = sideOf.get(v)
    if (!side || monStarts.has(o)) continue
    if (decodeMon(ram, o, false)) continue  // an encrypted copy elsewhere (e.g. the PC)
    if (hits.length < 16) {
      const from = Math.max(0, o - 0xc0)
      hits.push({ address: base + o, pid: v, side, context: Buffer.from(ram.subarray(from, Math.min(ram.length, o + 0x40))).toString('hex') })
    }
    // A battler-0 hit: the array starts at this struct
    if (side === 'player') {
      const start = o - OFF.pid
      const battlers = decodeBattleArray(ram, start, playerPids)
      if (battlers) arrays.push({ offset: start, battlers })
    }
  }
  // Prefer an array whose opponent belongs to a party we can see
  arrays.sort((a, b) => Number(sideOf.has(b.battlers[1].pid)) - Number(sideOf.has(a.battlers[1].pid)))
  const best = arrays[0]
  return { arrayAddress: best ? base + best.offset : null, battlers: best?.battlers ?? [], otherParties, hits }
}

export const BATTLE_ARRAY_BYTES = 4 * BATTLE_MON_SIZE

/** Gen 4: the battler array */
export const gen4BattleReader: BattleReader = {
  scan: async (ram, base, parties, playerPids) => scanForBattle(ram, base, parties, playerPids),
  read: async (read, address, playerPids) => {
    const battlers = decodeBattleArray(await read(address, BATTLE_ARRAY_BYTES), 0, playerPids)
    return battlers && { battlers }
  },
}
