/**
 * appStore.ts — Global Zustand store for all active-run state
 *
 * Single source of truth for the currently open run. All pages read from this
 * store rather than fetching data independently.
 *
 * API routing:
 *   Local runs   → window.api (IPC → SQLite via src/main/db.ts)
 *   Collaborative → supabaseApi (direct Supabase REST calls)
 *
 * The distinction is made at two levels:
 *   - loadRunData / refresh* actions — check activeRun.collaborative and pick
 *     the right API before fetching.
 *   - Page-level mutations (create catch, kill, etc.) — go through the useApi()
 *     hook (src/renderer/src/lib/useApi.ts) which returns the correct API object.
 *
 * Realtime:
 *   When a collaborative run is loaded, a Supabase Realtime channel is opened
 *   that listens for Postgres changes on the run's tables. Each change triggers
 *   the corresponding refresh* action so all connected clients stay in sync.
 *   The channel is torn down on run switch or close via _unsubscribe().
 *
 * Granular refresh actions (refreshCatches, refreshParty, etc.) exist so that
 * mutations can re-fetch only what changed rather than reloading the entire run.
 */

import { create } from 'zustand'
import type { Run, Player, Catch, SoulLink, PartySlot, Note, BattleRecord, SavedParty, Ruleset, CatchMeta } from '../types'
import { supabase, supabaseApi, runIdToJoinCode, findRunByJoinCode, hasPendingMutations, onMutationsSettled } from '../lib/supabase'
import type { RealtimeChannel } from '@supabase/supabase-js'

// ── Sync plumbing (kept outside the store so it never triggers re-renders) ────

type Resource = 'run' | 'catches' | 'soulLinks' | 'party' | 'notes' | 'battles' | 'savedParties'

let _realtimeChannel: RealtimeChannel | null = null
let _realtimeRunId: string | null = null
let _realtimeTimer: ReturnType<typeof setTimeout> | null = null
const _dirty = new Set<Resource>()
let _unlistenSettled: (() => void) | null = null
let _removeFocusListener: (() => void) | null = null

// Each refresh takes a ticket; only the newest ticket for a resource may write
// to the store. Without this, two overlapping refreshes (common when several
// Realtime events arrive in a burst) could resolve out of order and leave the
// UI showing the older snapshot.
const _latestTicket: Record<Resource, number> = { run: 0, catches: 0, soulLinks: 0, party: 0, notes: 0, battles: 0, savedParties: 0 }
let _loadTicket = 0

// Ruleset edits waiting to be written. Writes run one at a time, each patching a
// fresh server copy (so two players editing different fields, or different
// Pokémon's catchMeta, don't overwrite each other). Until a patch is written it
// is re-applied on top of every run refresh, so the UI never flickers back.
interface PendingPatch { runId: string; patch: (r: Ruleset) => Ruleset }
const _pendingRulesetPatches: PendingPatch[] = []
let _rulesetQueue: Promise<void> = Promise.resolve()

// Shared runs whose reset stopped partway → the backup made before it
const _partlyReset = new Map<string, string>()

function _withPendingPatches(run: Run | null): Run | null {
  const mine = run ? _pendingRulesetPatches.filter((p) => p.runId === run.id) : []
  if (!run || mine.length === 0) return run
  return { ...run, ruleset: mine.reduce((r, p) => p.patch(r), run.ruleset ?? ({} as Ruleset)) }
}

function _unsubscribe() {
  if (_realtimeChannel) {
    supabase.removeChannel(_realtimeChannel)
    _realtimeChannel = null
  }
  _realtimeRunId = null
  if (_realtimeTimer) {
    clearTimeout(_realtimeTimer)
    _realtimeTimer = null
  }
  _dirty.clear()
  _deferredSince = null
  _unlistenSettled?.()
  _unlistenSettled = null
  _removeFocusListener?.()
  _removeFocusListener = null
}

// Collect Realtime events and flush them as one batch of refreshes. A single
// user action (e.g. a kill) touches several tables and can emit a dozen events;
// this turns that into one fetch per affected table.
const MAX_DEFER_MS = 5000
let _deferredSince: number | null = null

