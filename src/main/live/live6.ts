import { CitraClient, CitraError, CITRA_PORT, type CitraProcess } from './citra'
import { decodePk6, PK6_SIZE, PK6_STATS_SIZE } from './pk6'
import { gen6Game, GEN6_GAMES, type GameInfo } from './games'
import type { DecodedMon } from './pk4'
import type { FaintEvent, LiveBattle, LiveState, PartyCandidate, WildBattleEnd } from './liveGame'
import { LATE_CATCHES, putEnd, startWait, stepWait, type WildWait } from './wildEnd'
import { battleSpots, findBattle, findByEc, PUBLISHED_PARTY, searchBattle, trainerId, readBattle, readRecordRaw, stillThere, type BattleSpot, type BattleView, type Gen6Battle } from './battle6'
import { findZoneTable, isMapId, isZoneTable, MAP_ID_ADDRESSES, tableSpan, zoneLocations, ZONE_SEARCH_END, ZONE_SEARCH_START, type Gen6Learned, type Gen6LearnedStore, type Series } from './zone6'

/**
 * Live game reader for Gen 6 — X / Y / Omega Ruby / Alpha Sapphire — in
 * Citra or its successors (Lime3DS, Azahar), through the emulator's RPC
 * server (citra.ts).
 *
 * The party is six slots 484 bytes apart at a fixed address in the game's
 * heap, each the 232-byte encrypted Pokémon with its battle stats either
 * right after it (the copy PKMN-NTR reads) or 112 bytes further on (the copy
 * Citra trackers read). Both known places are tried for each game; if
 * neither holds a party (another game version, say), the heap around them is
 * searched once in a while.
 *
 * Battles are read where Citra-Tracker reads them (battle6.ts): the
 * opponent's party, who's out on each side with live HP, PP and stat stages,
 * faints as they happen, and how wild battles end (caught into the party or
 * the PC, or not).
 *
 * A wild battle's route is the map the player is on (zone6.ts): its location
 * from the game's zone data, found in memory once and remembered, or else
 * from what was caught on that map before.
 */

const POLL_MS = 1000
/** Polls after a wild battle ends before saying anything about it: one that blinked out mid-animation comes back within these */
const WILD_END_POLLS = 6
/** Polls in a row on another map that mean the player has moved on from a battle */
const MOVED_POLLS = 3
/** Between searches for a battle kept somewhere other than the known places, at least */
const BATTLE_SEARCH_GAP_MS = 3000
/** How many places found by searching are kept, per game */
const LEARNED_SPOTS = 4
/** How many finished battles' Pokémon are remembered, so what they leave in memory isn't taken for a new one */
const ENDED_BATTLES = 8
const RETRY_MS = 2000
/** Gaps between searches of the heap while no known place holds a party: doubling, from 30 s to 5 min (before a save is loaded there's nothing to find) */
const SEARCH_FIRST_GAP_MS = 30_000
const SEARCH_MAX_GAP_MS = 300_000
const SLOT_STRIDE = 0x1e4
const SLOTS = 6

interface Layout {
  address: number
  /** Where the battle stats start, from the slot's start */
  statsOffset: number
  series: 'xy' | 'oras'
  /** How it was found, for the debug dump */
  source: string
}

const KNOWN: Layout[] = [
  { address: 0x8cf727c, statsOffset: 344, series: 'oras', source: 'ORAS (Citra trackers)' },
  { address: 0x8cfb26c, statsOffset: PK6_SIZE, series: 'oras', source: 'ORAS (PKMN-NTR)' },
  { address: 0x8ce1ce8, statsOffset: 344, series: 'xy', source: 'X/Y (Citra trackers)' },
  { address: 0x8ce1cf8, statsOffset: PK6_SIZE, series: 'xy', source: 'X/Y (PKMN-NTR)' },
]
/** Where to look for the party when it isn't at a known place */
const SEARCH_START = 0x8c00000
const SEARCH_END = 0x8e00000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The game, worked out from the party when the emulator can't say: X/Y or ORAS from where it is, which one from where the Pokémon were caught */
function guessGame(series: 'xy' | 'oras', party: DecodedMon[]): GameInfo {
  const versions = series === 'xy' ? [24, 25] : [27, 26]
  const counts = versions.map((v) => party.filter((m) => m.version === v).length)
  const version = counts[1] > counts[0] ? versions[1] : versions[0]
  const low = { 24: 0x055d00, 25: 0x055e00, 26: 0x11c500, 27: 0x11c400 }[version]!
  const game = GEN6_GAMES[low]
  return { code: series === 'xy' ? 'XY' : 'ORAS', id: game.id, name: game.name, generation: 6 }
}

