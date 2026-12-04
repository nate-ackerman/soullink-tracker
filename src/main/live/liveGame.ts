import { RetroArchClient, RetroArchError } from './retroarch'
import { decodeMon, PARTY_MON_SIZE, type DecodedMon } from './pk4'
import { decodeBattleArray, scanForBattle, BATTLE_ARRAY_BYTES, type BattleMon, type BattleScan } from './battle'
import { findMapTable, pointerWindows, fieldsMatching, fieldGives, locationOf, DEFAULT_LOCATION_FIELDS, type MapTable, type PointerWindow, type LocationField } from './location'

/**
 * Live game reader (proof of concept: Pokémon Platinum in RetroArch's
 * melonDS DS core).
 *
 * Finds the player's party in DS main RAM by scanning for the game's Party
 * structure — { u32 capacity = 6; u32 count; 6 × 236-byte Pokémon } — whose
 * Pokémon pass the Gen 4 checksum. That needs no hard-coded addresses, so it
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
const PARTY_BYTES = 8 + 6 * PARTY_MON_SIZE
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
}

/** How a wild battle ended, worked out a few seconds after it did */
export interface WildBattleEnd {
  /** Unique per battle */
  key: string
  at: number
  species: number
  level: number
  /** Gen 4 location ID, if it was read */
  location: number | null
  /** 'caught' (in the party), 'caught-pc' (party was full), or 'not-caught' (fled, fainted, ran away…) */
  outcome: 'caught' | 'caught-pc' | 'not-caught'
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
  /** Where the battle takes place (Gen 4 location ID), once learned (see location.ts) */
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

/** Persists what was learned about the location field between sessions */
export interface Learned {
  fields: LocationField[]
  catches: number
  /** Addresses where battles were found, newest first */
  battleArrays?: number[]
}

export interface LearnedStore {
  load(): Learned | null
  save(value: Learned): void
}

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Decodes a Party structure at `offset`, or null if it isn't one. */
export function readParty(buf: Uint8Array, offset = 0): DecodedMon[] | null {
  if (offset + PARTY_BYTES > buf.length) return null
  if (u32(buf, offset) !== 6) return null
  const count = u32(buf, offset + 4)
  if (count < 1 || count > 6) return null
  const mons: DecodedMon[] = []
  for (let i = 0; i < count; i++) {
    const mon = decodeMon(buf, offset + 8 + i * PARTY_MON_SIZE, true)
    if (!mon) return null
    mons.push(mon)
  }
  return mons
}

/** Every Party structure in a RAM dump. */
export function findParties(ram: Uint8Array, baseAddress: number): PartyCandidate[] {
  const out: PartyCandidate[] = []
  for (let o = 0; o + PARTY_BYTES <= ram.length; o += 4) {
    if (ram[o] !== 6 || ram[o + 1] || ram[o + 2] || ram[o + 3]) continue  // fast reject
    const mons = readParty(ram, o)
    if (mons) out.push({ address: baseAddress + o, count: mons.length, species: mons.map((m) => m.species), pids: mons.map((m) => m.pid) })
  }
  return out
}

/**
 * A just-caught Pokémon in the PC: a valid stored Pokémon with one of these
 * personality values that isn't inside a party (the battle keeps party
 * copies of the wild Pokémon too) and has catch data filled in.
 */
export function findInPc(ram: Uint8Array, pids: Set<number>): DecodedMon | null {
  const inParty: [number, number][] = findParties(ram, 0).map((p) => [p.address, p.address + PARTY_BYTES])
  for (let o = 0; o + 136 <= ram.length; o += 4) {
    if (!pids.has(u32(ram, o))) continue
    if (inParty.some(([a, b]) => o >= a && o < b)) continue
    const mon = decodeMon(ram, o, false)
    if (mon && mon.metLocation > 0) return mon
  }
  return null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (/no memory map|no descriptor|no data/i.test(msg)) return 'RetroArch is running, but no DS game is loaded (or the core doesn\'t expose memory). Load Platinum with the melonDS DS core.'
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
  }
  private learned: { fields: LocationField[]; catches: number } = { fields: [...DEFAULT_LOCATION_FIELDS], catches: 0 }
  private mapTable: MapTable | null = null
  private mapTableSearched = false
  /** Recent battles: the opponent's Pokémon and the structures pointing to its party */
  private battleSnapshots: { pids: number[]; windows: PointerWindow[] }[] = []
  /** Caught Pokémon already learned from */
  private learnedFrom = new Set<number>()
  private lastLearnNote = ''
  /** A wild battle that just ended, waiting to see whether its Pokémon was caught */
  private pendingWildEnd: { battle: LiveBattle; polls: number } | null = null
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
      this.learned = { fields: saved.fields, catches: saved.catches }
      this.state = { ...this.state, locationLearning: { catches: saved.catches, fields: saved.fields.length, mapTable: null } }
    }
  }

  getState(): LiveState { return this.state }

  private update(patch: Partial<LiveState>): void {
    this.state = { ...this.state, ...patch }
    const key = JSON.stringify(this.state)
    if (key === this.lastEmitted) return
    this.lastEmitted = key
    this.emit(this.state)
  }

  start(host = '127.0.0.1', port = 55355): void {
    this.stop()
    this.client = new RetroArchClient(host, port)
    this.update({ status: 'connecting', message: null, host, port, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
    this.lastBattleScan = null
    void this.loop(++this.runToken)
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
      `message: ${s.message ?? '-'}`,
      `party address: ${s.partyAddress !== null ? '0x' + s.partyAddress.toString(16) : '-'}`,
      `candidates: ${s.candidates.map((c) => `0x${c.address.toString(16)} [${c.species.join(',')}]`).join('  ') || '-'}`,
      `party: ${s.party.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} moves[${m.moves.join(',')}] met${m.metLocation} nat${m.nature} stats[${m.stats ? [m.stats.attack, m.stats.defense, m.stats.spAttack, m.stats.spDefense, m.stats.speed].join(',') : '?'}]`).join(' | ') || '-'}`,
      `battle: ${s.battle ? `0x${s.battle.arrayAddress.toString(16)} ` + s.battle.battlers.map((b) => `#${b.battler} ${b.species} lv${b.level} hp${b.hp}/${b.maxHp} st${b.status} stages[${b.statStages?.join(',') ?? '?'}] moves[${b.moves.join(',')}] pp[${b.pp.join(',')}]`).join(' | ') : '-'}`,
      `battle kind: ${s.battle?.kind ?? '-'}  location: ${s.battle?.location ?? '-'}  your OT: ${this.playerOt() ?? '-'}`,
      `map table: ${this.mapTable ? `0x${this.mapTable.address.toString(16)} × ${this.mapTable.length}, name at +${this.mapTable.labelOffset}` : this.mapTableSearched ? 'not found' : 'not searched yet'}`,
      `location learning: ${this.learned.catches} catches, ${this.learned.fields.length} fields [${this.learned.fields.slice(0, 12).join('  ')}]  ${this.lastLearnNote}`,
      `last battle structures: ${this.battleSnapshots.at(-1)?.windows.map((w) => `0x${w.address.toString(16)} (${w.shape || 'no other parties'})`).join('  ') ?? '-'}`,
      `opponent party: ${s.battle?.opponentParty?.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} ot${m.otId}:${m.otSecretId} met${m.metLocation}`).join(' | ') ?? '-'}`,
    ]
    const scan = this.lastBattleScan
    if (scan) {
      lines.push(
        `last battle search: ${Math.round((Date.now() - scan.at) / 1000)}s ago, took ${scan.ms} ms, array ${scan.arrayAddress !== null ? '0x' + scan.arrayAddress.toString(16) : 'not found'}`,
        `battle spots checked each second: ${this.battleHints.map((a) => '0x' + a.toString(16)).join('  ') || '-'}  last found by: ${this.lastBattleFound ? `${this.lastBattleFound.how === 'hint' ? 'a known spot' : 'a full search'}, ${Math.round((Date.now() - this.lastBattleFound.at) / 1000)}s ago` : '-'}`,
        `other parties: ${scan.otherParties.map((c) => `0x${c.address.toString(16)} [${c.species.join(',')}] pids[${c.pids.map((p) => p.toString(16)).join(',')}]`).join('  ') || '-'}`,
        ...scan.hits.map((h) => `pid hit 0x${h.address.toString(16)} ${h.side} ${h.pid.toString(16)} (from -0xc0):\n${h.context.replace(/(.{96})/g, '$1\n')}`),
      )
    }
    if (this.client && s.partyAddress !== null) {
      try {
        const raw = await this.client.readMemory(s.partyAddress, PARTY_BYTES)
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
        if (this.state.status === 'tracking' && this.pendingWildEnd) await this.resolveWildEnd(client, token)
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
    const candidates = findParties(ram, MAIN_RAM)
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

  private async poll(client: RetroArchClient, token: number): Promise<void> {
    const address = this.state.partyAddress!
    const block = await client.readMemory(address, PARTY_BYTES)
    if (token !== this.runToken || this.state.partyAddress !== address) return
    const party = readParty(block)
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
    if (mon.metLocation < 1 || mon.metLocation > 125) { this.lastLearnNote = `catch ${mon.species}: met location ${mon.metLocation} out of range`; return }
    const matching = fieldsMatching(snap.windows, mon.metLocation, this.mapTable)
    if (matching.length === 0) { this.lastLearnNote = `catch ${mon.species} at ${mon.metLocation}: no field matched`; return }
    const prev = this.learned.fields
    let fields = prev.length ? prev.filter((f) => fieldGives(f, snap.windows, mon.metLocation, this.mapTable)) : matching
    let catches = this.learned.catches + 1
    if (fields.length === 0) { fields = matching; catches = 1 }  // what we had was wrong: start again from this catch
    this.learned = { fields, catches }
    this.lastLearnNote = `catch ${mon.species} at ${mon.metLocation}: ${matching.length} matched, ${fields.length} left`
    this.persist()
    this.update({ locationLearning: { ...this.state.locationLearning, catches, fields: fields.length } })
  }

  /**
   * Was the wild Pokémon caught? Give the party a couple of polls to update,
   * then look for it there, or in the PC if the party is full.
   */
  private async resolveWildEnd(client: RetroArchClient, token: number): Promise<void> {
    const pending = this.pendingWildEnd!
    if (++pending.polls < 2) return
    this.pendingWildEnd = null
    const foes = pending.battle.battlers.filter((b) => b.side === 'opponent')
    const pids = new Set(foes.map((b) => b.pid))
    let outcome: WildBattleEnd['outcome'] = 'not-caught'
    let mon: DecodedMon | null = null
    if (this.state.party.some((m) => pids.has(m.pid))) {
      outcome = 'caught'
    } else if (this.state.party.length >= 6) {
      const ram = await client.readMemory(MAIN_RAM, MAIN_RAM_SIZE)
      if (token !== this.runToken) return
      mon = findInPc(ram, pids)
      if (mon) outcome = 'caught-pc'
    }
    const first = (mon && foes.find((b) => b.pid === mon!.pid)) ?? foes[0]
    if (!first) return
    const end: WildBattleEnd = {
      key: `${first.pid.toString(16)}-${Date.now()}`,
      at: Date.now(),
      species: first.species,
      level: first.level,
      location: pending.battle.location,
      outcome,
      mon,
    }
    this.update({ wildEnds: [...this.state.wildEnds, end].slice(-30) })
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
    this.store?.save({ ...this.learned, battleArrays: this.battleHints })
  }

  /** A battle that has started where one was found before (a few small reads), if any */
  private async battleAtHint(client: RetroArchClient, token: number, playerPids: Set<number>): Promise<{ address: number; battlers: BattleMon[] } | null> {
    if (!this.battleHints.length || !playerPids.size) return null
    const hints = this.battleHints
    const bufs = await Promise.all(hints.map((a) => client.readMemory(a, BATTLE_ARRAY_BYTES)))
    if (token !== this.runToken) return null
    for (let i = 0; i < hints.length; i++) {
      const battlers = decodeBattleArray(bufs[i], 0, playerPids)
      if (battlers) return { address: hints[i], battlers }
    }
    return null
  }

  private async checkBattle(client: RetroArchClient, token: number): Promise<void> {
    const playerPids = new Set(this.knownPids)

    // In a battle: follow the battler array and the opponent's party
    if (this.battleAddress !== null) {
      const arrayAddress = this.battleAddress
      const buf = await client.readMemory(arrayAddress, BATTLE_ARRAY_BYTES)
      if (token !== this.runToken || this.battleAddress !== arrayAddress) return
      const battlers = decodeBattleArray(buf, 0, playerPids)
      if (!battlers) {
        // The battle ended (its memory was freed and reused)
        if (this.state.battle?.kind === 'wild') this.pendingWildEnd = { battle: this.state.battle, polls: 0 }
        this.battleAddress = null
        this.opponentPartyAddress = null
        this.detailSearches = 0
        this.nextBattleScanAt = Date.now() + BATTLE_SCAN_MIN_MS
        this.update({ battle: null })
        return
      }
      for (const b of battlers) if (playerPids.has(b.pid)) this.noteHp(b.pid, b.species, b.hp, 'battle')
      let opponentParty = this.state.battle?.opponentParty ?? null
      if (this.opponentPartyAddress !== null) {
        const party = readParty(await client.readMemory(this.opponentPartyAddress, PARTY_BYTES))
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
    // A battle where one was before: show it now, and fill in the opponent's
    // team, the kind of battle and where it is from a fresh search
    this.battleAddress = hit.address
    this.opponentPartyAddress = null
    this.lastBattleFound = { how: 'hint', at: Date.now() }
    this.detailSearches = 1
    this.searchAbort?.abort()   // a search running now is for a battle we have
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
    if (token !== this.runToken || epoch !== this.battleEpoch || this.battleAddress !== follow) return false
    const ms = Date.now() - t0
    this.nextBattleScanAt = Date.now() + Math.max(BATTLE_SCAN_MIN_MS, ms)
    const parties = findParties(ram, MAIN_RAM)
    const scan = scanForBattle(ram, MAIN_RAM, parties, playerPids)
    this.lastBattleScan = { ...scan, at: Date.now(), ms }
    if (scan.arrayAddress === null || (follow !== null && scan.arrayAddress !== follow)) return false
    const opp = scan.otherParties.find((p) => p.pids.includes(scan.battlers[1].pid))
    this.battleAddress = scan.arrayAddress
    if (follow === null) this.lastBattleFound = { how: 'search', at: Date.now() }
    if (this.battleHints[0] !== scan.arrayAddress) {
      this.battleHints = [scan.arrayAddress, ...this.battleHints.filter((a) => a !== scan.arrayAddress)].slice(0, BATTLE_HINTS)
      this.persist()
    }
    this.opponentPartyAddress = opp?.address ?? null
    const opponentParty = opp ? readParty(ram, opp.address - MAIN_RAM) : null

    // Where is it? Keep the structures pointing to the opponent's party, to read
    // the location from (if learned) and to learn from if this Pokémon is caught
    if (!this.mapTableSearched) {
      this.mapTableSearched = true
      this.mapTable = findMapTable(ram, MAIN_RAM)
      this.update({ locationLearning: { ...this.state.locationLearning, mapTable: !!this.mapTable } })
    }
    const opponentPids = scan.battlers.filter((b) => b.side === 'opponent').map((b) => b.pid)
    const oppParties = scan.otherParties.filter((p) => p.pids.some((pid) => opponentPids.includes(pid))).map((p) => p.address)
    const windows = pointerWindows(ram, MAIN_RAM, oppParties, parties.map((p) => p.address))
    this.battleSnapshots = [...this.battleSnapshots, { pids: opponentPids, windows }].slice(-6)
    const location = this.learned.fields.length ? locationOf(this.learned.fields, windows, this.mapTable) : null

    // (when filling in details, the battlers read since are newer)
    const battlers = (follow !== null && this.state.battle?.battlers) || scan.battlers
    this.update({
      battle: { arrayAddress: scan.arrayAddress, battlers, opponentParty, kind: this.battleKind(opponentParty), location },
    })
    return true
  }
}
