import { decodePk6, decodePk6Stats, PK6_SIZE, PK6_STATS_SIZE } from './pk6'
import type { DecodedMon } from './pk4'
import type { BattleMon } from './battle'

/**
 * Gen 6 battles (X / Y / Omega Ruby / Alpha Sapphire), as Citra-Tracker reads them.
 *
 * During a battle the game keeps:
 *   - a copy of each side's party, in the overworld party's format (six
 *     484-byte slots, battle stats 344 bytes into each);
 *   - a 580-byte record per Pokémon in the battle, yours (in the order of
 *     your battle party) then the opponent's, with its live HP, level,
 *     ability, types, stat stages and PP. Its fields are found from the
 *     first move's PP (P below): species at P−268, max HP at P−266, HP at
 *     P−264, ability at P−258, level at P−256, types at P−24, stat stages
 *     (Atk, Def, SpA, SpD, Spe, Acc, Eva; 6 = unchanged) at P−20…P−14, and
 *     each move in 14 bytes from P−2: move, PP, max PP;
 *   - the species of the opponent's Pokémon that's out.
 *
 * Wild and trainer battles use different places. Who's out on each side is
 * marked in the records: the top bit of the byte at P−253 is set for each
 * Pokémon out right now (seen in Alpha Sapphire 1.0 dumps: set for the one
 * out on each side, and cleared when it was switched out), so double
 * battles and hordes show everyone out. Where no record is marked, your
 * battle party's first slot is the one out (it's reordered as you switch:
 * Lugia led the party, Aerodactyl came in and took the first slot) and the
 * opponent's is the species in the current-opponent field.
 *
 * Only singles are read: in a double battle one opponent shows.
 */

export const SLOT_STRIDE = 0x1e4
const BATTLE_STATS_OFFSET = 344
const RECORD_STRIDE = 580

export interface BattleSpot {
  kind: 'wild' | 'trainer'
  /** Your battle party */
  party: number
  /** The opponent's battle party */
  opp: number
  /** The first battle record's first-move PP (P) */
  pp: number
  /** u16 species of the opponent's Pokémon that's out */
  curOpp: number
  /** How far these were moved from the published addresses (0, or the party's own shift) */
  shift: number
}

/** The places Citra-Tracker reads, per game; with `shift` also moved by that much (another game version) */
export function battleSpots(series: 'xy' | 'oras', shift = 0): BattleSpot[] {
  const at = (v: number) => (v + shift) >>> 0
  if (series === 'oras') {
    const P = 0x8cf727c
    const pp = P - 0xaf2f5c - 20
    const curOpp = at(P - 0xaf2f5c + 0x22ea60)
    return [
      { kind: 'wild', party: at(P - 6000000 + 812440), opp: at(P - 6000000 + 815420), pp: at(pp), curOpp, shift },
      { kind: 'trainer', party: at(P - 6000000 + 809556), opp: at(P - 6000000 + 812536), pp: at(pp + 6928), curOpp, shift },
    ]
  }
  return [
    { kind: 'wild', party: at(142625392), opp: at(142622412), pp: at(136331232), curOpp: at(138545352), shift },
    { kind: 'trainer', party: at(142622504), opp: at(142625484), pp: at(136338160), curOpp: at(138545352), shift },
  ]
}

/** Where the published addresses were measured from: the party at the Citra trackers' address */
export const PUBLISHED_PARTY = { oras: 0x8cf727c, xy: 0x8ce1ce8 }

export type Read = (address: number, length: number) => Promise<Uint8Array>

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Runs reads a few at a time, in order */
async function readAll(read: Read, reqs: [number, number][]): Promise<Uint8Array[]> {
  const out: Uint8Array[] = []
  for (let i = 0; i < reqs.length; i += 16) {
    out.push(...await Promise.all(reqs.slice(i, i + 16).map(([a, n]) => read(a, n))))
  }
  return out
}

/** A battle party: its Pokémon, slot by slot (null where a slot doesn't hold one) */
export async function readBattleParty(read: Read, address: number): Promise<(DecodedMon | null)[]> {
  const reqs: [number, number][] = []
  for (let i = 0; i < 6; i++) {
    reqs.push([address + i * SLOT_STRIDE, PK6_SIZE], [address + i * SLOT_STRIDE + BATTLE_STATS_OFFSET, PK6_STATS_SIZE])
  }
  const bufs = await readAll(read, reqs)
  return Array.from({ length: 6 }, (_, i) => decodePk6(bufs[i * 2], 0, bufs[i * 2 + 1]))
}

