import { decodeMon, GEN5, type DecodedMon } from './pk4'
import type { BattleMon, BattleRead, BattleReader, BattleScan, MemRead } from './battle'
import type { PartyCandidate } from './liveGame'
import { B2W2_ZONE_PLACES } from './b2w2Zones'

/**
 * Gen 5 battles (Black / White's work the same way), read through the game's own structures as the
 * pokebw2 decompilation lays them out:
 *
 *   BattleMainModule (heap, one per battle)
 *     +0x00 BattleSetup *setup     → +0x00 u32 battleType (0 wild, 1 trainer, …)
 *                                    +0x04 u32 battleStyle (0 single, 1 double, 2 triple, 3 rotation)
 *                                    +0x12 u16 zone the battle is in
 *     BattlePokemonCon pokemonCons[2]   (0xE8 bytes each; [0] the clients', [1] the server's)
 *       +0x00 BattleMainModule *mainModule
 *       +0x04 BattleParty parties[4]    (one per client: 0 you, 1 the opponent, 2/3 multi partners)
 *               BattleMon *mons[6]; u8 count; u8 padding[3]     (0x1C bytes; mons in field order,
 *                                                                the ones in front first)
 *       +0xE4 u32 forServer
 *
 *   BattleMon (0x1F8 bytes): +0x00 PartyPkm *src (the Pokémon it was made from: PID,
 *   trainer…), +0x0C species, +0x0E max HP, +0x10 HP, +0x12 held item, +0x18 level,
 *   +0x1C conditions[36] (u32: bits 0–2 kind, 3–8 turns; IDs 1–5 are the status
 *   conditions), +0xFC stat stages (Atk, Def, SpA, SpD, Spe, Acc, Eva; 6 = none),
 *   +0x104 moves[4] (14 bytes: the true move, then the one in use, each
 *   { u16 id; u8 pp; u8 maxPP; u8 ppUp; u8 flags })
 *
 * At the end of a battle the game clears the parties (count 0, pointers null)
 * before freeing anything, so a cleared structure means the battle is over.
 */

const RAM_LO = 0x02000000
const RAM_HI = 0x02400000
const isPtr = (v: number) => v >= RAM_LO && v < RAM_HI && (v & 3) === 0

export const CON_BYTES = 0xe8
const PARTIES = 0x04
const PARTY_BYTES = 0x1c
const FOR_SERVER = 0xe4
const MON_BYTES = 0x1f8
const PKM_BYTES = GEN5.partyMonSize
const SETUP_BYTES = 0x40
/** Where the settings have the zone (known from Black 2 / White 2) */
export const ZONE_AT = 0x12

const OFF = {
  src: 0x00,
  species: 0x0c,
  maxHp: 0x0e,
  hp: 0x10,
  heldItem: 0x12,
  level: 0x18,
  conditions: 0x1c,
  statStages: 0xfc,
  moves: 0x104,
}
const MOVE_BYTES = 14

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

interface Con {
  module: number
  /** BattleMon pointers per client, field order */
  parties: number[][]
  forServer: number
}

/** The BattlePokemonCon at `o`, if it is shaped like one with a battle in it */
export function parseCon(b: Uint8Array, o = 0): Con | null {
  if (o + CON_BYTES > b.length) return null
  const module = u32(b, o)
  if (!isPtr(module)) return null
  const forServer = u32(b, o + FOR_SERVER)
  if (forServer > 1) return null
  const parties: number[][] = []
  for (let p = 0; p < 4; p++) {
    const at = o + PARTIES + p * PARTY_BYTES
    const count = b[at + 24]
    if (count > 6) return null
    const mons: number[] = []
    for (let i = 0; i < count; i++) {
      const ptr = u32(b, at + i * 4)
      if (!isPtr(ptr)) return null
      mons.push(ptr)
    }
    parties.push(mons)
  }
  if (!parties[0].length || !parties[1].length) return null
  return { module, parties, forServer }
}

/** Gen 4's status bits (as the party data keeps them), from a BattleMon's conditions */
function statusBits(b: Uint8Array, o: number): number {
  const cond = (id: number) => u32(b, o + OFF.conditions + id * 4)
  const kind = (c: number) => c & 7
  const turns = (c: number) => (c >>> 3) & 63
  const sleep = cond(2)
  if (kind(sleep)) return Math.min(7, Math.max(1, turns(sleep)))
  const poison = cond(5)
  if (kind(poison)) return turns(poison) === 15 ? 0x80 : 0x08
  if (kind(cond(4))) return 0x10
  if (kind(cond(3))) return 0x20
  if (kind(cond(1))) return 0x40
  return 0
}