function _scheduleRealtimeRefresh(resource: Resource | null, flush: (resources: Resource[]) => void, delay = 200) {
  if (resource) _dirty.add(resource)
  if (_realtimeTimer) clearTimeout(_realtimeTimer)
  _realtimeTimer = setTimeout(() => {
    _realtimeTimer = null
    // Our own multi-step mutation is still running — wait for it to finish so we
    // don't overwrite optimistic state with a half-applied server snapshot.
    // (onMutationsSettled re-triggers this; the re-check is a fallback in case a
    // request hangs, so remote changes are never held back for long.)
    if (hasPendingMutations()) {
      _deferredSince ??= Date.now()
      if (Date.now() - _deferredSince < MAX_DEFER_MS) {
        _scheduleRealtimeRefresh(null, flush, 500)
        return
      }
    }
    _deferredSince = null
    const resources = [..._dirty]
    _dirty.clear()
    if (resources.length) flush(resources)
  }, delay)
}

interface AppState {
  // Active run data
  activeRunId: string | null
  activeRun: Run | null
  players: Player[]
  catches: Catch[]
  soulLinks: SoulLink[]
  partySlots: PartySlot[]
  notes: Note[]
  battleRecords: BattleRecord[]
  savedParties: SavedParty[]

  // UI state
  activePlayerId: string | null
  activeRoute: string | null
  sidebarCollapsed: boolean
  levelCap: number | null

  // Actions
  setActiveRun(runId: string | null): void
  setLevelCap(cap: number | null): void
  loadRunData(runId: string): Promise<void>
  refreshRun(): Promise<void>
  refreshCatches(): Promise<void>
  refreshSoulLinks(): Promise<void>
  refreshParty(): Promise<void>
  refreshNotes(): Promise<void>
  refreshBattles(): Promise<void>
  refreshSavedParties(): Promise<void>
  refreshAll(): Promise<void>
  setActiveRoute(routeId: string | null): void
  setActivePlayerId(playerId: string | null): void
  setSidebarCollapsed(collapsed: boolean): void

  // Ruleset writes. Applied to the store at once, then written as a patch over
  // the latest server copy. Always use these rather than runs.update({ ruleset }).
  updateRuleset(patch: (r: Ruleset) => Ruleset): Promise<void>
  /** Merges `patch` into one catch's CatchMeta (null/empty values are removed). */
  updateCatchMeta(catchId: string, patch: Partial<CatchMeta>): Promise<void>

  /**
   * Empties a run, for everyone in it; its players and settings stay. Its data is
   * kept in a file on this computer first; resolves to that file's path.
   */
  resetRun(runId: string): Promise<string>

  // Optimistic mutations — update store state immediately without a network call.
  // The caller is responsible for firing the actual API mutation and reconciling via
  // the appropriate refresh* action afterwards.

  // Party mutations — mirror the DB logic in db.ts exactly.
  optimisticAddLink(link: SoulLink): void
  optimisticRemoveLink(catchId: string): void
  optimisticClearParty(): void
  optimisticSetParty(slots: { player_id: string; slot: number; catch_id: string }[]): void

  // Catch / encounter mutations.
  optimisticAddCatch(catch_: Catch): void
  optimisticUpdateCatch(id: string, updates: Partial<Catch>): void
  optimisticUpdateNickname(routeId: string, nickname: string | null): void

  // Battle record mutations.
  optimisticAddBattle(battle: BattleRecord): void
  optimisticUpdateBattle(id: string, updates: Partial<BattleRecord>): void

  // Collaborative
  createCollaborativeRun(input: { name: string; game: string; generation: number; ruleset: any; players: { name: string; color: string }[] }): Promise<string>
  convertToCollaborative(runId: string): Promise<string>
  joinRun(code: string): Promise<string>
  getJoinCode(): string | null

  // Derived helpers
  getCatchesByRoute(routeId: string): Catch[]
  getSoulLinksByRoute(routeId: string): SoulLink[]
  getPartyByPlayer(playerId: string): Catch[]
  getDeadByPlayer(playerId: string): Catch[]
}