/**
 * Each slot's status now, by encryption constant: the battle party's stats
 * blocks change as the battle goes (paralyzed mid-battle, say), while the
 * Pokémon read when the battle was found keep the status they started with.
 */
export async function readPartyStatuses(read: Read, address: number): Promise<Map<number, number>> {
  const reqs: [number, number][] = []
  for (let i = 0; i < 6; i++) reqs.push([address + i * SLOT_STRIDE, 4], [address + i * SLOT_STRIDE + BATTLE_STATS_OFFSET, PK6_STATS_SIZE])
  const bufs = await readAll(read, reqs)
  const out = new Map<number, number>()
  for (let i = 0; i < 6; i++) {
    const ec = u32(bufs[i * 2], 0)
    const stats = ec ? decodePk6Stats(bufs[i * 2 + 1], ec) : null
    if (stats) out.set(ec, stats.status)
  }
  return out
}

/** The encryption constants of a battle party's six slots (cheap: tells whether it changed) */
export async function readPartyEcs(read: Read, address: number): Promise<number[]> {
  const bufs = await readAll(read, Array.from({ length: 6 }, (_, i) => [address + i * SLOT_STRIDE, 8] as [number, number]))
  return bufs.map((b) => u32(b, 0))
}

export interface BattleRecord {
  species: number
  maxHp: number
  hp: number
  ability: number
  level: number
  types: [number, number]
  /** Atk, Def, Spe, SpA, SpD, Acc, Eva (−6…+6), as the tracker's BattleMon has them */
  statStages: number[] | null
  pp: number[]
  maxPp: number[]
  /** It's out right now */
  out: boolean
}

/** The k-th battle record (0-based), or null if it doesn't look like one */
export async function readRecord(read: Read, spot: BattleSpot, k: number): Promise<BattleRecord | null> {
  const p = spot.pp + RECORD_STRIDE * k
  const [head, mid, pps] = await readAll(read, [[p - 268, 16], [p - 24, 11], [p, 44]])
  const record: BattleRecord = {
    species: u16(head, 0),
    maxHp: u16(head, 2),
    hp: u16(head, 4),
    ability: head[10],
    level: head[12],
    types: [mid[0], mid[1]],
    // Stored Atk, Def, SpA, SpD, Spe, Acc, Eva
    statStages: Array.from(mid.subarray(4, 11)).every((s) => s <= 12)
      ? [mid[4], mid[5], mid[8], mid[6], mid[7], mid[9], mid[10]].map((s) => s - 6)
      : null,
    pp: [0, 1, 2, 3].map((i) => pps[i * 14]),
    maxPp: [0, 1, 2, 3].map((i) => pps[i * 14 + 1]),
    out: (head[15] & 0x80) !== 0,
  }
  if (!record.species || record.species > 721 || !record.level || record.level > 100 || !record.maxHp || record.maxHp > 999 || record.hp > record.maxHp) return null
  return record
}

/** Raw bytes around the k-th battle record, for the debug dump */
export async function readRecordRaw(read: Read, spot: BattleSpot, k: number): Promise<Uint8Array> {
  return read(spot.pp + RECORD_STRIDE * k - 300, 360)
}

export interface Gen6Battle {
  spot: BattleSpot
  /** Your battle party and the opponent's, as read when the battle was found */
  mine: (DecodedMon | null)[]
  theirs: (DecodedMon | null)[]
  theirEcs: number[]
  /**
   * How many each side has out at once (1 in a single battle, 2 in a double,
   * 1 against 5 in a horde): the most marked in the battle's first seconds,
   * while they're sent out and before anyone can switch. The mark means "has
   * been out in this battle", so it stays on one switched out, and can't say
   * on its own who is out now.
   */
  sizes?: { mine: number; theirs: number }
  /** When the battle was found (Date.now()); sizes stop growing SIZES_SETTLE_MS later */
  foundAt?: number
  /**
   * Each Pokémon's HP, PP and mark at the last read, by encryption constant,
   * and the read it was last active at: first marked, lost HP or used PP.
   * Who's out is the marked one active most recently: the game doesn't
   * reorder the battle party or unmark one switched out.
   */
  seen?: Map<number, { hp: number; pp: number; out: boolean; active: number }>
  reads?: number
}

/** How long after a battle is found who's out is still being sent out (the opening animation; nobody can switch yet) */
export const SIZES_SETTLE_MS = 10000

/**
 * Is there a battle at `spot`? The first record's PP must be a PP value, the
 * opponent's first slot a Pokémon, and your battle party's first Pokémon one
 * of yours (by encryption constant).
 */