interface MonFields {
  src: number
  species: number
  level: number
  hp: number
  maxHp: number
  heldItem: number
  status: number
  moves: number[]
  pp: number[]
  statStages: number[] | null
}

/** A BattleMon's own fields, or null if it doesn't look like one */
export function decodeBattleMon5(b: Uint8Array, o = 0): MonFields | null {
  if (o + MON_BYTES > b.length) return null
  const src = u32(b, o + OFF.src)
  const species = u16(b, o + OFF.species)
  const level = b[o + OFF.level]
  const maxHp = u16(b, o + OFF.maxHp)
  const hp = u16(b, o + OFF.hp)
  if (!isPtr(src) || species < 1 || species > GEN5.maxSpecies || level < 1 || level > 100 || maxHp < 1 || maxHp > 999 || hp > maxHp) return null
  const moves: number[] = []
  const pp: number[] = []
  for (let i = 0; i < 4; i++) {
    const at = o + OFF.moves + i * MOVE_BYTES
    const truth = u16(b, at)
    const surface = u16(b, at + 6)
    if (truth > GEN5.maxMove || surface > GEN5.maxMove) return null
    // The move in use (Mimic, Transform), else the Pokémon's own
    const id = surface || truth
    if (id) { moves.push(id); pp.push(b[surface ? at + 8 : at + 2]) }
  }
  // Stored Atk, Def, SpA, SpD, Spe, Acc, Eva; reported Atk, Def, Spe, SpA, SpD, Acc, Eva
  const s = Array.from(b.subarray(o + OFF.statStages, o + OFF.statStages + 7))
  const statStages = s.every((v) => v <= 12) ? [s[0], s[1], s[4], s[2], s[3], s[5], s[6]].map((v) => v - 6) : null
  return { src, species, level, hp, maxHp, heldItem: u16(b, o + OFF.heldItem), status: statusBits(b, o), moves, pp, statStages }
}

interface SetupInfo {
  battleType: number
  style: number
  bytes: Uint8Array
}

/** Black 2 / White 2: location (met-location ID) of a zone, or null */
export function placeOfZone(zone: number): number | null {
  const place = B2W2_ZONE_PLACES[zone]
  return place ? place : null
}

/**
 * Reads Gen 5 battles. Everything is read afresh each time: the
 * game puts every battle at the same heap addresses, so nothing found at an
 * address can be assumed to belong to the same battle later.
 */
export class Gen5BattleReader implements BattleReader {
  /** The last Pokémon decoded for each BattleMon, used only if a read catches it mid-write */
  private lastGood = new Map<string, DecodedMon>()

