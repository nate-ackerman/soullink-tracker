import { LATE_CATCHES, putEnd, startWait, stepWait, type WildWait } from './wildEnd'
import { RetroArchClient, RetroArchError } from './retroarch'
import { decodeMon, GEN4, GEN5, type DecodedMon, type PkmFormat } from './pk4'
import { gen4BattleReader, type BattleMon, type BattleScan, type BattleReader, type BattleRead } from './battle'
import { Gen5BattleReader, ZONE_AT } from './battle5'
import { detectGame, formatFor, isB2W2, isBW, isJohto, type GameInfo } from './games'
import { zonePlaces } from '../romZones'
import { findMapTable, pointerWindows, fieldsMatching, fieldGives, locationOf, DEFAULT_LOCATION_FIELDS, JOHTO_LOCATION_FIELDS, MAX_LOCATION_JOHTO, type MapTable, type PointerWindow, type LocationField } from './location'

/**
 * Live game reader: Gen 4 (Platinum, Diamond, Pearl) and Gen 5 (Black 2,
 * White 2) in RetroArch's melonDS DS core.
 *
 * Finds the player's party in DS main RAM by scanning for the game's Party
 * structure — { u32 capacity = 6; u32 count; 6 × 236-byte (Gen 4) or 220-byte
 * (Gen 5) Pokémon } — whose Pokémon pass the checksum. That needs no hard-coded addresses, so it
 * works whatever the region, ROM revision or randomizer. Once found, only that
 * ~1.4 KB block is read each second.
 *
 * Battles: while tracking, the whole of RAM is searched every couple of
 * seconds for the game's in-battle working copies of the active Pokémon (see
 * battle.ts), and the places earlier battles were found are checked every
 * second (the game tends to reuse them). Once found, just that ~770-byte array
 * and the opponent's party are read each second until it stops looking like a
 * battle.
 */

const MAIN_RAM = 0x02000000
const MAIN_RAM_SIZE = 0x400000
const partyBytes = (format: PkmFormat) => 8 + 6 * format.partyMonSize
const POLL_MS = 1000
const RETRY_MS = 2000
/** Shortest gap between whole-RAM searches for a battle (as long as the search took, if longer) */
const BATTLE_SCAN_MIN_MS = 2000
/** Where battles were found before, checked every poll: the game tends to put a battle in the same place */
const BATTLE_HINTS = 4

export interface PartyCandidate {
  address: number
  count: number
  species: number[]
  pids: number[]
}

export type LiveStatus = 'off' | 'connecting' | 'scanning' | 'choose' | 'tracking'

export interface LiveState {
  status: LiveStatus
  /** What's wrong / what to do, when not tracking */
  message: string | null
  host: string
  port: number
  version: string | null
  partyAddress: number | null
  candidates: PartyCandidate[]
  party: DecodedMon[]
  updatedAt: number | null
  battle: LiveBattle | null
  /** Each time one of your Pokémon was seen fainting (newest last) */
  faints: FaintEvent[]
  /** Recent wild battles and how they ended (newest last) */
  wildEnds: WildBattleEnd[]
  locationLearning: LocationLearning
  /** The game running, from its cartridge header (null if not recognised) */
  game: GameInfo | null
}

/** How a wild battle ended, worked out once it's clear (see wildEnd.ts) */
export interface WildBattleEnd {
  /** Unique per battle */
  key: string
  at: number
  species: number
  level: number
  /** Location ID (the generation's met-location list), if it was read */
  location: number | null
  /**
   * 'caught' (in the party), 'caught-pc' (party was full), 'not-caught' (fled,
   * fainted, ran away…), or 'pending' while it could still turn up (the player
   * may be on the nickname screen)
   */
  outcome: 'caught' | 'caught-pc' | 'not-caught' | 'pending'
  /** The Pokémon as stored in the PC, for 'caught-pc' */
  mon: DecodedMon | null
}

export interface FaintEvent {
  pid: number
  species: number
  at: number
  /** The opponent's active Pokémon at the time, if it happened in a battle */
  opponentSpecies: number | null
}

export interface LiveBattle {
  arrayAddress: number
  battlers: BattleMon[]
  /** The opponent's whole party, if found (a wild Pokémon is a party of one) */
  opponentParty: DecodedMon[] | null
  /** Wild Pokémon carry your trainer ID until caught; a trainer's don't. Null if unknown. */
  kind: 'wild' | 'trainer' | null
  /** Where the battle takes place (a met-location ID): Gen 4 once learned (see location.ts), Gen 5 from the battle setup */
  location: number | null
}

/** Progress learning where the game keeps a battle's location */
export interface LocationLearning {
  /** Catches it has learned from */
  catches: number
  /** Candidate fields left (1 once it has settled) */
  fields: number
  /** Whether the map header table was found in RAM */
  mapTable: boolean | null
}

