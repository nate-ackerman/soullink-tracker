import { RetroArchClient, RetroArchError } from './retroarch'
import { decodeMon, PARTY_MON_SIZE, type DecodedMon } from './pk4'

/**
 * Live game reader (proof of concept: Pokémon Platinum in RetroArch's
 * melonDS DS core).
 *
 * Finds the player's party in DS main RAM by scanning for the game's Party
 * structure — { u32 capacity = 6; u32 count; 6 × 236-byte Pokémon } — whose
 * Pokémon pass the Gen 4 checksum. That needs no hard-coded addresses, so it
 * works whatever the region, ROM revision or randomizer. Once found, only that
 * ~1.4 KB block is read each second.
 */

const MAIN_RAM = 0x02000000
const MAIN_RAM_SIZE = 0x400000
const PARTY_BYTES = 8 + 6 * PARTY_MON_SIZE
const POLL_MS = 1000
const RETRY_MS = 2000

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
    partyAddress: null, candidates: [], party: [], updatedAt: null,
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

  start(host = '127.0.0.1', port = 55355): void {
    this.stop()
    this.client = new RetroArchClient(host, port)
    this.update({ status: 'connecting', message: null, host, port, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
    void this.loop(++this.runToken)
  }

  stop(): void {
    this.runToken++
    this.client?.close()
    this.client = null
    this.update({ status: 'off', message: null, version: null, partyAddress: null, candidates: [], party: [], updatedAt: null })
  }

  rescan(): void {
    this.knownPids = []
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
      `status: ${s.status}  retroarch: ${s.version ?? '-'}  chunk: ${this.client?.chunkSize ?? '-'}`,
      `message: ${s.message ?? '-'}`,
      `party address: ${s.partyAddress !== null ? '0x' + s.partyAddress.toString(16) : '-'}`,
      `candidates: ${s.candidates.map((c) => `0x${c.address.toString(16)} [${c.species.join(',')}]`).join('  ') || '-'}`,
      `party: ${s.party.map((m) => `${m.species} lv${m.level} hp${m.hp}/${m.maxHp} moves[${m.moves.join(',')}] met${m.metLocation}`).join(' | ') || '-'}`,
    ]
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
    this.update({ party, status: 'tracking', message: null, updatedAt: Date.now() })
  }
}