export async function findBattle(read: Read, spot: BattleSpot, yourEcs: Set<number>): Promise<Gen6Battle | null> {
  const [pp] = await readAll(read, [[spot.pp, 1]])
  if (pp[0] >= 65) return null
  const [lead, leadStats] = await readAll(read, [[spot.opp, PK6_SIZE], [spot.opp + BATTLE_STATS_OFFSET, PK6_STATS_SIZE]])
  if (!decodePk6(lead, 0, leadStats)) return null
  const [mineHead] = await readAll(read, [[spot.party, 8]])
  if (!yourEcs.has(u32(mineHead, 0))) return null
  const [mine, theirs] = await Promise.all([readBattleParty(read, spot.party), readBattleParty(read, spot.opp)])
  if (!mine[0] || !theirs[0]) return null
  return { spot, mine, theirs, theirEcs: theirs.map((m) => m?.ec ?? 0), foundAt: Date.now() }
}

/** Is the battle still going? (The opponent's party is unchanged and the PP still a PP value.) */
export async function stillThere(read: Read, b: Gen6Battle): Promise<boolean> {
  const [[pp], ecs] = await Promise.all([readAll(read, [[b.spot.pp, 1]]), readPartyEcs(read, b.spot.opp)])
  return pp[0] < 65 && ecs.every((ec, i) => ec === b.theirEcs[i])
}

export interface BattleView {
  /** The first out on each side */
  player: BattleMon | null
  opponent: BattleMon | null
  /** Everyone out on each side (more than one in double battles and hordes) */
  players: BattleMon[]
  opponents: BattleMon[]
  /** The opponent's party with live HP and level */
  opponentParty: DecodedMon[]
  /** Your Pokémon in the battle with live HP (to notice faints) */
  yours: { mon: DecodedMon; hp: number }[]
  records: (BattleRecord | null)[]
  /** Records whose species isn't the Pokémon they were paired with (should be none) */
  mismatched: number[]
  curOppSpecies: number
}

const toBattleMon = (battler: number, side: 'player' | 'opponent', mon: DecodedMon, r: BattleRecord | null): BattleMon => ({
  battler, side, pid: mon.pid, species: mon.species,
  level: r?.level ?? mon.level ?? 0,
  hp: r?.hp ?? mon.hp ?? 0,
  maxHp: r?.maxHp ?? mon.maxHp ?? 0,
  status: mon.status ?? 0,
  heldItem: mon.heldItem,
  moves: mon.moves,
  pp: r ? r.pp.slice(0, mon.moves.length) : mon.pp,
  statStages: r?.statStages ?? null,
})