interface LearnedFields { fields: LocationField[]; catches: number }

/** Persists what was learned about the location field between sessions */
export interface Learned extends LearnedFields {
  /** The same for HeartGold / SoulSilver (`fields` is for the other Gen 4 games) */
  johto?: LearnedFields
  /** Black / White: each zone's place, from the game file, and where in a battle's settings the zone may be, by the catches so far */
  zones?: { places: number[]; at: number[]; catches: number }
  /** Addresses where battles were found, newest first */
  battleArrays?: number[]
}

export interface LearnedStore {
  load(): Learned | null
  save(value: Learned): void
}

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Decodes a Party structure at `offset`, or null if it isn't one. */
export function readParty(buf: Uint8Array, offset = 0, format: PkmFormat = GEN4): DecodedMon[] | null {
  if (offset + partyBytes(format) > buf.length) return null
  if (u32(buf, offset) !== 6) return null
  const count = u32(buf, offset + 4)
  if (count < 1 || count > 6) return null
  const mons: DecodedMon[] = []
  for (let i = 0; i < count; i++) {
    const mon = decodeMon(buf, offset + 8 + i * format.partyMonSize, true, format)
    if (!mon) return null
    mons.push(mon)
  }
  return mons
}

/** Every Party structure in a RAM dump. */
export function findParties(ram: Uint8Array, baseAddress: number, format: PkmFormat = GEN4): PartyCandidate[] {
  const out: PartyCandidate[] = []
  for (let o = 0; o + partyBytes(format) <= ram.length; o += 4) {
    if (ram[o] !== 6 || ram[o + 1] || ram[o + 2] || ram[o + 3]) continue  // fast reject
    const mons = readParty(ram, o, format)
    if (mons) out.push({ address: baseAddress + o, count: mons.length, species: mons.map((m) => m.species), pids: mons.map((m) => m.pid) })
  }
  return out
}

/**
 * A just-caught Pokémon in the PC: a valid stored Pokémon with one of these
 * personality values that isn't inside a party (the battle keeps party
 * copies of the wild Pokémon too) and has catch data filled in.
 */
export function findInPc(ram: Uint8Array, pids: Set<number>, format: PkmFormat = GEN4): DecodedMon | null {
  const inParty: [number, number][] = findParties(ram, 0, format).map((p) => [p.address, p.address + partyBytes(format)])
  for (let o = 0; o + 136 <= ram.length; o += 4) {
    if (!pids.has(u32(ram, o))) continue
    if (inParty.some(([a, b]) => o >= a && o < b)) continue
    const mon = decodeMon(ram, o, false, format)
    if (mon && mon.metLocation > 0) return mon
  }
  return null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (/no memory map|no descriptor|no data/i.test(msg)) return 'RetroArch is running, but no DS game is loaded (or the core doesn\'t expose memory). Load your game with the melonDS DS core.'
  if (err instanceof RetroArchError && /No reply/.test(msg)) return 'Can\'t reach RetroArch. Is it open, with Settings → Network → Network Commands turned on (port 55355)?'
  return msg
}

export class LiveGameService {
  private client: RetroArchClient | null = null
  private runToken = 0
  private invalidPolls = 0
  /** PIDs of the last party seen, to find it again after a reset / rescan */
  private knownPids: number[] = []
  private lastEmitted = ''
  private state: LiveState = {
    status: 'off', message: null, host: '127.0.0.1', port: 55355, version: null,
    partyAddress: null, candidates: [], party: [], updatedAt: null, battle: null, faints: [], wildEnds: [],
    locationLearning: { catches: 0, fields: DEFAULT_LOCATION_FIELDS.length, mapTable: null },
    game: null,
  }
  /** The running game's Pokémon format and battle reader (set by each full scan) */
  private format: PkmFormat = GEN4
  private battleReader: BattleReader = gen4BattleReader
  private gen5Reader = new Gen5BattleReader()
  private learnedSinnoh: LearnedFields = { fields: [...DEFAULT_LOCATION_FIELDS], catches: 0 }
  private learnedJohto: LearnedFields = { fields: [...JOHTO_LOCATION_FIELDS], catches: 0 }
  private zones: NonNullable<Learned['zones']> = { places: [], at: [], catches: 0 }
  /** The run's game file, if it's set up */
  private gameFile: string | null = null
  private mapTable: MapTable | null = null
  private mapTableSearched = false
  /** Recent battles: the opponent's Pokémon and the structures pointing to its party */
  private battleSnapshots: { pids: number[]; windows: PointerWindow[]; settings?: Uint8Array }[] = []
  /** Caught Pokémon already learned from */
  private learnedFrom = new Set<number>()
  private lastLearnNote = ''
  /** A wild battle that just ended, waiting to see whether its Pokémon was caught */
  private pendingWildEnd: (WildWait & { battle: LiveBattle; pids: number[] }) | null = null
  /** Wild battles settled as not caught whose Pokémon hadn't fainted, in case it turns up after all */
  private lateWildEnds: { key: string; pids: number[] }[] = []
  /** Pokémon currently fainted (one faint event each until healed) */
  private faintedNow = new Set<number>()
  private battleAddress: number | null = null
  private opponentPartyAddress: number | null = null
  private nextBattleScanAt = 0
  private lastBattleScan: (BattleScan & { at: number; ms: number }) | null = null
  private battleHints: number[] = []
  /** Searches started for the details of a battle found at a known spot */
  private detailSearches = 0
  /** The whole-RAM battle search in progress, if any */
  private search: Promise<boolean> | null = null
  private searchAbort: AbortController | null = null
  /** Bumped when battle tracking resets, so a search started before doesn't report a battle after */
  private battleEpoch = 0
  /** How the last battle was found, for the debug dump */
  private lastBattleFound: { how: 'hint' | 'search'; at: number } | null = null

