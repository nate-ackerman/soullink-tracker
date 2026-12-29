/// <reference types="vite/client" />

import type {
  Run, Player, Catch, SoulLink, PartySlot, Note, BattleRecord, SavedParty,
  CreateRunInput, CreatePlayerInput, CreateCatchInput, CreateSoulLinkInput, CreateNoteInput
} from './types'
import type { LiveState } from './types/live'
import type { UpdateState } from './types/update'

interface API {
  runs: {
    getAll(): Promise<Run[]>
    get(id: string): Promise<Run | null>
    create(data: CreateRunInput): Promise<Run>
    createStub(data: { id: string; name: string; game: string; generation: number; ruleset: any }): Promise<Run>
    update(id: string, data: Partial<Run>): Promise<Run>
    delete(id: string): Promise<void>
    /** Empties a run: its players and settings stay */
    reset(id: string): Promise<void>
    /** Keeps a run's exported data in a file on this computer; resolves to its path */
    saveBackup(data: any): Promise<string>
    showBackup(file: string): Promise<void>
    exportRun(id: string): Promise<{ success: boolean; data?: any; error?: string }>
    importRun(data: any): Promise<{ success: boolean; run?: Run; error?: string }>
  }
  players: {
    getByRun(runId: string): Promise<Player[]>
    create(data: CreatePlayerInput): Promise<Player>
    update(id: string, data: Partial<Player>): Promise<Player>
    delete(id: string): Promise<void>
  }
  catches: {
    getByRun(runId: string): Promise<Catch[]>
    create(data: CreateCatchInput): Promise<Catch>
    update(id: string, data: Partial<Catch>): Promise<Catch>
    delete(id: string): Promise<void>
    kill(catchId: string, diedRoute: string): Promise<{ killed: Catch[] }>
    failEncounter(runId: string, playerId: string, routeId: string): Promise<Catch>
  }
  soulLinks: {
    getByRun(runId: string): Promise<SoulLink[]>
    create(data: CreateSoulLinkInput): Promise<SoulLink>
    update(id: string, data: { catchIds?: string[]; nickname?: string | null }): Promise<SoulLink>
    delete(id: string): Promise<void>
  }
  party: {
    getByRun(runId: string): Promise<PartySlot[]>
    replaceAll(runId: string, slots: { player_id: string; slot: number; catch_id: string }[]): Promise<PartySlot[]>
    getByPlayer(runId: string, playerId: string): Promise<PartySlot[]>
    setSlot(runId: string, playerId: string, slot: number, catchId: string): Promise<PartySlot>
    clearSlot(runId: string, playerId: string, slot: number): Promise<void>
    clearAll(runId: string, playerId: string): Promise<void>
    addSoulLink(runId: string, catchId: string): Promise<PartySlot[]>
    removeSoulLink(runId: string, catchId: string): Promise<void>
  }
  notes: {
    getByRun(runId: string): Promise<Note[]>
    create(data: CreateNoteInput): Promise<Note>
    update(id: string, content: string): Promise<Note>
    delete(id: string): Promise<void>
  }
  battles: {
    getByRun(runId: string): Promise<BattleRecord[]>
    create(data: { run_id: string; gym_leader_name: string; level_cap: number; party_snapshot: any }): Promise<BattleRecord>
    update(id: string, data: { outcome: string }): Promise<BattleRecord>
    delete(id: string): Promise<void>
  }
  savedParties: {
    getByRun(runId: string): Promise<SavedParty[]>
    create(data: { run_id: string; name: string; party_snapshot: any }): Promise<SavedParty>
    delete(id: string): Promise<void>
  }
  live: {
    getState(): Promise<LiveState>
    /** system: 'ds' reads RetroArch (default), '3ds' reads Citra / Azahar. gameFile: Black / White's list of places is read from it */
    start(host?: string, port?: number, system?: 'ds' | '3ds', gameFile?: string): Promise<void>
    stop(): Promise<void>
    /** Drops the faints and wild battles seen so far */
    forget(): Promise<void>
    rescan(): Promise<void>
    select(address: number): Promise<void>
    debugDump(): Promise<string>
    /** Gen 6: the wild battle going on is at this location (its route couldn't be read); remembered for its map */
    teachLocation(location: number): Promise<boolean>
    onState(fn: (state: LiveState) => void): () => void
  }
  showdown: {
    /** Uploads a team to PokéPaste; resolves to its link */
    pokepaste(paste: { title: string; paste: string; notes: string }): Promise<string>
  }
  update: {
    getState(): Promise<UpdateState>
    /** Looks for a newer release now (and downloads it if it can install it) */
    check(): Promise<UpdateState>
    /** Quits and installs the downloaded update */
    install(): Promise<void>
    /** Opens the release page in the browser */
    openPage(): Promise<void>
    onState(fn: (state: UpdateState) => void): () => void
  }
  game: {
    /** Starts the emulator with the game (RetroArch: with the core, and network commands on); rejects with a message to show */
    launch(config: { emulator: string; core?: string; game: string }): Promise<void>
    /** Usual install places that exist on this computer */
    defaults(system: 'ds' | '3ds'): Promise<{ emulator?: string; core?: string }>
    /** A file picker; null if cancelled */
    pick(kind: 'emulator' | 'core' | 'game' | 'save' | 'randomizer' | 'settings' | 'clean' | 'folder', current?: string): Promise<string | null>
    /** The game's save file as it is now (found by itself unless `save` is set) */
    saveStatus(config: { emulator: string; core?: string; game: string; save?: string }, gameId: string): Promise<SaveStatus>
    /** Closes the emulator, puts 3 × 900 Rare Candies in the save and opens the game again; rejects with a message to show */
    addCandies(config: { emulator: string; core?: string; game: string; save?: string }, gameId: string): Promise<{ backup: string }>
    /** Where Dragon Rage and Sonic Boom are in the DS game file, and what would replace them */
    scanMoves(config: { emulator: string; core?: string; game: string }): Promise<MoveScan>
    /** Replaces them in the game file, keeping the original beside it; rejects with a message to show */
    replaceMoves(config: { emulator: string; core?: string; game: string }): Promise<{ backup: string; count: number }>
    /** Where to get the randomizer, for this computer */
    randomizerDownload(): Promise<{ version: string; url: string }>
    /** Which randomizer a .jar is; null if it can't be run from here */
    randomizerKind(jar: string): Promise<'fvx' | 'zx' | null>
    /** Makes a new randomized DS or 3DS game beside the clean one, with the player's own randomizer; rejects with a message to show */
    randomize(options: { jar: string; settings: string; source: string; name?: string; folder?: string; runName: string; gameId: string; replaceMoves: boolean; newSave?: boolean; seed?: string; log: boolean; launch?: { emulator: string; core?: string; game: string } }): Promise<Randomized>
  }
}

export interface MoveChange {
  where: 'level' | 'egg' | 'trainer' | 'tm' | 'tutor'
  /** National dex number; 0 for an alternate form */
  species?: number
  level?: number
  tm?: number
  from: string
  to: string
}
export interface MoveScan { changes: MoveChange[]; notes: string[] }

export interface Randomized {
  game: string
  log: string | null
  /** For others to make the same game; null if the randomizer can't be given one */
  seed: string | null
  /** Places Dragon Rage and Sonic Boom were replaced in; null if not asked for */
  replaced: number | null
  /** 3DS: where the save all copies of the game share was moved to, if there was one */
  oldSave: string | null
  notes: string[]
}

export interface SaveStatus {
  path: string | null
  savedAt: number | null
  check: { ok: true; trainer: string; candies: number[]; full: boolean } | { ok: false; reason: string } | null
}

declare global {
  interface Window {
    api: API
    electron: any
  }
}