export const useAppStore = create<AppState>((set, get) => ({
  activeRunId: null,
  activeRun: null,
  players: [],
  catches: [],
  soulLinks: [],
  partySlots: [],
  notes: [],
  battleRecords: [],
  savedParties: [],

  activePlayerId: null,
  activeRoute: null,
  sidebarCollapsed: false,
  levelCap: null,

  setActiveRun: (runId) => {
    _unsubscribe()
    set({ activeRunId: runId })
    if (runId) {
      get().loadRunData(runId)
    } else {
      set({ activeRun: null, players: [], catches: [], soulLinks: [], partySlots: [], notes: [], battleRecords: [], savedParties: [] })
    }
  },

  loadRunData: async (runId) => {
    const ticket = ++_loadTicket
    // Bump every resource ticket so in-flight refreshes from before this load are discarded
    for (const k of Object.keys(_latestTicket) as Resource[]) _latestTicket[k]++
    try {
      // Always read local stub first to detect collaborative flag
      const localRun = await window.api.runs.get(runId)
      const isCollab = !!(localRun?.collaborative)
      const api = isCollab ? supabaseApi : window.api

      // Subscribe BEFORE fetching so changes made while the initial load is in
      // flight aren't lost. Re-use the channel if it's already for this run.
      if (isCollab && _realtimeRunId !== runId) _subscribeRealtime(runId, get)
      if (!isCollab && _realtimeRunId) _unsubscribe()

      const [run, players, catches, soulLinks, partySlots, notes, battleRecords, savedParties] = await Promise.all([
        api.runs.get(runId),
        api.players.getByRun(runId),
        api.catches.getByRun(runId),
        api.soulLinks.getByRun(runId),
        api.party.getByRun(runId),
        api.notes.getByRun(runId),
        api.battles.getByRun(runId),
        api.savedParties.getByRun(runId)
      ])

      // Another load started, or the user switched runs, while we were fetching
      if (ticket !== _loadTicket || get().activeRunId !== runId) return

      set({ activeRun: _withPendingPatches(run), players, catches, soulLinks, partySlots, notes, battleRecords, savedParties })
    } catch (err) {
      console.error('Failed to load run data:', err)
    }
  },

  refreshRun: () => _refresh(get, set, 'run', (api, runId) => api.runs.get(runId), (activeRun) => ({ activeRun: _withPendingPatches(activeRun) })),
  refreshCatches: () => _refresh(get, set, 'catches', (api, runId) => api.catches.getByRun(runId), (catches) => ({ catches })),
  refreshSoulLinks: () => _refresh(get, set, 'soulLinks', (api, runId) => api.soulLinks.getByRun(runId), (soulLinks) => ({ soulLinks })),
  refreshParty: () => _refresh(get, set, 'party', (api, runId) => api.party.getByRun(runId), (partySlots) => ({ partySlots })),
  refreshNotes: () => _refresh(get, set, 'notes', (api, runId) => api.notes.getByRun(runId), (notes) => ({ notes })),
  refreshBattles: () => _refresh(get, set, 'battles', (api, runId) => api.battles.getByRun(runId), (battleRecords) => ({ battleRecords })),
  refreshSavedParties: () => _refresh(get, set, 'savedParties', (api, runId) => api.savedParties.getByRun(runId), (savedParties) => ({ savedParties })),

  refreshAll: async () => {
    const s = get()
    await Promise.all([
      s.refreshRun(), s.refreshCatches(), s.refreshSoulLinks(), s.refreshParty(),
      s.refreshNotes(), s.refreshBattles(), s.refreshSavedParties(),
    ])
  },

  setActiveRoute: (routeId) => set({ activeRoute: routeId }),
  setActivePlayerId: (playerId) => set({ activePlayerId: playerId }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setLevelCap: (cap) => set({ levelCap: cap }),

  updateRuleset: (patch) => {
    const { activeRun } = get()
    if (!activeRun) return Promise.resolve()
    const runId = activeRun.id
    const api = (activeRun.collaborative ? supabaseApi : window.api) as typeof window.api
    const pending: PendingPatch = { runId, patch }
    _pendingRulesetPatches.push(pending)
    _latestTicket.run++  // an in-flight run refresh predates this edit
    set({ activeRun: { ...activeRun, ruleset: patch(activeRun.ruleset ?? ({} as Ruleset)) } })

    const job = _rulesetQueue.then(async () => {
      try {
        const fresh = await api.runs.get(runId)
        await api.runs.update(runId, { ruleset: patch(fresh?.ruleset ?? activeRun.ruleset) } as any)
      } catch (err) {
        console.error('Failed to save run settings:', err)
      } finally {
        _pendingRulesetPatches.splice(_pendingRulesetPatches.indexOf(pending), 1)
      }
    })
    _rulesetQueue = job
    return job.then(async () => {
      // Reconcile once the last queued write has landed
      if (!_pendingRulesetPatches.some((p) => p.runId === runId) && get().activeRunId === runId) await get().refreshRun()
    })
  },

  updateCatchMeta: (catchId, patch) => get().updateRuleset((r) => {
    const all = { ...(r.catchMeta ?? {}) }
    const next: CatchMeta = { ...(all[catchId] ?? {}), ...patch }
    if (!next.evoStop) delete next.evoStop
    if (!next.moves?.length) delete next.moves
    if (Object.keys(next).length) all[catchId] = next
    else delete all[catchId]
    return { ...r, catchMeta: all }
  }),

  resetRun: (runId) => {
    // After any settings still being written, so neither undoes the other
    const job = _rulesetQueue.then(async () => {
      const collaborative = !!(await window.api.runs.get(runId))?.collaborative
      const api = (collaborative ? supabaseApi : window.api) as typeof window.api
      let saved: string
      try {
        const exported = await api.runs.exportRun(runId)
        if (!exported.success || !exported.data) throw new Error(exported.error ?? 'It couldn\'t be read.')
        saved = await window.api.runs.saveBackup(exported.data)
      } catch (err) {
        throw new Error(`The run couldn't be backed up, so it wasn't reset. (${(err as Error).message})`)
      }
      // After a try that stopped partway, the first backup is the one with everything
      const backup = _partlyReset.get(runId) ?? saved
      try {
        await api.runs.reset(runId)
      } catch (err) {
        // On this computer it's all or nothing; on the server it's one table after another
        if (collaborative) _partlyReset.set(runId, backup)
        throw new Error(collaborative
          ? `The run may be only partly reset, so try again. (${(err as Error).message}) Everything that was in it is saved at ${backup}`
          : `Nothing was removed. (${(err as Error).message})`)
      }
      _partlyReset.delete(runId)
      // The Home screen shows this computer's copy of the status
      if (collaborative) await window.api.runs.update(runId, { status: 'active' })
      return backup
    })
    _rulesetQueue = job.then(() => {}, () => {})
    return job.finally(async () => {
      if (get().activeRunId === runId) await get().loadRunData(runId)
    })
  },

  // Mirrors dbAddSoulLinkToParty: assigns each alive catch in the link to the
  // next available slot (0–5) for their player, without touching the backend.
  optimisticAddLink: (link) => {
    const { catches, partySlots, activeRun } = get()
    if (!activeRun) return
    const newSlots = [...partySlots]
    for (const catchId of link.catch_ids) {
      const c = catches.find((x) => x.id === catchId)
      if (!c || c.status !== 'alive') continue
      const used = newSlots.filter((ps) => ps.player_id === c.player_id).map((ps) => ps.slot)
      const nextSlot = [0, 1, 2, 3, 4, 5].find((s) => !used.includes(s))
      if (nextSlot === undefined) continue
      newSlots.push({ id: `optimistic-${catchId}`, run_id: activeRun.id, player_id: c.player_id, catch_id: catchId, slot: nextSlot })
    }
    _latestTicket.party++  // discard any in-flight party refresh that predates this change
    set({ partySlots: newSlots })
  },

  // Mirrors dbRemoveSoulLinkFromParty: removes all members of the link from the
  // party and compacts each affected player's remaining slots to fill from 0.
  optimisticRemoveLink: (catchId) => {
    const { soulLinks, partySlots } = get()
    const link = soulLinks.find((sl) => sl.catch_ids.includes(catchId))
    const toRemove = new Set(link ? link.catch_ids : [catchId])
    const remaining = partySlots.filter((ps) => !toRemove.has(ps.catch_id))
    // Renumber each affected player's slots starting from 0 with no gaps
    const affectedPlayers = new Set(partySlots.filter((ps) => toRemove.has(ps.catch_id)).map((ps) => ps.player_id))
    const compacted = remaining.map((ps) => {
      if (!affectedPlayers.has(ps.player_id)) return ps
      const idx = remaining.filter((r) => r.player_id === ps.player_id).sort((a, b) => a.slot - b.slot).indexOf(ps)
      return { ...ps, slot: idx }
    })
    _latestTicket.party++
    set({ partySlots: compacted })
  },

  // Immediately empties the party in the store. Caller must still fire clearAll API calls.
  optimisticClearParty: () => { _latestTicket.party++; set({ partySlots: [] }) },

  // Replaces the whole party (loading a saved / battle party). Caller fires party.replaceAll.
  optimisticSetParty: (slots) => {
    const { activeRun } = get()
    if (!activeRun) return
    _latestTicket.party++
    set({ partySlots: slots.map((s) => ({ id: `optimistic-${s.player_id}-${s.slot}`, run_id: activeRun.id, ...s })) })
  },

  // Appends a newly created catch before the server round-trip completes.
  // Use a temporary id (e.g. `optimistic-<uuid>`); refreshCatches() will replace it with the real row.
  optimisticAddCatch: (catch_) => { _latestTicket.catches++; set({ catches: [...get().catches, catch_] }) },

  // Patches a single catch in the store. Caller reconciles via refreshCatches().
  optimisticUpdateCatch: (id, updates) => {
    _latestTicket.catches++
    set({ catches: get().catches.map((c) => (c.id === id ? { ...c, ...updates } : c)) })
  },

  // Sets nickname on all non-failed catches for a route and on the matching soul link.
  // Caller reconciles via refreshCatches() + refreshSoulLinks().
  optimisticUpdateNickname: (routeId, nickname) => {
    const { catches, soulLinks } = get()
    _latestTicket.catches++
    _latestTicket.soulLinks++
    set({
      catches: catches.map((c) => (c.route_id === routeId && c.status !== 'failed' ? { ...c, nickname } : c)),
      soulLinks: soulLinks.map((sl) => (sl.route_id === routeId ? { ...sl, nickname } : sl)),
    })
  },

  // Appends a new battle record before the server round-trip completes.
  // Use a temporary id; refreshBattles() will replace it with the real row.
  optimisticAddBattle: (battle) => { _latestTicket.battles++; set({ battleRecords: [...get().battleRecords, battle] }) },

  // Patches a battle record in the store. Caller reconciles via refreshBattles().
  optimisticUpdateBattle: (id, updates) => {
    _latestTicket.battles++
    set({ battleRecords: get().battleRecords.map((b) => (b.id === id ? { ...b, ...updates } : b)) })
  },

  // ── Collaborative actions ────────────────────────────────────────────────────

  createCollaborativeRun: async ({ name, game, generation, ruleset, players }) => {
    const runId = crypto.randomUUID()
    const now = new Date().toISOString()

    // Create run in Supabase
    await supabase.from('runs').insert({ id: runId, name, game, generation, status: 'active', ruleset, created_at: now, updated_at: now })
    await supabase.from('players').insert(
      players.map((p, i) => ({ id: crypto.randomUUID(), run_id: runId, name: p.name, position: i, color: p.color }))
    )

    // Create local stub so the run appears on the Home page
    await window.api.runs.createStub({ id: runId, name, game, generation, ruleset })
    return runId
  },

  convertToCollaborative: async (runId: string) => {
    // Read all local data
    const run = await window.api.runs.get(runId)
    if (!run) throw new Error('Run not found')
    const [players, catches, soulLinks, partySlots, notes, battleRecords, savedParties] = await Promise.all([
      window.api.players.getByRun(runId),
      window.api.catches.getByRun(runId),
      window.api.soulLinks.getByRun(runId),
      window.api.party.getByRun(runId),
      window.api.notes.getByRun(runId),
      window.api.battles.getByRun(runId),
      window.api.savedParties.getByRun(runId),
    ])

    // Upload to Supabase in dependency order
    await supabase.from('runs').upsert({
      id: run.id, name: run.name, game: run.game, generation: run.generation,
      status: run.status, ruleset: run.ruleset, created_at: run.created_at, updated_at: new Date().toISOString()
    })
    // Bulk upserts: one request per table instead of one per row
    const upsertAll = async (table: string, rows: any[]) => {
      if (rows.length === 0) return
      const { error } = await supabase.from(table).upsert(rows)
      if (error) console.error(`Failed to upload ${table}:`, error)
    }
    await upsertAll('players', players.map((p) => ({ id: p.id, run_id: p.run_id, name: p.name, position: p.position, color: p.color })))
    await upsertAll('catches', catches)
    await upsertAll('soul_links', soulLinks.map((sl) => ({
      id: sl.id, run_id: sl.run_id, route_id: sl.route_id,
      catch_ids: sl.catch_ids, status: sl.status, nickname: sl.nickname ?? null
    })))
    await Promise.all([
      upsertAll('party_slots', partySlots),
      upsertAll('notes', notes),
      upsertAll('battle_records', battleRecords),
      upsertAll('saved_parties', savedParties),
    ])

    // Mark local run as collaborative and reload
    await window.api.runs.update(runId, { collaborative: true } as any)
    await get().loadRunData(runId)

    return runIdToJoinCode(runId)
  },

  joinRun: async (code: string) => {
    const run = await findRunByJoinCode(code.trim())
    if (!run) throw new Error('No run found with that code. Check for typos and try again.')
    await window.api.runs.createStub({ id: run.id, name: run.name, game: run.game, generation: run.generation, ruleset: run.ruleset })
    return run.id
  },

  getJoinCode: () => {
    const { activeRun } = get()
    if (!activeRun?.collaborative) return null
    return runIdToJoinCode(activeRun.id)
  },

  // ── Derived helpers ──────────────────────────────────────────────────────────

  getCatchesByRoute: (routeId) => get().catches.filter((c) => c.route_id === routeId),
  getSoulLinksByRoute: (routeId) => get().soulLinks.filter((sl) => sl.route_id === routeId),

  getPartyByPlayer: (playerId) => {
    const { partySlots, catches } = get()
    return partySlots
      .filter((ps) => ps.player_id === playerId)
      .sort((a, b) => a.slot - b.slot)
      .map((slot) => catches.find((c) => c.id === slot.catch_id))
      .filter((c): c is Catch => c !== undefined)
  },

  getDeadByPlayer: (playerId) => get().catches.filter((c) => c.player_id === playerId && c.status === 'dead'),
}))

// ── Store helpers ─────────────────────────────────────────────────────────────

type StoreGet = () => AppState
type StoreSet = (partial: Partial<AppState>) => void

// Shared implementation of the refresh* actions: picks the right backend,
// discards responses that are stale (superseded by a newer refresh of the same
// resource, or for a run that is no longer active).
async function _refresh<T>(
  get: StoreGet,
  set: StoreSet,
  resource: Resource,
  fetcher: (api: typeof window.api, runId: string) => Promise<T>,
  toState: (data: T) => Partial<AppState>,
): Promise<void> {
  const { activeRunId, activeRun } = get()
  if (!activeRunId) return
  const ticket = ++_latestTicket[resource]
  try {
    const api = (activeRun?.collaborative ? supabaseApi : window.api) as typeof window.api
    const data = await fetcher(api, activeRunId)
    if (ticket !== _latestTicket[resource] || get().activeRunId !== activeRunId) return
    set(toState(data))
  } catch (err) {
    console.error(`Failed to refresh ${resource}:`, err)
  }
}

function _flushResources(get: StoreGet, resources: Resource[]) {
  const s = get()
  const actions: Record<Resource, () => Promise<void>> = {
    run: s.refreshRun, catches: s.refreshCatches, soulLinks: s.refreshSoulLinks, party: s.refreshParty,
    notes: s.refreshNotes, battles: s.refreshBattles, savedParties: s.refreshSavedParties,
  }
  for (const r of resources) actions[r]()
}

function _subscribeRealtime(runId: string, get: StoreGet) {
  _unsubscribe()
  _realtimeRunId = runId
  const schedule = (r: Resource) => () => _scheduleRealtimeRefresh(r, (rs) => _flushResources(get, rs))

  let hasSubscribedOnce = false
  _realtimeChannel = supabase
    .channel(`run:${runId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'catches', filter: `run_id=eq.${runId}` }, schedule('catches'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'soul_links', filter: `run_id=eq.${runId}` }, schedule('soulLinks'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_slots', filter: `run_id=eq.${runId}` }, schedule('party'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: `run_id=eq.${runId}` }, schedule('notes'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'battle_records', filter: `run_id=eq.${runId}` }, schedule('battles'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'saved_parties', filter: `run_id=eq.${runId}` }, schedule('savedParties'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'runs', filter: `id=eq.${runId}` }, schedule('run'))
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      // A re-subscribe means the socket dropped (sleep, network blip). Events
      // sent while disconnected are gone, so pull a fresh copy of everything.
      if (hasSubscribedOnce && get().activeRunId === runId) get().refreshAll()
      hasSubscribedOnce = true
    })

  // Flush anything that was deferred while our own mutations were in flight
  _unlistenSettled = onMutationsSettled(() => {
    if (_dirty.size) _scheduleRealtimeRefresh(null, (rs) => _flushResources(get, rs), 50)
  })

  // Resync when the window regains focus (throttled) in case events were missed
  let lastFocusSync = Date.now()
  const onFocus = () => {
    if (Date.now() - lastFocusSync < 30_000) return
    lastFocusSync = Date.now()
    if (get().activeRunId === runId) get().refreshAll()
  }
  window.addEventListener('focus', onFocus)
  _removeFocusListener = () => window.removeEventListener('focus', onFocus)
}

// Someone reset the run: load everything again. Deletions on the server may not
// reach us as events of their own, but the change to the run does.
useAppStore.subscribe((s, before) => {
  if (s.activeRun && s.activeRun.id === before.activeRun?.id && s.activeRun.ruleset?.resetAt !== before.activeRun.ruleset?.resetAt) void s.refreshAll()
})