  constructor(private readonly emit: (state: LiveState) => void, private readonly store?: LearnedStore) {
    const saved = store?.load()
    this.battleHints = (saved?.battleArrays ?? []).filter((a) => Number.isInteger(a)).slice(0, BATTLE_HINTS)
    if (saved?.fields.length) {
      this.learnedSinnoh = { fields: saved.fields, catches: saved.catches }
      this.state = { ...this.state, locationLearning: { catches: saved.catches, fields: saved.fields.length, mapTable: null } }
    }
    if (saved?.johto?.fields.length) this.learnedJohto = saved.johto
    if (saved?.zones?.places.length) this.zones = saved.zones
  }

  /** What was learned for the game running */
  private get learned(): LearnedFields { return isJohto(this.state.game) ? this.learnedJohto : this.learnedSinnoh }
  private set learned(v: LearnedFields) { if (isJohto(this.state.game)) this.learnedJohto = v; else this.learnedSinnoh = v }
  /** The highest location in the game running (Gen 4) */
  private get maxLocation(): number { return isJohto(this.state.game) ? MAX_LOCATION_JOHTO : 125 }

  getState(): LiveState { return this.state }

  private update(patch: Partial<LiveState>): void {
    this.state = { ...this.state, ...patch }
    const key = JSON.stringify(this.state)
    if (key === this.lastEmitted) return
    this.lastEmitted = key
    this.emit(this.state)
  }

