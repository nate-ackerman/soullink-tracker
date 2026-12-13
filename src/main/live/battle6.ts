import { decodePk6, PK6_SIZE, PK6_STATS_SIZE } from './pk6'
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
 *     first move's PP (P below): max HP at P−266, HP at P−264, ability at
 *     P−258, level at P−256, types at P−24, stat stages (Atk, Def, SpA, SpD,
 *     Spe, Acc, Eva; 6 = unchanged) at P−20…P−14, and each move's PP at
 *     P+14×i, its max PP right after;
 *   - the species of the opponent's Pokémon that's out.
 *
 * Wild and trainer battles use different places. Which of your Pokémon is out
 * isn't known from these: it's the one that last acted or took a hit (its PP,
 * HP or stat stages changed), else the only one with changed stat stages,
 * else the first that can fight.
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

/** The encryption constants of a battle party's six slots (cheap: tells whether it changed) */
export async function readPartyEcs(read: Read, address: number): Promise<number[]> {
  const bufs = await readAll(read, Array.from({ length: 6 }, (_, i) => [address + i * SLOT_STRIDE, 8] as [number, number]))
  return bufs.map((b) => u32(b, 0))
}

export interface BattleRecord {
  maxHp: number
  hp: number
  ability: number
  level: number
  types: [number, number]
  /** Atk, Def, Spe, SpA, SpD, Acc, Eva (−6…+6), as the tracker's BattleMon has them */
  statStages: number[] | null
  pp: number[]
  maxPp: number[]
}

/** The k-th battle record (0-based), or null if it doesn't look like one */
export async function readRecord(read: Read, spot: BattleSpot, k: number): Promise<BattleRecord | null> {
  const p = spot.pp + RECORD_STRIDE * k
  const [head, mid, pps] = await readAll(read, [[p - 266, 11], [p - 24, 11], [p, 44]])
  const record: BattleRecord = {
    maxHp: u16(head, 0),
    hp: u16(head, 2),
    ability: head[8],
    level: head[10],
    types: [mid[0], mid[1]],
    // Stored Atk, Def, SpA, SpD, Spe, Acc, Eva
    statStages: Array.from(mid.subarray(4, 11)).every((s) => s <= 12)
      ? [mid[4], mid[5], mid[8], mid[6], mid[7], mid[9], mid[10]].map((s) => s - 6)
      : null,
    pp: [0, 1, 2, 3].map((i) => pps[i * 14]),
    maxPp: [0, 1, 2, 3].map((i) => pps[i * 14 + 1]),
  }
  if (!record.level || record.level > 100 || !record.maxHp || record.maxHp > 999 || record.hp > record.maxHp) return null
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
}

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
  return { spot, mine, theirs, theirEcs: theirs.map((m) => m?.ec ?? 0) }
}

/** Is the battle still going? (The opponent's party is unchanged and the PP still a PP value.) */
export async function stillThere(read: Read, b: Gen6Battle): Promise<boolean> {
  const [[pp], ecs] = await Promise.all([readAll(read, [[b.spot.pp, 1]]), readPartyEcs(read, b.spot.opp)])
  return pp[0] < 65 && ecs.every((ec, i) => ec === b.theirEcs[i])
}

export interface BattleView {
  player: BattleMon | null
  opponent: BattleMon | null
  /** The opponent's party with live HP and level */
  opponentParty: DecodedMon[]
  /** Your Pokémon in the battle with live HP (to notice faints) */
  yours: { mon: DecodedMon; hp: number }[]
  /** Battle-record signatures of your Pokémon, by encryption constant, to tell which acted next poll */
  signatures: Map<number, string>
  /** Your Pokémon that's out (encryption constant) and why it was picked */
  active: number | null
  activeWhy: string
  records: (BattleRecord | null)[]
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

/**
 * Reads the battle as it stands: the records of everyone in it, who's out on
 * each side. `previous` is the last poll's signatures and pick.
 */
export async function readBattle(read: Read, b: Gen6Battle, previous: { signatures: Map<number, string>; active: number | null }): Promise<BattleView> {
  // Your battle party in its current order (the records follow it)
  const ecs = await readPartyEcs(read, b.spot.party)
  const byEc = new Map(b.mine.filter((m): m is DecodedMon => !!m).map((m) => [m.ec!, m]))
  const mine = ecs.map((ec) => byEc.get(ec) ?? null)
  const nMine = mine.filter(Boolean).length
  const theirs = b.theirs.filter((m): m is DecodedMon => !!m)
  const records: (BattleRecord | null)[] = []
  for (let k = 0; k < nMine + theirs.length; k++) records.push(await readRecord(read, b.spot, k))
  const [cur] = await readAll(read, [[b.spot.curOpp, 2]])
  const curOppSpecies = u16(cur, 0)

  // Yours, in battle-party order (empty slots skipped, as the records are)
  const yours: { mon: DecodedMon; record: BattleRecord | null }[] = mine.filter((m): m is DecodedMon => !!m).map((mon, k) => ({ mon, record: records[k] }))
  const signatures = new Map<number, string>()
  for (const { mon, record } of yours) {
    if (record) signatures.set(mon.ec!, `${record.hp}|${record.pp.join(',')}|${record.statStages?.join(',') ?? ''}`)
  }
  const fit = (y: (typeof yours)[number]) => (y.record?.hp ?? y.mon.hp ?? 0) > 0 && !y.mon.isEgg
  const changed = yours.filter((y) => previous.signatures.has(y.mon.ec!) && previous.signatures.get(y.mon.ec!) !== signatures.get(y.mon.ec!))
  const boosted = yours.filter((y) => y.record?.statStages?.some((s) => s !== 0))
  let active: number | null = null
  let activeWhy = ''
  if (changed.length) {
    const pick = changed.find((y) => y.mon.ec === previous.active) ?? changed[0]
    active = pick.mon.ec!; activeWhy = 'its PP, HP or stat stages changed'
  } else if (boosted.length === 1) {
    active = boosted[0].mon.ec!; activeWhy = 'the only one with changed stat stages'
  } else if (previous.active !== null && yours.some((y) => y.mon.ec === previous.active)) {
    active = previous.active; activeWhy = 'unchanged since last time'
  } else {
    const first = yours.find(fit) ?? yours[0]
    if (first) { active = first.mon.ec!; activeWhy = 'the first that can fight' }
  }

  // The opponent's: the one whose species is out (one that can still fight, if several)
  const theirsLive = theirs.map((mon, i) => ({ mon, record: records[nMine + i] }))
  const matching = theirsLive.filter((t) => t.mon.species === curOppSpecies)
  const out = matching.find((t) => (t.record?.hp ?? 1) > 0) ?? matching[0] ?? theirsLive.find((t) => (t.record?.hp ?? 1) > 0) ?? theirsLive[0]

  const me = yours.find((y) => y.mon.ec === active)
  return {
    player: me ? toBattleMon(0, 'player', me.mon, me.record) : null,
    opponent: out ? toBattleMon(1, 'opponent', out.mon, out.record) : null,
    opponentParty: theirsLive.map(({ mon, record }) => (record ? { ...mon, hp: record.hp, maxHp: record.maxHp, level: record.level } : mon)),
    yours: yours.map(({ mon, record }) => ({ mon, hp: record?.hp ?? mon.hp ?? 0 })),
    signatures, active, activeWhy, records, curOppSpecies,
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