/** Reads the battle as it stands: the records of everyone in it, and who's out on each side */
export async function readBattle(read: Read, b: Gen6Battle): Promise<BattleView> {
  // Your battle party in its current order: the one out first, and the records follow it
  const ecs = await readPartyEcs(read, b.spot.party)
  const byEc = new Map(b.mine.filter((m): m is DecodedMon => !!m).map((m) => [m.ec!, m]))
  const mine = ecs.map((ec) => byEc.get(ec) ?? null).filter((m): m is DecodedMon => !!m)
  const theirs = b.theirs.filter((m): m is DecodedMon => !!m)
  const all = [...mine, ...theirs]
  const records: (BattleRecord | null)[] = []
  for (let k = 0; k < all.length; k++) records.push(await readRecord(read, b.spot, k))
  const mismatched = records.flatMap((r, k) => (r && r.species !== all[k].species ? [k] : []))
  // A record that isn't its Pokémon's is left out rather than shown wrong
  for (const k of mismatched) records[k] = null
  const [cur] = await readAll(read, [[b.spot.curOpp, 2]])
  const curOppSpecies = u16(cur, 0)
  // Status now (it changes mid-battle), where a slot's stats read; else as it was when the battle was found
  const [myStatus, theirStatus] = await Promise.all([readPartyStatuses(read, b.spot.party), readPartyStatuses(read, b.spot.opp)])
  const withStatus = (m: DecodedMon, now: Map<number, number>): DecodedMon => {
    const status = m.ec !== undefined ? now.get(m.ec) : undefined
    return status === undefined || status === m.status ? m : { ...m, status }
  }
  for (let k = 0; k < mine.length; k++) mine[k] = withStatus(mine[k], myStatus)
  for (let i = 0; i < theirs.length; i++) theirs[i] = withStatus(theirs[i], theirStatus)

  const yours = mine.map((mon, k) => ({ mon, record: records[k] }))
  const theirsLive = theirs.map((mon, i) => ({ mon, record: records[mine.length + i] }))
  // Who's out: those marked (two each in a double battle, five wild ones in a horde), up to how many each side
  // has out at once. One switched out stays marked (and the battle party isn't reordered), so of those marked:
  // ones that can still fight, the opponent's whose species is out, then the one active most recently (sent out
  // for the first time, hit, or used a move), then party order
  const reads = (b.reads = (b.reads ?? 0) + 1)
  const seen = (b.seen ??= new Map())
  for (const { mon, record } of [...yours, ...theirsLive]) {
    if (!record || mon.ec === undefined) continue
    const pp = record.pp.reduce((sum, v) => sum + v, 0)
    const before = seen.get(mon.ec)
    const active = !before
      ? (record.out ? reads : 0)
      : (record.out && !before.out) || record.hp < before.hp || pp < before.pp ? reads : before.active
    seen.set(mon.ec, { hp: record.hp, pp, out: record.out, active })
  }
  const lastActive = (m: DecodedMon) => (m.ec !== undefined ? seen.get(m.ec)?.active ?? 0 : 0)
  const pick = <T extends { mon: DecodedMon; record: BattleRecord | null }>(list: T[], n: number, speciesOut?: number): T[] => {
    if (list.length <= n) return list
    const rank = (t: T) => ((t.record?.hp ?? 1) > 0 ? 0 : 2) + (speciesOut !== undefined && t.mon.species !== speciesOut ? 1 : 0)
    return list
      .map((t, i) => ({ t, i }))
      .sort((x, y) => rank(x.t) - rank(y.t) || lastActive(y.t.mon) - lastActive(x.t.mon) || x.i - y.i)
      .slice(0, n)
      .sort((x, y) => x.i - y.i)
      .map(({ t }) => t)
  }
  let playersOut = yours.filter((y) => y.record?.out)
  let opponentsOut = theirsLive.filter((t) => t.record?.out)
  // Counted while they're being sent out (one side's may be marked before the other's), then kept
  const settling = b.foundAt === undefined || Date.now() - b.foundAt < SIZES_SETTLE_MS
  if ((settling || !b.sizes) && (playersOut.length || opponentsOut.length)) {
    b.sizes = {
      mine: Math.max(1, playersOut.length, b.sizes?.mine ?? 0),
      theirs: Math.max(1, opponentsOut.length, b.sizes?.theirs ?? 0),
    }
  }
  if (b.sizes) {
    playersOut = pick(playersOut, b.sizes.mine)
    opponentsOut = pick(opponentsOut, b.sizes.theirs, curOppSpecies)
  }
  // Unmarked: your battle party's first, and the opponent whose species is out (one that can still fight, if several)
  if (!playersOut.length && yours[0]) playersOut = [yours[0]]
  if (!opponentsOut.length && theirsLive.length) {
    const matching = theirsLive.filter((t) => t.mon.species === curOppSpecies)
    opponentsOut = [matching.find((t) => (t.record?.hp ?? 1) > 0) ?? matching[0] ?? theirsLive.find((t) => (t.record?.hp ?? 1) > 0) ?? theirsLive[0]]
  }
  const players = playersOut.map((y, i) => toBattleMon(i * 2, 'player', y.mon, y.record))
  const opponents = opponentsOut.map((t, i) => toBattleMon(i * 2 + 1, 'opponent', t.mon, t.record))

  return {
    player: players[0] ?? null,
    opponent: opponents[0] ?? null,
    players, opponents,
    opponentParty: theirsLive.map(({ mon, record }) => (record ? { ...mon, hp: record.hp, maxHp: record.maxHp, level: record.level } : mon)),
    yours: yours.map(({ mon, record }) => ({ mon, hp: record?.hp ?? mon.hp ?? 0 })),
    records, mismatched, curOppSpecies,
  }
}

/**
 * The Pokémon with this encryption constant and personality value in a dump
 * (a just-caught one in the PC), skipping `exclude` ranges (the party).
 */
export function findByEc(ram: Uint8Array, base: number, ec: number, pid: number, exclude: [number, number][]): DecodedMon | null {
  for (let o = 0; o + PK6_SIZE <= ram.length; o += 4) {
    if (u32(ram, o) !== ec) continue
    if (exclude.some(([a, z]) => base + o >= a && base + o < z)) continue
    const mon = decodePk6(ram, o)
    if (mon && mon.pid === pid) return mon
  }
  return null
}