export class Gen6LiveService {
  private client: CitraClient | null = null
  private runToken = 0
  private invalidPolls = 0
  private lastEmitted = ''
  private layout: Layout | null = null
  /** Places found by searching the heap, offered when there's more than one */
  private found: Layout[] = []
  private knownPids: number[] = []
  private faintedNow = new Set<number>()
  private nextSearchAt = 0
  private searchGap = SEARCH_FIRST_GAP_MS
  /** The game, from the emulator's process list (null on builds that don't list them) */
  private titleGame: GameInfo | null = null
  private processList: CitraProcess[] | null = null
  private lastSearch: { at: number; ms: number; found: number } | null = null
  private battle: Gen6Battle | null = null
  private lastView: BattleView | null = null
  /** Polls in a row the battle wasn't there (it ends after two) */
  private battleMisses = 0
  /** Battles that seemed to end and then came back (shown in the debug dump) */
  private resumedBattles = 0
  /** A wild battle that ended, until it's known whether one of the wild Pokémon was caught (or the battle turns out not to have ended) */
  private pendingWildEnd: (WildWait & { battle: LiveBattle; foes: { ec: number; pid: number }[]; mapId: number | null; movedPolls: number; sizes: Gen6Battle['sizes']; seen: Gen6Battle['seen']; reads: number }) | null = null
  /** Wild battles settled as not caught whose Pokémon hadn't fainted, in case one turns up after all */
  private lateWildEnds: { key: string; foes: { ec: number; pid: number }[] }[] = []
  /** The opponents' encryption constants in the last battles that ended */
  private endedEcs: number[][] = []
  /** When to search for a battle next, and what the last search found (for the debug dump) */
  private nextBattleSearchAt = 0
  private lastBattleSearch: { at: number; ms: number; note: string } | null = null
  /** What the last look for a battle saw at each place, for the debug dump */
  private battleProbe: string[] = []
  private learned: Gen6Learned = {}
  /** The zone data's address and each zone's location, once found */
  private zoneTable: { series: Series; address: number; locations: number[] } | null = null
  /** The search for the zone data: where it's up to, and the end of the last piece read (the table may straddle two) */
  private zoneSearch: { series: Series; next: number; tail: Uint8Array; tailAt: number; skipped: number; failures: number; started: number } | null = null
  /** How the zone data was found or why it wasn't, for the debug dump */
  private zoneNote = 'not looked for yet'
  /** Where the wild battle is: the map the player was last seen on before it */
  private battleMapId: number | null = null
  /** The map the player is on, read between battles, and where it was read */
  private fieldMap: { mapId: number; address: number } | null = null
  /** What each place that may hold the map held at the last read, for the debug dump */
  private mapReads: string[] = []
  private lastLearnNote = ''
  private state: LiveState = {
    status: 'off', message: null, host: '127.0.0.1', port: CITRA_PORT, version: null,
    partyAddress: null, candidates: [], party: [], updatedAt: null, battle: null, faints: [], wildEnds: [],
    locationLearning: { catches: 0, fields: 0, mapTable: null },
    game: null,
  }

  constructor(private readonly emit: (state: LiveState) => void, private readonly store?: Gen6LearnedStore) {
    try { this.learned = store?.load() ?? {} } catch { this.learned = {} }
  }

  getState(): LiveState { return this.state }

  private update(patch: Partial<LiveState>): void {
    this.state = { ...this.state, ...patch }
    const key = JSON.stringify(this.state)
    if (key === this.lastEmitted) return
    this.lastEmitted = key
    this.emit(this.state)
  }