  /** Searches a RAM dump for the clients' BattlePokemonCon of a battle with your Pokémon in it */
  async scan(ram: Uint8Array, base: number, parties: PartyCandidate[], playerPids: Set<number>): Promise<BattleScan> {
    const otherParties = parties.filter((p) => !p.pids.some((pid) => playerPids.has(pid)))
    const read: MemRead = async (address, length) => {
      const o = address - base
      const out = new Uint8Array(length)
      if (o >= 0 && o < ram.length) out.set(ram.subarray(o, Math.min(ram.length, o + length)))
      return out
    }
    const debug: string[] = []
    let best: { address: number; result: BattleRead; forServer: number } | null = null
    for (let o = 0; o + CON_BYTES <= ram.length; o += 4) {
      // Fast reject: a pointer, then the first two parties' counts 1–6
      const c0 = ram[o + PARTIES + 24]
      const c1 = ram[o + PARTIES + PARTY_BYTES + 24]
      if (c0 < 1 || c0 > 6 || c1 < 1 || c1 > 6 || !isPtr(u32(ram, o))) continue
      const con = parseCon(ram, o)
      if (!con) continue
      const address = base + o
      const result = await this.read(read, address, playerPids)
      if (debug.length < 8) debug.push(`con 0x${address.toString(16)} server ${con.forServer} counts ${con.parties.map((p) => p.length).join('/')}: ${result ? result.battlers.map((b) => `#${b.battler} ${b.species}`).join(' ') : 'not a battle with your party'}`)
      // The clients' structure, which the screen follows, over the server's
      if (result && (!best || (best.forServer === 1 && con.forServer === 0))) best = { address, result, forServer: con.forServer }
    }
    return {
      arrayAddress: best?.address ?? null,
      battlers: best?.result.battlers ?? [],
      otherParties,
      hits: [],
      opponentParty: best?.result.opponentParty ?? null,
      kind: best?.result.kind ?? null,
      location: best?.result.location ?? null,
      settings: best?.result.settings ?? null,
      debug,
    }
  }

  async read(read: MemRead, address: number, playerPids: Set<number>): Promise<BattleRead | null> {
    const con = parseCon(await read(address, CON_BYTES))
    if (!con) return null
    const setupJob = this.setupOf(read, con.module)
    const multi = con.parties[2].length > 0 || con.parties[3].length > 0

    // Your Pokémon that may be in front (up to 3, until the setup says how many
    // are), and the opponent's whole party (in front first)
    const wanted: { client: number; index: number; ptr: number }[] = []
    con.parties[0].slice(0, multi ? 1 : 3).forEach((ptr, index) => wanted.push({ client: 0, index, ptr }))
    con.parties[1].forEach((ptr, index) => wanted.push({ client: 1, index, ptr }))
    if (multi) {
      con.parties[2].slice(0, 1).forEach((ptr, index) => wanted.push({ client: 2, index, ptr }))
      con.parties[3].forEach((ptr, index) => wanted.push({ client: 3, index, ptr }))
    }
    const bufs = await Promise.all(wanted.map((w) => read(w.ptr, MON_BYTES)))
    const fields = bufs.map((b) => decodeBattleMon5(b))
    const pkms = await Promise.all(wanted.map((w, i) => (fields[i] ? this.pkmOf(read, w.ptr, fields[i]!) : null)))
    const setup = await setupJob
    const front = multi ? 1 : setup?.style === 1 ? 2 : setup?.style === 2 ? 3 : 1

    const battlers: BattleMon[] = []
    const opponentParty: DecodedMon[] = []
    let ok = true
    wanted.forEach((w, i) => {
      const f = fields[i]
      const mon = pkms[i]
      if (!f || !mon) { if (w.index < front || (multi && w.index === 0)) ok = false; return }
      const opponent = w.client % 2 === 1
      if (opponent) opponentParty.push({ ...mon, level: f.level, hp: f.hp, maxHp: f.maxHp, status: f.status })
      const inFront = multi ? w.index === 0 : w.index < front
      if (!inFront) return
      battlers.push({
        battler: multi ? w.client : w.index * 2 + (opponent ? 1 : 0),
        side: opponent ? 'opponent' : 'player',
        pid: mon.pid,
        species: f.species,
        level: f.level,
        hp: f.hp,
        maxHp: f.maxHp,
        status: f.status,
        heldItem: f.heldItem,
        moves: f.moves,
        pp: f.pp,
        statStages: f.statStages,
      })
    })
    battlers.sort((a, b) => a.battler - b.battler)
    const you = battlers.find((b) => b.battler === 0)
    const foe = battlers.find((b) => b.battler === 1)
    if (!ok || !you || !foe || !playerPids.has(you.pid) || playerPids.has(foe.pid)) return null
    return {
      battlers,
      opponentParty,
      kind: !setup ? null : setup.battleType === 0 ? 'wild' : 'trainer',
      location: setup ? placeOfZone(u16(setup.bytes, ZONE_AT)) : null,
      settings: setup?.bytes ?? null,
    }
  }

  private async setupOf(read: MemRead, module: number): Promise<SetupInfo | null> {
    const ptr = u32(await read(module, 4), 0)
    if (!isPtr(ptr)) return null
    const b = await read(ptr, SETUP_BYTES)
    const battleType = u32(b, 0)
    const style = u32(b, 4)
    return battleType <= 4 && style <= 3 ? { battleType, style, bytes: b } : null
  }

  /** The Pokémon a BattleMon was made from (its PID, trainer, nickname…) */
  private async pkmOf(read: MemRead, mon: number, f: MonFields): Promise<DecodedMon | null> {
    const key = `${mon}:${f.src}`
    const decoded = decodeMon(await read(f.src, PKM_BYTES), 0, true, GEN5)
    if (decoded) {
      if (this.lastGood.size > 64) this.lastGood.clear()
      this.lastGood.set(key, decoded)
      return decoded
    }
    // Caught mid-write: the same Pokémon as last time, if it still matches
    const prev = this.lastGood.get(key)
    return prev && prev.species === f.species && prev.level !== undefined && prev.level <= f.level ? prev : null
  }
}
