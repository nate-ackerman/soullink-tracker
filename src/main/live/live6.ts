import { CitraClient, CitraError, CITRA_PORT, type CitraProcess } from './citra'
import { decodePk6, PK6_SIZE, PK6_STATS_SIZE } from './pk6'
import { gen6Game, GEN6_GAMES, type GameInfo } from './games'
import type { DecodedMon } from './pk4'
import type { FaintEvent, LiveBattle, LiveState, PartyCandidate, WildBattleEnd } from './liveGame'
import { battleSpots, findBattle, findByEc, PUBLISHED_PARTY, readBattle, readRecordRaw, stillThere, type BattleSpot, type BattleView, type Gen6Battle } from './battle6'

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
 */

const POLL_MS = 1000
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
  private pendingWildEnd: { battle: LiveBattle; ec: number; polls: number } | null = null
  /** What the last look for a battle saw at each place, for the debug dump */
  private battleProbe: string[] = []
  private state: LiveState = {
    status: 'off', message: null, host: '127.0.0.1', port: CITRA_PORT, version: null,
    partyAddress: null, candidates: [], party: [], updatedAt: null, battle: null, faints: [], wildEnds: [],
    locationLearning: { catches: 0, fields: 0, mapTable: null },
    game: null,
  }

  constructor(private readonly emit: (state: LiveState) => void) {}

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

  stop(): void {
    this.runToken++
    this.client?.close()
    this.client = null
    this.layout = null
    this.found = []
    this.titleGame = null
    this.processList = null
    this.endBattle(false)
    this.update({ status: 'off', message: null, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
  }

  rescan(): void {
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
      `battle: ${this.battle ? `${this.battle.spot.kind} pp@0x${this.battle.spot.pp.toString(16)} party@0x${this.battle.spot.party.toString(16)} opp@0x${this.battle.spot.opp.toString(16)} misses ${this.battleMisses}` : '-'}`,
      `battle look: ${this.battleProbe.join('  ') || '-'}`,
      `battle out: you ${v?.player ? `${v.player.species} lv${v.player.level} hp${v.player.hp}/${v.player.maxHp} pp[${v.player.pp.join(',')}] stages[${v.player.statStages?.join(',') ?? '?'}]` : '-'} (${v?.activeWhy || '-'})  them ${v?.opponent ? `${v.opponent.species} lv${v.opponent.level} hp${v.opponent.hp}/${v.opponent.maxHp}` : '-'} (species out ${v?.curOppSpecies ?? '-'})`,
      `battle records: ${v?.records.map((r, k) => r ? `#${k} lv${r.level} hp${r.hp}/${r.maxHp} ab${r.ability} types${r.types.join('/')} pp[${r.pp.join(',')}/${r.maxPp.join(',')}]` : `#${k} ?`).join(' | ') ?? '-'}`,
      `battle parties: yours [${this.battle?.mine.map((m) => m ? `${m.species}` : '-').join(',') ?? '-'}] theirs [${this.battle?.theirs.map((m) => m ? `${m.species} lv${m.level} met${m.metLocation} st${m.status}` : '-').join(',') ?? '-'}]`,
      `wild ends: ${s.wildEnds.slice(-5).map((e) => `${e.species} ${e.outcome} @${e.location ?? '-'}`).join('  ') || '-'}`,
    )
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
    await this.checkBattle(client, token)
    if (token === this.runToken && this.pendingWildEnd) await this.resolveWildEnd(client, token)
  }

  /** Where battles may be: the published places, and those moved as far as the party is from its published place */
  private spots(): BattleSpot[] {
    const series = this.layout!.series
    const shift = this.layout!.address - PUBLISHED_PARTY[series]
    return [...battleSpots(series), ...(shift ? battleSpots(series, shift) : [])]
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
      const yourEcs = new Set(this.state.party.map((m) => m.ec!).filter((ec) => ec !== undefined))
      const probe: string[] = []
      for (const spot of this.spots()) {
        const found = await findBattle(read, spot, yourEcs)
        if (token !== this.runToken) return
        probe.push(`${spot.kind}${spot.shift ? ` (moved ${spot.shift})` : ''} pp@0x${spot.pp.toString(16)}: ${found ? 'battle' : 'none'}`)
        if (found) { this.battle = found; this.battleMisses = 0; this.lastView = null; break }
      }
      this.battleProbe = probe
      if (!this.battle) return
    }
    if (this.battleMisses > 0) return
    const b = this.battle
    const view = await readBattle(read, b, { signatures: this.lastView?.signatures ?? new Map(), active: this.lastView?.active ?? null })
    if (token !== this.runToken || this.battle !== b) return
    this.lastView = view
    const kind = b.spot.kind
    const lead = b.theirs.find(Boolean)
    // A wild Pokémon is made when it's met, met location and all: where the battle is
    const location = kind === 'wild' && lead && lead.metLocation > 0 && lead.metLocation < 30000 ? lead.metLocation : null
    const battle: LiveBattle = {
      arrayAddress: b.spot.pp,
      battlers: [view.player, view.opponent].filter((x): x is NonNullable<typeof x> => !!x),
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
    this.battle = null
    this.lastView = null
    this.battleMisses = 0
    if (!resolve) this.pendingWildEnd = null
    if (resolve && b?.spot.kind === 'wild' && shown) {
      const foe = b.theirs.find(Boolean)
      if (foe?.ec !== undefined) this.pendingWildEnd = { battle: shown, ec: foe.ec, polls: 0 }
    }
    if (shown) this.update({ battle: null })
  }

  /** Was the wild Pokémon caught? Look for it in the party, or in the PC if the party is full. */
  private async resolveWildEnd(client: CitraClient, token: number): Promise<void> {
    const pending = this.pendingWildEnd!
    if (++pending.polls < 2) return
    this.pendingWildEnd = null
    const foe = pending.battle.battlers.find((b) => b.side === 'opponent') ?? null
    const pid = foe?.pid ?? pending.battle.opponentParty?.[0]?.pid
    if (pid === undefined) return
    let outcome: WildBattleEnd['outcome'] = 'not-caught'
    let mon: DecodedMon | null = null
    if (this.state.party.some((m) => m.pid === pid)) {
      outcome = 'caught'
    } else if (this.state.party.length >= 6) {
      const ram = await client.readMemory(SEARCH_START, SEARCH_END - SEARCH_START)
      if (token !== this.runToken) return
      const partyAt = this.layout ? this.layout.address : 0
      mon = findByEc(ram, SEARCH_START, pending.ec, pid, [[partyAt, partyAt + SLOT_STRIDE * SLOTS]])
      if (mon) outcome = 'caught-pc'
    }
    const species = foe?.species ?? pending.battle.opponentParty?.[0]?.species ?? 0
    const end: WildBattleEnd = {
      key: `${pid.toString(16)}-${Date.now()}`, at: Date.now(), species, level: foe?.level ?? 0,
      location: pending.battle.location, outcome, mon,
    }
    this.update({ wildEnds: [...this.state.wildEnds, end].slice(-20) })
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