  start(host = '127.0.0.1', port = CITRA_PORT): void {
    this.stop()
    this.client = new CitraClient(host, port)
    this.nextSearchAt = 0
    this.searchGap = SEARCH_FIRST_GAP_MS
    this.update({ status: 'connecting', message: null, host, port, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null, game: null })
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
    this.layout = null
    this.found = []
    this.titleGame = null
    this.processList = null
    this.zoneTable = null
    this.zoneSearch = null
    this.zoneNote = 'not looked for yet'
    this.fieldMap = null
    this.mapReads = []
    this.endBattle(false)
    this.update({ status: 'off', message: null, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
  }

  rescan(): void {
    // Search for the zone data again too, if an earlier search didn't find it
    const series = this.layout?.series ?? 'oras'
    if (!this.zoneTable && (this.learned.zoneSearchedTo?.[series] ?? 0) >= ZONE_SEARCH_END) {
      this.learned = { ...this.learned, zoneSearchedTo: undefined }
      this.saveLearned()
      this.zoneSearch = null
      this.zoneNote = 'not looked for yet'
    }
    this.knownPids = []
    this.layout = null
    this.endBattle(false)
    this.found = []
    this.nextSearchAt = 0
    this.searchGap = SEARCH_FIRST_GAP_MS
    if (this.state.status !== 'off') this.update({ partyAddress: null, candidates: [], status: 'scanning', message: null })
  }

  select(address: number): void {
    const layout = [...KNOWN, ...this.found].find((l) => l.address === address)
    if (!layout) return
    this.layout = layout
    this.invalidPolls = 0
    this.update({ partyAddress: address, status: 'tracking', message: null })
  }

  async debugDump(): Promise<string> {
    const s = this.state
    const lines = [
      `status: ${s.status}  emulator: ${this.client?.label ?? '-'}  chunk: ${this.client?.protocol?.chunk ?? '-'}`,
      `game: ${s.game ? `${s.game.name} (${s.game.code})` : 'not recognised'}  from: ${this.titleGame ? 'title ID' : s.game ? 'party' : '-'}`,
      `processes: ${this.processList?.map((p) => `${p.pid} ${p.titleId.toString(16)} ${p.name}`).join('  ') ?? 'not listed'}`,
      `message: ${s.message ?? '-'}`,
      `party address: ${this.layout ? `0x${this.layout.address.toString(16)} stats +${this.layout.statsOffset} (${this.layout.source})` : '-'}`,
      `heap search: ${this.lastSearch ? `${Math.round((Date.now() - this.lastSearch.at) / 1000)}s ago, ${this.lastSearch.ms} ms, ${this.lastSearch.found} found` : 'not run'}  found: ${this.found.map((l) => `0x${l.address.toString(16)}+${l.statsOffset}`).join('  ') || '-'}`,
      `party: ${s.party.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} moves[${m.moves.join(',')}] met${m.metLocation}@${m.metLevel} ver${m.version} nat${m.nature} stats[${m.stats ? [m.stats.attack, m.stats.defense, m.stats.spAttack, m.stats.spDefense, m.stats.speed].join(',') : '?'}]`).join(' | ') || '-'}`,
    ]
    const v = this.lastView
    lines.push(
      `battle: ${this.battle ? `${this.battle.kind}${this.battle.spot.searched ? ' (found by searching)' : ''} pp@0x${this.battle.spot.pp.toString(16)} party@0x${this.battle.spot.party.toString(16)} opp@0x${this.battle.spot.opp.toString(16)} misses ${this.battleMisses}${this.battle.sizes ? `, out at once: you ${this.battle.sizes.mine}, them ${this.battle.sizes.theirs}` : ""}` : "-"}`,
      `battle look: ${this.battleProbe.join('  ') || '-'}`,
      `battle search: ${this.lastBattleSearch ? `${Math.round((Date.now() - this.lastBattleSearch.at) / 1000)}s ago, ${this.lastBattleSearch.ms} ms, ${this.lastBattleSearch.note}` : '-'}`,
      `battle resumed after seeming to end: ${this.resumedBattles}`,
      `battle activity (read ${this.battle?.reads ?? 0}): ${[...(this.battle?.seen ?? new Map())].map(([ec, x]) => `${ec.toString(16)} active@${x.active}${x.out ? ' marked' : ''} hp${x.hp} pp${x.pp}`).join('  ') || '-'}`,
      `battle out: you ${v?.players.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} st${m.status} pp[${m.pp.join(',')}] stages[${m.statStages?.join(',') ?? '?'}]`).join(' + ') || '-'}  them ${v?.opponents.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} st${m.status}`).join(' + ') || '-'}  (marked out: ${v?.records.flatMap((r, k) => (r?.out ? [`#${k}`] : [])).join(' ') || 'none'}; species out ${v?.curOppSpecies ?? '-'})`,
      `battle records: ${v?.mismatched.length ? `(species didn't match: #${v.mismatched.join(', #')}) ` : ''}${v?.records.map((r, k) => r ? `#${k} ${r.species} lv${r.level} hp${r.hp}/${r.maxHp} ab${r.ability}${r.out ? ' OUT' : ''} types${r.types.join('/')} pp[${r.pp.join(',')}/${r.maxPp.join(',')}]` : `#${k} ?`).join(' | ') ?? '-'}`,
      `battle parties: yours [${this.battle?.mine.map((m) => m ? `${m.species}` : '-').join(',') ?? '-'}] theirs [${this.battle?.theirs.map((m) => m ? `${m.species} lv${m.level} met${m.metLocation} st${m.status}` : '-').join(',') ?? '-'}]`,
      `wild ends: ${s.wildEnds.slice(-5).map((e) => `${e.species} ${e.outcome} @${e.location ?? '-'}`).join('  ') || '-'}`,
      `zone data: ${this.zoneTable ? `0x${this.zoneTable.address.toString(16)}` : '-'}  ${this.zoneNote}${this.zoneSearch ? ` (searching, at 0x${this.zoneSearch.next.toString(16)}, ${Math.round((Date.now() - this.zoneSearch.started) / 1000)}s)` : ''}`,
      `learned maps: ${Object.entries(this.learned.mapLocations?.[this.layout?.series ?? 'oras'] ?? {}).map(([m, l]) => `${m}→${l}`).join('  ') || '-'}  ${this.lastLearnNote}`,
    )
    if (this.client?.protocol && this.layout) {
      const now: string[] = []
      for (const at of MAP_ID_ADDRESSES[this.layout.series]) {
        try {
          const b = await this.client.readMemory(at, 2)
          now.push(`0x${at.toString(16)}=${b[0] | (b[1] << 8)}`)
        } catch (err) {
          now.push(`0x${at.toString(16)}=(read failed: ${describeError(err)})`)
        }
      }
      const f = this.fieldMap
      lines.push(`map: now ${now.join(' ')}  last outside a battle ${this.mapReads.join(' ') || '-'}  using ${f ? `${f.mapId} (0x${f.mapId.toString(16)}, from 0x${f.address.toString(16)}) → location ${this.locationOf(f.mapId) ?? '-'}` : '-'}  battle map ${this.battleMapId ?? '-'}`)
    }
    // No battle seen, though there may be one on screen: look for it in the whole heap
    if (this.client?.protocol && this.client.protocol.chunk >= 1024 && this.layout && !this.battle) {
      lines.push(`battle search, all of memory: ${await this.searchEverywhere(this.client).catch((err) => `failed: ${describeError(err)}`)}`)
    }
    if (this.client?.protocol && this.battle && v) {
      const read = (a: number, n: number) => this.client!.readMemory(a, n)
      for (let k = 0; k < v.records.length; k++) {
        try {
          const raw = await readRecordRaw(read, this.battle.spot, k)
          lines.push(`record #${k} from pp-300:`, Buffer.from(raw).toString('hex').replace(/(.{96})/g, '$1\n'))
        } catch (err) {
          lines.push(`record #${k}: (read failed: ${describeError(err)})`)
        }
      }
    }
    if (this.client?.protocol) {
      for (const l of this.layout ? [this.layout] : KNOWN) {
        try {
          const slot = await this.client.readMemory(l.address, PK6_SIZE)
          const stats = await this.client.readMemory(l.address + l.statsOffset, PK6_STATS_SIZE)
          lines.push(`raw 0x${l.address.toString(16)} (${l.source}): ${decodePk6(slot, 0, stats) ? 'valid' : 'not a Pokémon'}`,
            Buffer.from(slot).toString('hex').replace(/(.{96})/g, '$1\n'), `stats: ${Buffer.from(stats).toString('hex')}`)
        } catch (err) {
          lines.push(`raw 0x${l.address.toString(16)}: (read failed: ${describeError(err)})`)
        }
      }
    }
    return lines.join('\n')
  }

  /** For the debug dump: a battle anywhere in the heap, not just near the known places */
  private async searchEverywhere(client: CitraClient): Promise<string> {
    const started = Date.now()
    const piece = 0x40000
    const ram = new Uint8Array(ZONE_SEARCH_END - ZONE_SEARCH_START)
    let skipped = 0
    for (let at = 0; at < ram.length; at += piece) {
      if (Date.now() - started > 20_000) { skipped += (ram.length - at) / piece; break }
      // Memory that isn't there stays zero
      try {
        await client.readMemory(ZONE_SEARCH_START + at, 4)
        ram.set(await client.readMemory(ZONE_SEARCH_START + at, piece), at)
      } catch { skipped++ }
    }
    const all: [number, number] = [ZONE_SEARCH_START, ZONE_SEARCH_END]
    const found = await searchBattle(async (a, n) => ram.subarray(a - ZONE_SEARCH_START, a - ZONE_SEARCH_START + n),
      this.layout!.series, this.yourEcs(), new Set(), { parties: all, records: all })
    return `${Date.now() - started} ms${skipped ? `, ${skipped} of ${ram.length / piece} pieces not read` : ''}, ${found.note}`
  }

  private async loop(token: number): Promise<void> {
    while (token === this.runToken && this.client) {
      const client = this.client
      try {
        if (!client.protocol) {
          this.titleGame = null
          this.processList = null
          await client.detect(KNOWN[0].address, (list) => {
            this.processList = list
            const game = list.find((p) => gen6Game(p.titleId))
            this.titleGame = game ? gen6Game(game.titleId) : null
            return game
          })
          if (token !== this.runToken) return
          this.update({ version: client.label, status: 'scanning', message: null, ...(this.titleGame ? { game: this.titleGame } : {}) })
          if (this.processList && !this.titleGame) {
            this.update({ message: 'The game running in the emulator isn\'t Pokémon X, Y, Omega Ruby or Alpha Sapphire.' })
          }
        }
        if (this.state.status === 'choose') { await sleep(POLL_MS); continue }
        if (!this.layout) await this.find(client, token)
        else await this.poll(client, token)
        await sleep(this.layout ? POLL_MS : RETRY_MS)
      } catch (err) {
        if (token !== this.runToken) return
        // Lost the emulator (closed, or the game was switched): connect again from the start
        if (err instanceof CitraError) client.close()
        this.layout = null
        this.update({ status: 'connecting', message: describeError(err), version: null, partyAddress: null })
        await sleep(RETRY_MS)
      }
    }
  }

  /** Reads the party at `layout`: its Pokémon, stopping at the first empty slot. Null if slot 1 isn't a Pokémon. */
  private async readParty(client: CitraClient, layout: Layout): Promise<DecodedMon[] | null> {
    const party: DecodedMon[] = []
    for (let i = 0; i < SLOTS; i++) {
      const at = layout.address + i * SLOT_STRIDE
      const [slot, stats] = await Promise.all([
        client.readMemory(at, PK6_SIZE),
        client.readMemory(at + layout.statsOffset, PK6_STATS_SIZE),
      ])
      const mon = decodePk6(slot, 0, stats)
      if (!mon) break
      party.push(mon)
    }
    return party.length ? party : null
  }

  private async find(client: CitraClient, token: number): Promise<void> {
    this.update({ status: 'scanning' })
    const series = this.titleGame ? (this.titleGame.id === 'x' || this.titleGame.id === 'y' ? 'xy' : 'oras') : null
    for (const layout of KNOWN.filter((l) => !series || l.series === series)) {
      const party = await this.readParty(client, layout)
      if (token !== this.runToken) return
      if (party) return this.use(layout, party)
    }
    if (Date.now() >= this.nextSearchAt) {
      const found = await this.searchHeap(client, token, series ?? 'oras')
      if (token !== this.runToken) return
      this.nextSearchAt = Date.now() + this.searchGap
      this.searchGap = Math.min(this.searchGap * 2, SEARCH_MAX_GAP_MS)
      this.found = found.map((f) => f.layout)
      const overlap = (f: { party: DecodedMon[] }) => f.party.filter((m) => this.knownPids.includes(m.pid)).length
      const best = [...found].sort((a, b) => overlap(b) - overlap(a))[0]
      if (best && (overlap(best) > 0 || found.length === 1)) return this.use(best.layout, best.party)
      if (found.length > 1) {
        const candidates: PartyCandidate[] = found.map((f) => ({ address: f.layout.address, count: f.party.length, species: f.party.map((m) => m.species), pids: f.party.map((m) => m.pid) }))
        this.update({ candidates, status: 'choose', message: 'Found more than one party in memory. Pick yours.' })
        return
      }
    }
    if (!this.state.message?.startsWith('The game running')) {
      this.update({ message: 'No party found yet. Load your save and walk around in the game (outside a battle).' })
    }
  }

  private use(layout: Layout, party: DecodedMon[]): void {
    this.layout = layout
    this.invalidPolls = 0
    if (!this.titleGame) this.update({ game: guessGame(layout.series, party) })
    this.update({ partyAddress: layout.address, candidates: [], message: null })
    this.show(party)
  }

  /**
   * Searches the heap around the known places for a party: a valid Pokémon
   * with battle stats at either offset, whose next slot is another or empty.
   */
  private async searchHeap(client: CitraClient, token: number, series: 'xy' | 'oras'): Promise<{ layout: Layout; party: DecodedMon[] }[]> {
    const started = Date.now()
    const ram = await client.readMemory(SEARCH_START, SEARCH_END - SEARCH_START)
    if (token !== this.runToken) return []
    const out: { layout: Layout; party: DecodedMon[] }[] = []
    const end = ram.length - SLOT_STRIDE * SLOTS
    for (let o = 0; o < end; o += 4) {
      if (ram[o + 4] || ram[o + 5]) continue   // sanity word is 0
      if (out.some((f) => o >= f.layout.address - SEARCH_START && o < f.layout.address - SEARCH_START + SLOT_STRIDE * SLOTS)) continue
      for (const statsOffset of [344, PK6_SIZE]) {
        const party: DecodedMon[] = []
        for (let i = 0; i < SLOTS; i++) {
          const s = o + i * SLOT_STRIDE
          const mon = decodePk6(ram, s, ram.subarray(s + statsOffset, s + statsOffset + PK6_STATS_SIZE))
          if (!mon) break
          party.push(mon)
        }
        if (!party.length) continue
        // The slot after the last is empty, or there are six
        const after = o + party.length * SLOT_STRIDE
        if (party.length < SLOTS && ram.subarray(after, after + 8).some((b) => b !== 0)) continue
        out.push({ layout: { address: SEARCH_START + o, statsOffset, series, source: 'heap search' }, party })
        break
      }
    }
    this.lastSearch = { at: Date.now(), ms: Date.now() - started, found: out.length }
    return out
  }

  private async poll(client: CitraClient, token: number): Promise<void> {
    const layout = this.layout!
    const party = await this.readParty(client, layout)
    if (token !== this.runToken || this.layout !== layout) return
    if (!party) {
      // Mid-write, soft reset, or another save: look again after a few misses
      if (++this.invalidPolls >= 3) {
        this.layout = null
        this.update({ partyAddress: null, status: 'scanning', message: 'Lost track of the party; searching again…' })
      }
      return
    }
    this.invalidPolls = 0
    this.show(party)
    if (!this.battle) await this.readFieldMap(client)
    if (token !== this.runToken) return
    await this.checkBattle(client, token)
    if (token !== this.runToken) return
    this.noteLateCatches(this.state.party.map((m) => m.pid), 'caught', null)
    if (this.pendingWildEnd) await this.resolveWildEnd(client, token)
    if (token === this.runToken && !this.battle && !(this.pendingWildEnd && this.pendingWildEnd.polls < WILD_END_POLLS)) await this.findZones(client, token)
  }

  /** The map the player is on: from the first place that holds a map ID (kept as it was if none does) */
  private async readFieldMap(client: CitraClient): Promise<void> {
    const reads: string[] = []
    let found: { mapId: number; address: number } | null = null
    for (const address of MAP_ID_ADDRESSES[this.layout!.series]) {
      const b = await client.readMemory(address, 2)
      const v = b[0] | (b[1] << 8)
      reads.push(`0x${address.toString(16)}=${v}`)
      if (!found && isMapId(v)) found = { mapId: v, address }
    }
    this.mapReads = reads
    if (found) this.fieldMap = found
    // On another map than the battle's (every place that holds the map says so): the player has moved on
    const pending = this.pendingWildEnd
    if (pending) {
      const agreed = found && reads.every((r) => r.endsWith(`=${found!.mapId}`))
      pending.movedPolls = agreed && pending.mapId !== null && found!.mapId !== pending.mapId ? pending.movedPolls + 1 : 0
    }
  }

  /** The location of a map: from the zone data, else from what was caught there */
  private locationOf(mapId: number | null): number | null {
    if (mapId === null || !this.layout) return null
    const series = this.layout.series
    if (this.zoneTable?.series === series) {
      const loc = this.zoneTable.locations[mapId]
      if (loc) return loc
    }
    return this.learned.mapLocations?.[series]?.[mapId] ?? null
  }

  private saveLearned(): void {
    try { this.store?.save(this.learned) } catch { /* not worth failing over */ }
  }

  private noteZones(): void {
    const series = this.layout?.series
    const learned = Object.keys(series ? this.learned.mapLocations?.[series] ?? {} : {}).length
    const mapTable = this.zoneTable ? true : this.zoneSearch || !series || this.zoneNote === 'not looked for yet' ? null : false
    this.update({ locationLearning: { catches: learned, fields: 0, mapTable } })
  }

  /**
   * Finds the game's zone data, a piece of memory per poll between battles:
   * first where it was last time, then by searching the heap. Done once.
   */
  private async findZones(client: CitraClient, token: number): Promise<void> {
    const series = this.layout!.series
    if (this.zoneTable?.series === series) return
    if (this.zoneTable) this.zoneTable = null
    const span = tableSpan(series)
    if (!this.zoneSearch) {
      if (this.zoneNote !== 'not looked for yet' && this.zoneNote !== `kept place moved`) return
      const kept = this.learned.zoneTables?.[series]
      if (kept !== undefined && this.zoneNote === 'not looked for yet') {
        try {
          const table = await client.readMemory(kept, span)
          if (token !== this.runToken) return
          if (isZoneTable(table, 0, series)) {
            this.zoneTable = { series, address: kept, locations: zoneLocations(table, series) }
            this.zoneNote = 'where it was last time'
            return this.noteZones()
          }
        } catch { /* looked for below */ }
        this.zoneNote = 'kept place moved'
      }
      // Carry on from where an earlier search got to
      const from = this.learned.zoneSearchedTo?.[series] ?? ZONE_SEARCH_START
      if (from >= ZONE_SEARCH_END) {
        this.zoneNote = 'not found in an earlier search (Rescan searches again); learning maps from catches instead'
        return this.noteZones()
      }
      if (from > ZONE_SEARCH_START) this.zoneNote = `carrying on from 0x${from.toString(16)}`
      this.zoneSearch = { series, next: from, tail: new Uint8Array(0), tailAt: from, skipped: 0, failures: 0, started: Date.now() }
      this.noteZones()
    }
    const search = this.zoneSearch!
    const chunk = client.protocol?.chunk ?? 32
    const piece = Math.min(Math.max(chunk * 4096, 0x20000), 0x400000)
    const at = search.next
    const n = Math.min(piece, ZONE_SEARCH_END - at)
    // More reads in flight than usual, but no more than 256 KB of replies at once (more can overflow the socket)
    const inFlight = Math.min(32, Math.max(8, Math.floor(0x40000 / chunk)))
    let data: Uint8Array | null = null
    try {
      // A quick read first: memory that isn't there would take a while to give up on
      await client.readMemory(at, 4)
      data = await client.readMemory(at, n, inFlight)
    } catch { /* tried again below */ }
    if (token !== this.runToken || this.zoneSearch !== search) return
    if (!data && ++search.failures < 3) return   // the same piece again next time
    if (!data) search.skipped++
    search.failures = 0
    search.next = at + n
    if (data) {
      const joined = new Uint8Array(search.tail.length + data.length)
      joined.set(search.tail)
      joined.set(data, search.tail.length)
      const base = at - search.tail.length
      const found = findZoneTable(joined, base, series)
      if (found !== null) {
        const off = found - base
        this.zoneTable = { series, address: found, locations: zoneLocations(joined.subarray(off, off + span), series) }
        this.zoneSearch = null
        this.zoneNote = `found by searching (${Math.round((Date.now() - search.started) / 1000)}s)`
        this.learned = { ...this.learned, zoneTables: { ...this.learned.zoneTables, [series]: found }, zoneSearchedTo: { ...this.learned.zoneSearchedTo, [series]: undefined } }
        this.saveLearned()
        return this.noteZones()
      }
      // The next piece is joined to this one's end, so a table across the two is found
      search.tail = joined.slice(Math.max(0, joined.length - span))
    } else {
      search.tail = new Uint8Array(0)
    }
    // Where to carry on from next time (from a little back, so a table across the gap is still found)
    this.learned = { ...this.learned, zoneSearchedTo: { ...this.learned.zoneSearchedTo, [series]: search.next >= ZONE_SEARCH_END ? ZONE_SEARCH_END : Math.max(ZONE_SEARCH_START, search.next - span - 4) } }
    this.saveLearned()
    if (search.next >= ZONE_SEARCH_END) {
      this.zoneSearch = null
      this.zoneNote = `not found (searched 0x${ZONE_SEARCH_START.toString(16)}–0x${ZONE_SEARCH_END.toString(16)} in ${Math.round((Date.now() - search.started) / 1000)}s${search.skipped ? `, ${search.skipped} pieces unreadable` : ''}); learning maps from catches instead`
      this.noteZones()
    }
  }

  private yourEcs(): Set<number> {
    return new Set(this.state.party.map((m) => m.ec!).filter((ec) => ec !== undefined))
  }

  /** Your trainer ID: the one most of your party carries */
  private yourOt(): string | null {
    const counts = new Map<string, number>()
    for (const m of this.state.party) counts.set(trainerId(m), (counts.get(trainerId(m)) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }

  /**
   * Where battles may be: the published places, those moved as far as the
   * party is from its published place, and any found by searching before
   */
  private spots(): BattleSpot[] {
    const series = this.layout!.series
    const shift = this.layout!.address - PUBLISHED_PARTY[series]
    const { curOpp } = battleSpots(series)[0]
    const searched = (this.learned.battleSpots?.[series] ?? []).map((s): BattleSpot => ({ ...s, kind: 'wild', curOpp, shift: 0, searched: true }))
    return [...battleSpots(series), ...(shift ? battleSpots(series, shift) : []), ...searched]
  }

  /**
   * Searches around the known places for a battle that isn't at any of them,
   * every few seconds, and remembers where it was so the next is seen at once.
   */
  private async searchForBattle(client: CitraClient, token: number): Promise<Gen6Battle | null> {
    if (Date.now() < this.nextBattleSearchAt || !this.layout) return null
    const read = (a: number, n: number) => client.readMemory(a, n)
    const { series } = this.layout
    const started = Date.now()
    let found: Gen6Battle | null = null
    let note: string
    try {
      const search = await searchBattle(read, series, this.yourEcs(), new Set(this.endedEcs.flat()))
      if (token !== this.runToken) return null
      note = search.note
      if (search.spot) found = await findBattle(read, search.spot, this.yourEcs(), this.yourOt())
      if (token !== this.runToken) return null
    } catch (err) {
      // Some of it may not be readable; if the emulator is gone, the next poll says so
      note = `failed: ${describeError(err)}`
    }
    const ms = Date.now() - started
    this.lastBattleSearch = { at: Date.now(), ms, note }
    this.nextBattleSearchAt = Date.now() + Math.max(BATTLE_SEARCH_GAP_MS, ms * 8)
    if (found) {
      const { party, opp, pp } = found.spot
      const kept = (this.learned.battleSpots?.[series] ?? []).filter((s) => s.party !== party || s.opp !== opp || s.pp !== pp)
      this.learned = { ...this.learned, battleSpots: { ...this.learned.battleSpots, [series]: [{ party, opp, pp }, ...kept].slice(0, LEARNED_SPOTS) } }
      this.saveLearned()
    }
    return found
  }

  private async checkBattle(client: CitraClient, token: number): Promise<void> {
    const read = (a: number, n: number) => client.readMemory(a, n)
    if (this.battle) {
      if (await stillThere(read, this.battle)) {
        this.battleMisses = 0
      } else if (++this.battleMisses >= 2) {
        this.endBattle(true)
      }
      if (token !== this.runToken) return
    }
    if (!this.battle) {
      const yourEcs = this.yourEcs()
      const probe: string[] = []
      const resuming = this.pendingWildEnd && this.pendingWildEnd.polls < WILD_END_POLLS ? this.pendingWildEnd : null
      const spots = this.spots()
      for (let i = 0; i <= spots.length; i++) {
        const spot: BattleSpot | undefined = spots[i]
        let found = spot ? await findBattle(read, spot, yourEcs, this.yourOt()) : await this.searchForBattle(client, token)
        if (token !== this.runToken) return
        // Memory of a battle that's over, unless it only blinked out just now
        if (spot?.searched && found && !found.theirEcs.some((ec) => ec && resuming?.foes.some((f) => f.ec === ec)) && found.theirEcs.some((ec) => ec && this.endedEcs.some((e) => e.includes(ec)))) found = null
        if (spot) probe.push(`${spot.searched ? 'searched' : spot.kind}${spot.shift ? ` (moved ${spot.shift})` : ''} pp@0x${spot.pp.toString(16)}: ${found ? `${found.kind} battle` : 'none'}`)
        if (found) {
          // The same wild Pokémon again just after the battle seemed to end: it hadn't (its memory was briefly unreadable, mid-animation)
          const pending = this.pendingWildEnd
          if (pending && found.kind === 'wild' && found.theirEcs.some((ec) => ec && pending.foes.some((f) => f.ec === ec))) {
            this.dropPendingWildEnd()
            this.battleMapId = pending.mapId
            // Long past being sent out: keep what was counted then (a switch since mustn't count as another out)
            found.sizes = pending.sizes
            if (pending.sizes) found.foundAt = 0
            found.seen = pending.seen
            found.reads = pending.reads
            this.resumedBattles++
          }
          this.battle = found; this.battleMisses = 0; this.lastView = null; break
        }
      }
      this.battleProbe = probe
      if (!this.battle) return
    }
    if (this.battleMisses > 0) return
    const b = this.battle
    const view = await readBattle(read, b)
    if (token !== this.runToken || this.battle !== b) return
    this.lastView = view
    const { kind } = b
    const lead = b.theirs.find(Boolean)
    // Where a wild battle is: the map the player was on just before it (the overworld's memory may be reused in a battle)
    if (kind === 'wild' && this.battleMapId === null) this.battleMapId = this.fieldMap?.mapId ?? null
    const fromMap = kind === 'wild' ? this.locationOf(this.battleMapId) : null
    const location = fromMap ?? (kind === 'wild' && lead && lead.metLocation > 0 && lead.metLocation < 30000 ? lead.metLocation : null)
    const battle: LiveBattle = {
      arrayAddress: b.spot.pp,
      battlers: [...view.players, ...view.opponents],
      opponentParty: view.opponentParty,
      kind,
      location,
    }
    this.update({ battle })
    for (const { mon, hp } of view.yours) if (!mon.isEgg) this.noteHp(mon, hp, 'battle')
  }

  /** The battle is over (or tracking stopped): a wild one's outcome is worked out over the next polls */
  private endBattle(resolve: boolean): void {
    const b = this.battle
    const shown = this.state.battle
    const mapId = this.battleMapId
    this.battle = null
    this.lastView = null
    this.battleMisses = 0
    this.battleMapId = null
    if (!resolve) this.dropPendingWildEnd()
    if (b) this.endedEcs = [...this.endedEcs, b.theirEcs.filter(Boolean)].slice(-ENDED_BATTLES)
    if (resolve && b?.kind === 'wild' && shown) {
      // Every wild Pokémon in the battle: in a horde, the one caught is whichever is left
      const foes = b.theirs.filter((m): m is DecodedMon => !!m && m.ec !== undefined).map((m) => ({ ec: m.ec!, pid: m.pid }))
      const hp = new Map([...shown.battlers, ...(shown.opponentParty ?? [])].map((m) => [m.pid, m.hp]))
      if (foes.length) this.pendingWildEnd = { ...startWait(foes.map((f) => ({ pid: f.pid, hp: hp.get(f.pid) }))), battle: shown, foes, mapId, movedPolls: 0, sizes: b.sizes, seen: b.seen, reads: b.reads ?? 0 }
    }
    if (shown) this.update({ battle: null })
  }

  /** Forget the wild battle that seemed to end, and what was said about it */
  private dropPendingWildEnd(): void {
    const pending = this.pendingWildEnd
    this.pendingWildEnd = null
    if (pending && this.state.wildEnds.some((e) => e.key === pending.key)) this.update({ wildEnds: this.state.wildEnds.filter((e) => e.key !== pending.key) })
  }

  /**
   * Was one of the wild Pokémon caught? Look for them in the party each poll,
   * or in the PC if the party is full, until one is there or it's clear none
   * will be (see wildEnd.ts). Meanwhile the battle's end is 'pending'.
   */
  private async resolveWildEnd(client: CitraClient, token: number): Promise<void> {
    const pending = this.pendingWildEnd!
    const inParty = this.state.party.find((m) => pending.foes.some((f) => f.pid === m.pid)) ?? null
    let mon: DecodedMon | null = null
    let settled = true
    if (!inParty) {
      const step = stepWait(pending, {
        minPolls: WILD_END_POLLS, partyFull: this.state.party.length >= 6,
        movedOn: this.battle !== null || pending.movedPolls >= MOVED_POLLS,
      })
      if (step.early) return
      settled = step.settled
      if (step.lookInPc) {
        const ram = await client.readMemory(SEARCH_START, SEARCH_END - SEARCH_START)
        if (token !== this.runToken || this.pendingWildEnd !== pending) return
        const partyAt = this.layout ? this.layout.address : 0
        const inPc = (foes: { ec: number; pid: number }[]) => {
          for (const f of foes) {
            const found = findByEc(ram, SEARCH_START, f.ec, f.pid, [[partyAt, partyAt + SLOT_STRIDE * SLOTS]])
            if (found) return found
          }
          return null
        }
        mon = inPc(pending.foes)
        for (const late of this.lateWildEnds) {
          const found = inPc(late.foes)
          if (found) this.noteLateCatches([found.pid], 'caught-pc', found)
        }
      }
    }
    const caught = inParty ?? mon
    if (caught || settled) this.pendingWildEnd = null
    const outcome: WildBattleEnd['outcome'] = inParty ? 'caught' : mon ? 'caught-pc' : settled ? 'not-caught' : 'pending'
    if (outcome === 'not-caught' && !pending.fainted) this.lateWildEnds = [...this.lateWildEnds, { key: pending.key, foes: pending.foes }].slice(-LATE_CATCHES)
    const met = caught && caught.metLocation > 0 && caught.metLocation < 30000 ? caught.metLocation : null
    if (met !== null && pending.mapId !== null && this.layout) this.learnMap(this.layout.series, pending.mapId, met)
    // What to show: the one caught, else the one that was out (the first, for a battle with no one marked out)
    const pid = caught?.pid ?? (pending.battle.battlers.find((b) => b.side === 'opponent')?.pid ?? pending.foes[0].pid)
    const shown = pending.battle.battlers.find((b) => b.side === 'opponent' && b.pid === pid)
      ?? pending.battle.opponentParty?.find((m) => m.pid === pid)
    const end: WildBattleEnd = {
      key: pending.key, at: pending.endedAt, species: shown?.species ?? caught?.species ?? 0, level: shown?.level ?? caught?.level ?? 0,
      location: pending.battle.location ?? met, outcome, mon,
    }
    this.update({ wildEnds: putEnd(this.state.wildEnds, end, 20) })
  }

  /** A wild Pokémon settled as not caught is in the party or PC after all */
  private noteLateCatches(pids: number[], outcome: 'caught' | 'caught-pc', mon: DecodedMon | null): void {
    const late = this.lateWildEnds.filter((l) => l.foes.some((f) => pids.includes(f.pid)))
    if (!late.length) return
    this.lateWildEnds = this.lateWildEnds.filter((l) => !late.includes(l))
    this.update({ wildEnds: this.state.wildEnds.map((e) => (late.some((l) => l.key === e.key) ? { ...e, outcome, mon } : e)) })
  }

  /** A Pokémon caught on this map was met at this location: battles on the map are there from now on */
  /**
   * The player says where the wild battle going on is (its route couldn't be
   * read): battles on this map are there from now on. False when there's no
   * wild battle with a known map to learn from.
   */
  teachLocation(location: number): boolean {
    if (this.battle?.kind !== 'wild' || this.battleMapId === null || !this.layout) return false
    if (!Number.isInteger(location) || location <= 0 || location >= 30000) return false
    this.learnMap(this.layout.series, this.battleMapId, location, 'you said')
    return true
  }

  private learnMap(series: Series, mapId: number, location: number, source = 'last catch'): void {
    const fromTable = this.zoneTable?.series === series ? this.zoneTable.locations[mapId] : undefined
    this.lastLearnNote = `${source}: map ${mapId} → ${location}${fromTable !== undefined ? ` (zone data says ${fromTable})` : ''}`
    const maps = this.learned.mapLocations?.[series] ?? {}
    if (maps[mapId] === location) return
    this.learned = { ...this.learned, mapLocations: { ...this.learned.mapLocations, [series]: { ...maps, [mapId]: location } } }
    this.saveLearned()
    this.noteZones()
  }

  private show(party: DecodedMon[]): void {
    this.knownPids = party.map((m) => m.pid)
    for (const m of party) if (!m.isEgg && m.hp !== undefined) this.noteHp(m, m.hp, 'party')
    this.update({ party, status: 'tracking', message: null, updatedAt: Date.now() })
  }

  /**
   * Records a faint the first time a Pokémon is seen at 0 HP (once until it's
   * healed). The party copy isn't updated during a battle, so only the party
   * seen outside one can show it was healed.
   */
  private noteHp(mon: DecodedMon, hp: number, source: 'party' | 'battle'): void {
    if (hp > 0) {
      if (source === 'party' && !this.battle) this.faintedNow.delete(mon.pid)
      return
    }
    if (this.faintedNow.has(mon.pid)) return
    this.faintedNow.add(mon.pid)
    const opponent = this.state.battle?.battlers.find((b) => b.side === 'opponent')
    const event: FaintEvent = { pid: mon.pid, species: mon.species, at: Date.now(), opponentSpecies: opponent?.species ?? null }
    this.update({ faints: [...this.state.faints, event].slice(-50) })
  }
}