  start(host = '127.0.0.1', port = 55355, gameFile?: string): void {
    this.stop()
    this.gameFile = gameFile ?? null
    this.client = new RetroArchClient(host, port)
    this.update({ status: 'connecting', message: null, host, port, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
    this.lastBattleScan = null
    void this.loop(++this.runToken)
  }

  /** Drops the faints and wild battles seen so far: the run was reset */
  forget(): void {
    this.update({ faints: [], wildEnds: [] })
  }

  stop(): void {
    this.runToken++
    this.client?.close()
    this.client = null
    this.resetBattle()
    this.update({ status: 'off', message: null, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
  }

  private resetBattle(): void {
    this.battleEpoch++
    this.searchAbort?.abort()
    this.search = null
    this.battleAddress = null
    this.opponentPartyAddress = null
    this.nextBattleScanAt = 0
    if (this.state.battle) this.update({ battle: null })
  }

  rescan(): void {
    this.knownPids = []
    this.resetBattle()
    if (this.state.status !== 'off') this.update({ partyAddress: null, candidates: [], status: 'scanning', message: null })
  }

  select(address: number): void {
    const c = this.state.candidates.find((x) => x.address === address)
    if (!c) return
    this.knownPids = c.pids
    this.invalidPolls = 0
    this.update({ partyAddress: address, status: 'tracking', message: null })
  }

  /** Text to paste into a bug report: connection details plus the raw party bytes. */
  async debugDump(): Promise<string> {
    const s = this.state
    const lines = [
      `status: ${s.status}  retroarch: ${s.version ?? '-'}  chunk: ${this.client?.chunkSize ?? '-'} × ${this.client?.parallelReads ?? '-'}`,
      `game: ${s.game ? `${s.game.name} (${s.game.code})` : 'not recognised'}  format: gen ${this.format.gen}`,
      `message: ${s.message ?? '-'}`,
      `party address: ${s.partyAddress !== null ? '0x' + s.partyAddress.toString(16) : '-'}`,
      `candidates: ${s.candidates.map((c) => `0x${c.address.toString(16)} [${c.species.join(',')}]`).join('  ') || '-'}`,
      `party: ${s.party.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} moves[${m.moves.join(',')}] met${m.metLocation} nat${m.nature} stats[${m.stats ? [m.stats.attack, m.stats.defense, m.stats.spAttack, m.stats.spDefense, m.stats.speed].join(',') : '?'}]`).join(' | ') || '-'}`,
      `battle: ${s.battle ? `0x${s.battle.arrayAddress.toString(16)} ` + s.battle.battlers.map((b) => `#${b.battler} ${b.species} lv${b.level} hp${b.hp}/${b.maxHp} st${b.status} stages[${b.statStages?.join(',') ?? '?'}] moves[${b.moves.join(',')}] pp[${b.pp.join(',')}]`).join(' | ') : '-'}`,
      `battle kind: ${s.battle?.kind ?? '-'}  location: ${s.battle?.location ?? '-'}  your OT: ${this.playerOt() ?? '-'}`,
      `map table: ${this.mapTable ? `0x${this.mapTable.address.toString(16)} × ${this.mapTable.length}, name at +${this.mapTable.labelOffset}` : this.mapTableSearched ? 'not found' : 'not searched yet'}`,
      `location learning: ${this.learned.catches} catches, ${this.learned.fields.length} fields [${this.learned.fields.slice(0, 12).join('  ')}]  ${this.lastLearnNote}`,
      `zones: ${this.zones.places.length} at [${this.zones.at.map((o) => '0x' + o.toString(16)).join(' ')}] after ${this.zones.catches} catches`,
      `last battle structures: ${this.battleSnapshots.at(-1)?.windows.map((w) => `0x${w.address.toString(16)} (${w.shape || 'no other parties'})`).join('  ') ?? '-'}`,
      `opponent party: ${s.battle?.opponentParty?.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} ot${m.otId}:${m.otSecretId} met${m.metLocation}`).join(' | ') ?? '-'}`,
    ]
    const scan = this.lastBattleScan
    if (scan) {
      lines.push(
        `last battle search: ${Math.round((Date.now() - scan.at) / 1000)}s ago, took ${scan.ms} ms, array ${scan.arrayAddress !== null ? '0x' + scan.arrayAddress.toString(16) : 'not found'}`,
        `battle spots checked each second: ${this.battleHints.map((a) => '0x' + a.toString(16)).join('  ') || '-'}  last found by: ${this.lastBattleFound ? `${this.lastBattleFound.how === 'hint' ? 'a known spot' : 'a full search'}, ${Math.round((Date.now() - this.lastBattleFound.at) / 1000)}s ago` : '-'}`,
        `other parties: ${scan.otherParties.map((c) => `0x${c.address.toString(16)} [${c.species.join(',')}] pids[${c.pids.map((p) => p.toString(16)).join(',')}]`).join('  ') || '-'}`,
        ...(scan.debug ?? []).map((d) => `battle search: ${d}`),
        ...scan.hits.map((h) => `pid hit 0x${h.address.toString(16)} ${h.side} ${h.pid.toString(16)} (from -0xc0):\n${h.context.replace(/(.{96})/g, '$1\n')}`),
      )
    }
    if (this.client && s.partyAddress !== null) {
      try {
        const raw = await this.client.readMemory(s.partyAddress, partyBytes(this.format))
        lines.push('raw:', Buffer.from(raw).toString('hex').replace(/(.{96})/g, '$1\n'))
      } catch (err) {
        lines.push(`raw: (read failed: ${describeError(err)})`)
      }
    }
    return lines.join('\n')
  }

  private async loop(token: number): Promise<void> {
    while (token === this.runToken && this.client) {
      const client = this.client
      try {
        if (!this.state.version) {
          const version = await client.version()
          if (token !== this.runToken) return
          this.update({ version, status: 'scanning', message: null })
        }
        if (this.state.status === 'choose') { await sleep(POLL_MS); continue }
        if (this.state.partyAddress === null) await this.scan(client, token)
        else await this.poll(client, token)
        if (token !== this.runToken) return
        if (this.state.status === 'tracking') await this.checkBattle(client, token)
        if (token !== this.runToken) return
        if (this.state.status === 'tracking') {
          this.noteLateCatches(this.state.party.map((m) => m.pid), 'caught', null)
          if (this.pendingWildEnd) await this.resolveWildEnd(client, token)
        }
        await sleep(this.state.partyAddress === null ? RETRY_MS : POLL_MS)
      } catch (err) {
        if (token !== this.runToken) return
        const lost = err instanceof RetroArchError && /No reply/.test(err.message)
        this.update({ status: 'connecting', message: describeError(err), ...(lost ? { version: null } : {}) })
        await sleep(RETRY_MS)
      }
    }
  }

  private async scan(client: RetroArchClient, token: number): Promise<void> {
    this.update({ status: 'scanning' })
    const ram = await client.readMemory(MAIN_RAM, MAIN_RAM_SIZE)
    if (token !== this.runToken) return
    const candidates = this.useGame(ram)
    if (candidates.length === 0) {
      this.update({ candidates, message: 'No party found yet. Load your save and walk around in the game (outside a battle).' })
      return
    }
    // The same Pokémon as before (after a reset or rescan), else the only option
    const overlap = (c: PartyCandidate) => c.pids.filter((p) => this.knownPids.includes(p)).length
    const best = [...candidates].sort((a, b) => overlap(b) - overlap(a))[0]
    if (overlap(best) > 0 || candidates.length === 1) {
      this.update({ candidates })
      this.select(best.address)
    } else {
      this.update({ candidates, status: 'choose', message: 'Found more than one party in memory. Pick yours.' })
    }
  }

  /**
   * Works out the game from its header (or, failing that, from which party
   * layout turns up), switches to its format, and returns its parties.
   */
  private useGame(ram: Uint8Array): PartyCandidate[] {
    const game = detectGame(ram, MAIN_RAM)
    let format = formatFor(game)
    let candidates = findParties(ram, MAIN_RAM, format)
    if (!game) {
      // Unknown header: whichever layout finds more Pokémon (Gen 4 on a tie)
      const gen5 = findParties(ram, MAIN_RAM, GEN5)
      const mons = (c: PartyCandidate[]) => c.reduce((n, p) => n + p.count, 0)
      if (mons(gen5) > mons(candidates)) { format = GEN5; candidates = gen5 }
    }
    if (format !== this.format) {
      this.format = format
      this.resetBattle()
    }
    this.battleReader = format.gen === 5 ? this.gen5Reader : gen4BattleReader
    if (this.state.game?.code !== game?.code) {
      this.update({ game })
      this.battleSnapshots = []
      this.mapTable = null
      // (HeartGold / SoulSilver's list of maps isn't laid out as findMapTable looks for)
      this.mapTableSearched = isJohto(game)
    }
    if (isBW(game) && !this.zones.places.length && this.gameFile) {
      this.zones = { ...this.zones, places: zonePlaces(this.gameFile) ?? [] }
      if (this.zones.places.length) this.persist()
    }
    this.showLearning()
    return candidates
  }

  private async poll(client: RetroArchClient, token: number): Promise<void> {
    const address = this.state.partyAddress!
    const format = this.format
    const block = await client.readMemory(address, partyBytes(format))
    if (token !== this.runToken || this.state.partyAddress !== address || this.format !== format) return
    const party = readParty(block, 0, format)
    if (!party) {
      // Mid-write, soft reset, or the game moved its data: look again after a few misses
      if (++this.invalidPolls >= 3) this.update({ partyAddress: null, status: 'scanning', message: 'Lost track of the party; searching again…' })
      return
    }
    this.invalidPolls = 0
    this.knownPids = party.map((m) => m.pid)
    for (const m of party) if (!m.isEgg && m.hp !== undefined) this.noteHp(m.pid, m.species, m.hp, 'party')
    for (const m of party) this.learnFromCatch(m)
    this.update({ party, status: 'tracking', message: null, updatedAt: Date.now() })
  }

  /**
   * Records a faint the first time a Pokémon is seen at 0 HP. During a battle
   * the party copy isn't updated until the end, so only the party seen outside
   * a battle can show it was healed.
   */
  private noteHp(pid: number, species: number, hp: number, source: 'party' | 'battle'): void {
    if (hp > 0) {
      if (source === 'party' && !this.state.battle) this.faintedNow.delete(pid)
      return
    }
    if (this.faintedNow.has(pid)) return
    this.faintedNow.add(pid)
    const opponent = this.state.battle?.battlers.find((b) => b.side === 'opponent')
    const event: FaintEvent = { pid, species, at: Date.now(), opponentSpecies: opponent?.species ?? null }
    this.update({ faints: [...this.state.faints, event].slice(-50) })
  }

  /**
   * A wild Pokémon from a recent battle is now in the party: its met location
   * is where that battle was, so keep only the fields that held it.
   */
  private learnFromCatch(mon: DecodedMon): void {
    if (this.learnedFrom.has(mon.pid)) return
    const snap = this.battleSnapshots.find((s) => s.pids.includes(mon.pid))
    if (!snap) return
    this.learnedFrom.add(mon.pid)
    if (this.format.gen !== 4) { if (snap.settings) this.learnZone(mon, snap.settings); return }
    if (mon.metLocation < 1 || mon.metLocation > this.maxLocation) { this.lastLearnNote = `catch ${mon.species}: met location ${mon.metLocation} out of range`; return }
    const matching = fieldsMatching(snap.windows, mon.metLocation, this.mapTable, this.maxLocation)
    if (matching.length === 0) { this.lastLearnNote = `catch ${mon.species} at ${mon.metLocation}: no field matched`; return }
    const prev = this.learned.fields
    let fields = prev.length ? prev.filter((f) => fieldGives(f, snap.windows, mon.metLocation, this.mapTable, this.maxLocation)) : matching
    let catches = this.learned.catches + 1
    if (fields.length === 0) { fields = matching; catches = 1 }  // what we had was wrong: start again from this catch
    this.learned = { fields, catches }
    this.lastLearnNote = `catch ${mon.species} at ${mon.metLocation}: ${matching.length} matched, ${fields.length} left`
    this.persist()
    this.showLearning()
  }

  /** Black / White: keep the places in the battle's settings whose zone is where the Pokémon was caught */
  private learnZone(mon: DecodedMon, settings: Uint8Array): void {
    const { places, at: before, catches } = this.zones
    if (!places.length || !places.includes(mon.metLocation)) return
    const matching: number[] = []
    for (let o = 8; o + 2 <= settings.length; o += 2) if (places[settings[o] | (settings[o + 1] << 8)] === mon.metLocation) matching.push(o)
    const kept = before.filter((o) => matching.includes(o))
    this.zones = { places, ...(kept.length ? { at: kept, catches: catches + 1 } : { at: matching, catches: matching.length ? 1 : 0 }) }
    this.lastLearnNote = `catch ${mon.species} at ${mon.metLocation}: zone at ${matching.join(' ') || 'none'}`
    this.persist()
    this.showLearning()
  }

  /**
   * Where the settings have the zone in Black / White. It should be where the
   * sequels have it, which one catch confirms; anywhere else takes two.
   */
  private zoneAt(): number | null {
    const { at, catches } = this.zones
    return at.includes(ZONE_AT) ? ZONE_AT : at.length === 1 && catches > 1 ? at[0] : null
  }

  private showLearning(): void {
    const learning = isBW(this.state.game)
      ? { catches: this.zones.catches, fields: this.zoneAt() === null ? 0 : 1, mapTable: this.zones.places.length > 0 }
      : { catches: this.learned.catches, fields: this.learned.fields.length, mapTable: this.mapTable ? true : this.mapTableSearched ? false : null }
    this.update({ locationLearning: learning })
  }

  /**
   * Was the wild Pokémon caught? Look for it in the party each poll, or in the
   * PC if the party is full, until it's there or it's clear it won't be (see
   * wildEnd.ts). Meanwhile the battle's end is 'pending'.
   */
  private async resolveWildEnd(client: RetroArchClient, token: number): Promise<void> {
    const pending = this.pendingWildEnd!
    const { pids } = pending
    const now = this.state.battle
    if (now?.battlers.some((b) => b.side === 'opponent' && pids.includes(b.pid))) {
      // The same battle again: it hadn't ended
      this.pendingWildEnd = null
      this.update({ wildEnds: this.state.wildEnds.filter((e) => e.key !== pending.key) })
      return
    }
    let caught = this.state.party.find((m) => pids.includes(m.pid)) ?? null
    let mon: DecodedMon | null = null
    let settled = true
    if (!caught) {
      const step = stepWait(pending, { minPolls: 2, partyFull: this.state.party.length >= 6, movedOn: !!now })
      if (step.early) return
      settled = step.settled
      if (step.lookInPc) {
        const ram = await client.readMemory(MAIN_RAM, MAIN_RAM_SIZE)
        if (token !== this.runToken || this.pendingWildEnd !== pending) return
        mon = caught = findInPc(ram, new Set(pids), this.format)
        for (const late of this.lateWildEnds) {
          const found = findInPc(ram, new Set(late.pids), this.format)
          if (found) this.noteLateCatches([found.pid], 'caught-pc', found)
        }
      }
    }
    const foes = pending.battle.battlers.filter((b) => b.side === 'opponent')
    const shown = foes.find((b) => b.pid === caught?.pid) ?? foes[0]
    if (caught || settled) this.pendingWildEnd = null
    const outcome = mon ? 'caught-pc' : caught ? 'caught' : settled ? 'not-caught' : 'pending'
    if (outcome === 'not-caught' && !pending.fainted) this.lateWildEnds = [...this.lateWildEnds, { key: pending.key, pids }].slice(-LATE_CATCHES)
    const end: WildBattleEnd = {
      key: pending.key, at: pending.endedAt, species: shown.species, level: shown.level,
      location: pending.battle.location, outcome, mon,
    }
    this.update({ wildEnds: putEnd(this.state.wildEnds, end, 30) })
  }

  /** A wild Pokémon settled as not caught is in the party or PC after all */
  private noteLateCatches(pids: number[], outcome: 'caught' | 'caught-pc', mon: DecodedMon | null): void {
    const late = this.lateWildEnds.filter((l) => l.pids.some((p) => pids.includes(p)))
    if (!late.length) return
    this.lateWildEnds = this.lateWildEnds.filter((l) => !late.includes(l))
    this.update({ wildEnds: this.state.wildEnds.map((e) => (late.some((l) => l.key === e.key) ? { ...e, outcome, mon } : e)) })
  }

  /** Your trainer ID (id + secret id), the one most of your party carries */
  private playerOt(): string | null {
    const counts = new Map<string, number>()
    for (const m of this.state.party) {
      const k = `${m.otId}:${m.otSecretId}`
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }

  private battleKind(opponentParty: DecodedMon[] | null): LiveBattle['kind'] {
    const ot = this.playerOt()
    if (!opponentParty?.length || !ot) return null
    return opponentParty.every((m) => `${m.otId}:${m.otSecretId}` === ot) ? 'wild' : 'trainer'
  }

  private persist(): void {
    this.store?.save({ ...this.learnedSinnoh, johto: this.learnedJohto, zones: this.zones, battleArrays: this.battleHints })
  }

  /** A battle that has started where one was found before (a few small reads), if any */
  private async battleAtHint(client: RetroArchClient, token: number, playerPids: Set<number>): Promise<(BattleRead & { address: number }) | null> {
    if (!this.battleHints.length || !playerPids.size) return null
    const hints = this.battleHints
    const reader = this.battleReader
    const results = await Promise.all(hints.map((a) => reader.read((at, n) => client.readMemory(at, n), a, playerPids)))
    if (token !== this.runToken || reader !== this.battleReader) return null
    const i = results.findIndex((r) => r !== null)
    return i < 0 ? null : { ...results[i]!, address: hints[i] }
  }

  /** Gen 5: where a battle is, from its zone. The reader knows Black 2 / White 2's zones; Black / White's come from the game file */
  private readLocation({ battlers, location, settings }: BattleRead): number | null {
    if (isB2W2(this.state.game)) return location ?? null
    if (!settings || !isBW(this.state.game)) return null
    // Kept, to learn from if this Pokémon is caught
    const pids = battlers.filter((b) => b.side === 'opponent').map((b) => b.pid)
    if (!this.battleSnapshots.some((s) => s.pids.some((p) => pids.includes(p)))) this.battleSnapshots = [...this.battleSnapshots, { pids, windows: [], settings }].slice(-6)
    const at = this.zoneAt()
    return at === null ? null : this.zones.places[settings[at] | (settings[at + 1] << 8)] || null
  }

  private async checkBattle(client: RetroArchClient, token: number): Promise<void> {
    const playerPids = new Set(this.knownPids)
    const read = (at: number, n: number) => client.readMemory(at, n)

    // In a battle: follow it (and, in Gen 4, the opponent's party)
    if (this.battleAddress !== null) {
      const arrayAddress = this.battleAddress
      const reader = this.battleReader
      const res = await reader.read(read, arrayAddress, playerPids)
      if (token !== this.runToken || this.battleAddress !== arrayAddress || reader !== this.battleReader) return
      if (!res) {
        // The battle ended (Gen 4: its memory was freed and reused; Gen 5: the game cleared it)
        const ended = this.state.battle
        const foes = ended?.kind === 'wild' ? ended.battlers.filter((b) => b.side === 'opponent') : []
        if (ended && foes.length) this.pendingWildEnd = { ...startWait(foes), battle: ended, pids: foes.map((b) => b.pid) }
        this.battleAddress = null
        this.opponentPartyAddress = null
        this.detailSearches = 0
        this.nextBattleScanAt = Date.now() + BATTLE_SCAN_MIN_MS
        this.update({ battle: null })
        return
      }
      const battlers = res.battlers
      for (const b of battlers) if (playerPids.has(b.pid)) this.noteHp(b.pid, b.species, b.hp, 'battle')
      if (res.opponentParty !== undefined) {
        const opponentParty = res.opponentParty
        this.update({ battle: { arrayAddress, battlers, opponentParty, kind: res.kind ?? this.battleKind(opponentParty), location: this.readLocation(res) } })
        return
      }
      let opponentParty = this.state.battle?.opponentParty ?? null
      if (this.opponentPartyAddress !== null) {
        const party = readParty(await client.readMemory(this.opponentPartyAddress, partyBytes(this.format)), 0, this.format)
        if (token !== this.runToken) return
        opponentParty = party && party.some((m) => battlers.some((b) => b.pid === m.pid)) ? party : null
      }
      this.update({ battle: { arrayAddress, battlers, opponentParty, kind: this.battleKind(opponentParty), location: this.state.battle?.location ?? null } })
      // Found at a known spot and the search for its details missed: try again (a couple of times)
      if (this.opponentPartyAddress === null && !this.search && this.detailSearches > 0 && this.detailSearches < 3) {
        this.detailSearches++
        this.startSearch(client, token, arrayAddress)
      }
      return
    }

    // Not in a battle: search all of RAM for one every couple of seconds, in the
    // background, and meanwhile check every poll where battles were found before
    if (!this.search && Date.now() >= this.nextBattleScanAt) this.startSearch(client, token, null)
    const hit = await this.battleAtHint(client, token, playerPids)
    if (!hit || token !== this.runToken || this.battleAddress !== null) return
    this.battleAddress = hit.address
    this.opponentPartyAddress = null
    this.lastBattleFound = { how: 'hint', at: Date.now() }
    this.searchAbort?.abort()   // a search running now is for a battle we have
    if (hit.opponentParty !== undefined) {
      // Gen 5: the battle itself says everything
      this.detailSearches = 0
      this.update({ battle: { arrayAddress: hit.address, battlers: hit.battlers, opponentParty: hit.opponentParty, kind: hit.kind ?? this.battleKind(hit.opponentParty), location: this.readLocation(hit) } })
      return
    }
    // Gen 4: show it now, and fill in the opponent's team, the kind of battle
    // and where it is from a fresh search
    this.detailSearches = 1
    this.update({ battle: { arrayAddress: hit.address, battlers: hit.battlers, opponentParty: null, kind: null, location: null } })
    this.startSearch(client, token, hit.address)
  }

  /**
   * Starts a whole-RAM search in the background: for a battle (`follow` null),
   * or for the details of the one already found at `follow`. Resolves to
   * whether it found what it was looking for.
   */
  private startSearch(client: RetroArchClient, token: number, follow: number | null): Promise<boolean> {
    const epoch = this.battleEpoch
    const abort = new AbortController()
    this.searchAbort = abort
    const job = this.searchForBattle(client, token, epoch, follow, abort.signal)
      .catch(() => false)   // a failed read: the next poll reports the connection problem
      .finally(() => { if (this.search === job) this.search = null })
    this.search = job
    return job
  }

  private async searchForBattle(client: RetroArchClient, token: number, epoch: number, follow: number | null, signal: AbortSignal): Promise<boolean> {
    const playerPids = new Set(this.knownPids)
    if (!playerPids.size) return false
    const t0 = Date.now()
    const ram = await client.readMemory(MAIN_RAM, MAIN_RAM_SIZE, signal)
    // Stale: disconnected, rescanned, or the battle was found (or ended) another way meanwhile
    const stale = () => token !== this.runToken || epoch !== this.battleEpoch || this.battleAddress !== follow
    if (stale()) return false
    const ms = Date.now() - t0
    this.nextBattleScanAt = Date.now() + Math.max(BATTLE_SCAN_MIN_MS, ms)
    const format = this.format
    const parties = findParties(ram, MAIN_RAM, format)
    const scan = await this.battleReader.scan(ram, MAIN_RAM, parties, playerPids)
    if (stale() || format !== this.format) return false
    this.lastBattleScan = { ...scan, at: Date.now(), ms }
    if (scan.arrayAddress === null || (follow !== null && scan.arrayAddress !== follow)) return false
    this.battleAddress = scan.arrayAddress
    if (follow === null) this.lastBattleFound = { how: 'search', at: Date.now() }
    if (this.battleHints[0] !== scan.arrayAddress) {
      this.battleHints = [scan.arrayAddress, ...this.battleHints.filter((a) => a !== scan.arrayAddress)].slice(0, BATTLE_HINTS)
      this.persist()
    }

    if (scan.opponentParty !== undefined) {
      // Gen 5: the battle itself says who, what kind and where
      this.opponentPartyAddress = null
      const opponentParty = scan.opponentParty
      this.update({ battle: { arrayAddress: scan.arrayAddress, battlers: scan.battlers, opponentParty, kind: scan.kind ?? this.battleKind(opponentParty), location: this.readLocation(scan) } })
      return true
    }

    const opp = scan.otherParties.find((p) => p.pids.includes(scan.battlers[1].pid))
    this.opponentPartyAddress = opp?.address ?? null
    const opponentParty = opp ? readParty(ram, opp.address - MAIN_RAM, format) : null

    // Where is it? Keep the structures pointing to the opponent's party, to read
    // the location from (if learned) and to learn from if this Pokémon is caught
    if (!this.mapTableSearched) {
      this.mapTableSearched = true
      this.mapTable = findMapTable(ram, MAIN_RAM)
      this.showLearning()
    }
    const opponentPids = scan.battlers.filter((b) => b.side === 'opponent').map((b) => b.pid)
    const oppParties = scan.otherParties.filter((p) => p.pids.some((pid) => opponentPids.includes(pid))).map((p) => p.address)
    const windows = pointerWindows(ram, MAIN_RAM, oppParties, parties.map((p) => p.address))
    this.battleSnapshots = [...this.battleSnapshots, { pids: opponentPids, windows }].slice(-6)
    const location = this.learned.fields.length ? locationOf(this.learned.fields, windows, this.mapTable, this.maxLocation) : null

    // (when filling in details, the battlers read since are newer)
    const battlers = (follow !== null && this.state.battle?.battlers) || scan.battlers
    this.update({
      battle: { arrayAddress: scan.arrayAddress, battlers, opponentParty, kind: this.battleKind(opponentParty), location },
    })
    return true
  }
}
