/**
 * supabase.ts — Supabase client and collaborative-run API layer
 *
 * This file has two responsibilities:
 *
 * 1. SUPABASE CLIENT — exports `supabase` for direct Postgres queries and
 *    Realtime subscriptions used in appStore.ts.
 *
 * 2. SUPABASE API (`supabaseApi`) — a mirror of the `window.api` interface
 *    (defined in src/preload/index.ts) that routes all mutations to Supabase
 *    instead of local SQLite. The `useApi()` hook in src/renderer/src/lib/useApi.ts
 *    returns either `window.api` or `supabaseApi` based on `activeRun.collaborative`.
 *
 * Complex operations (kill, failEncounter, addSoulLink, removeSoulLink) are
 * implemented as private `_*` helpers because they involve multiple table
 * mutations that must stay in sync — the same logic that lives in db.ts for
 * local runs.
 *
 * Join code format: first 8 hex characters of the run UUID, uppercase.
 * Matching uses ilike so it's case-insensitive on lookup.
 */

import { createClient } from '@supabase/supabase-js'

// Anon key is intentionally public — Supabase RLS policies enforce row-level
// access. This key has no admin privileges.
const SUPABASE_URL = 'https://vyodmscaavjvabkzykvu.supabase.co'
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5b2Rtc2NhYXZqdmFia3p5a3Z1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzOTQ0MDAsImV4cCI6MjA4OTk3MDQwMH0.aj2LIzoVIzm4NOD-MfvftVQyk3kEiUd-45qp0oftmSY'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// ── Local mutation tracking ───────────────────────────────────────────────────
// Multi-step operations (e.g. adding a soul link to the party inserts one row per
// player) emit several Realtime events while they run. If the store refreshed on
// each of those it would briefly overwrite optimistic UI with half-applied server
// state, which shows up as flicker / "odd" syncing. The store checks
// hasPendingMutations() and defers Realtime refreshes until every in-flight
// mutation from this client has settled.

let _pendingMutations = 0
const _settledListeners = new Set<() => void>()

export function hasPendingMutations(): boolean {
  return _pendingMutations > 0
}

export function onMutationsSettled(fn: () => void): () => void {
  _settledListeners.add(fn)
  return () => { _settledListeners.delete(fn) }
}

async function tracked<T>(fn: () => Promise<T>): Promise<T> {
  _pendingMutations++
  try {
    return await fn()
  } finally {
    _pendingMutations--
    if (_pendingMutations === 0) _settledListeners.forEach((l) => l())
  }
}

// Wraps every method of every namespace whose name doesn't start with "get" so
// that it is counted as an in-flight mutation.
function trackMutations<T extends Record<string, Record<string, (...args: any[]) => Promise<any>>>>(api: T): T {
  const out: any = {}
  for (const [ns, methods] of Object.entries(api)) {
    out[ns] = {}
    for (const [name, fn] of Object.entries(methods)) {
      out[ns][name] = name.startsWith('get') ? fn : (...args: any[]) => tracked(() => fn(...args))
    }
  }
  return out
}

// Join code = first segment of the UUID (8 hex chars), displayed uppercase
export function runIdToJoinCode(runId: string): string {
  return runId.split('-')[0].toUpperCase()
}

export async function findRunByJoinCode(code: string): Promise<any | null> {
  const { data } = await supabase
    .from('runs')
    .select('*')
    .ilike('id', `${code.toLowerCase()}%`)
    .limit(1)
  if (!data?.length) return null
  const r = data[0]
  return { ...r, ruleset: typeof r.ruleset === 'string' ? JSON.parse(r.ruleset) : r.ruleset, collaborative: true }
}

// ── Private helpers for complex operations ─────────────────────────────────────

function parseCatchIds(val: any): string[] {
  return Array.isArray(val) ? val : JSON.parse(val ?? '[]')
}

function parseSnapshot(val: any): any[] {
  return Array.isArray(val) ? val : JSON.parse(val ?? '[]')
}

async function _killCatch(catchId: string, diedRoute: string) {
  const now = new Date().toISOString()
  const { data: c } = await supabase.from('catches').select('*').eq('id', catchId).single()
  if (!c) return { killed: [] }

  const { data: links } = await supabase.from('soul_links').select('*').eq('run_id', c.run_id)
  const affectedLink = (links ?? []).find((l: any) => parseCatchIds(l.catch_ids).includes(catchId))

  const toKill = new Set<string>([catchId])
  if (affectedLink) parseCatchIds(affectedLink.catch_ids).forEach((id: string) => toKill.add(id))
  const ids = [...toKill]

  // Batched: one request per table instead of three per linked Pokémon
  await supabase.from('catches').update({ status: 'dead', died_at: now, died_route: diedRoute }).in('id', ids).eq('status', 'alive')
  await Promise.all([
    supabase.from('party_slots').delete().in('catch_id', ids),
    affectedLink ? supabase.from('soul_links').update({ status: 'broken' }).eq('id', affectedLink.id) : Promise.resolve(),
  ])
  const { data: killed } = await supabase.from('catches').select('*').in('id', ids)
  return { killed: killed ?? [] }
}

async function _failEncounter(runId: string, playerId: string, routeId: string) {
  const now = new Date().toISOString()
  const { data: existing } = await supabase.from('catches').select('id').eq('run_id', runId).eq('route_id', routeId).eq('status', 'alive')
  const existingIds = (existing ?? []).map((c: any) => c.id as string)
  if (existingIds.length) {
    await Promise.all([
      supabase.from('catches').update({ status: 'failed' }).in('id', existingIds),
      supabase.from('party_slots').delete().in('catch_id', existingIds),
    ])
  }
  await supabase.from('soul_links').delete().eq('run_id', runId).eq('route_id', routeId)
  const { data } = await supabase.from('catches')
    .insert({ id: crypto.randomUUID(), run_id: runId, player_id: playerId, route_id: routeId, status: 'failed', caught_at: now })
    .select().single()
  return data
}

async function _checkAndAutoLink(runId: string, routeId: string) {
  const { data: players } = await supabase.from('players').select('id').eq('run_id', runId).order('position')
  if (!players?.length) return
  const { data: failed } = await supabase.from('catches').select('id').eq('run_id', runId).eq('route_id', routeId).eq('status', 'failed')
  if (failed?.length) return
  const { data: alive } = await supabase.from('catches').select('*').eq('run_id', runId).eq('route_id', routeId).eq('status', 'alive')
  const byPlayer = new Map<string, any>()
  for (const c of alive ?? []) { if (!byPlayer.has(c.player_id)) byPlayer.set(c.player_id, c) }
  if (byPlayer.size < players.length) return
  const catchIds = players.map((p: any) => byPlayer.get(p.id)!.id)
  const { data: existing } = await supabase.from('soul_links').select('*').eq('run_id', runId).eq('route_id', routeId).limit(1)
  // Same naming as dbCheckAndAutoLink: the link takes the first nickname given to one
  // of its catches (unless it has one), and catches without a nickname take the link's
  const members = players.map((p: any) => byPlayer.get(p.id)!)
  const named = members.filter((c: any) => c.nickname).sort((a: any, b: any) => (a.caught_at ?? '').localeCompare(b.caught_at ?? ''))
  const nickname: string | null = existing?.[0]?.nickname || named[0]?.nickname || null
  const unnamed = members.filter((c: any) => !c.nickname).map((c: any) => c.id)
  if (nickname && unnamed.length) await supabase.from('catches').update({ nickname }).in('id', unnamed)
  if (existing?.length) {
    await supabase.from('soul_links').update({ catch_ids: catchIds, status: 'active', nickname }).eq('id', existing[0].id)
  } else {
    await supabase.from('soul_links').insert({ id: crypto.randomUUID(), run_id: runId, route_id: routeId, catch_ids: catchIds, status: 'active', nickname })
  }
}

async function _addSoulLinkToParty(runId: string, catchId: string) {
  const { data: links } = await supabase.from('soul_links').select('*').eq('run_id', runId).eq('status', 'active')
  const link = (links ?? []).find((l: any) => parseCatchIds(l.catch_ids).includes(catchId))
  if (!link) return []
  const catchIds = parseCatchIds(link.catch_ids)

  // Two reads + one bulk insert, instead of 3 sequential requests per player
  const [{ data: linkCatches }, { data: slots }] = await Promise.all([
    supabase.from('catches').select('id, player_id, status').in('id', catchIds),
    supabase.from('party_slots').select('player_id, slot, catch_id').eq('run_id', runId),
  ])
  const usedByPlayer = new Map<string, Set<number>>()
  const alreadyIn = new Set<string>()
  for (const s of slots ?? []) {
    if (!usedByPlayer.has(s.player_id)) usedByPlayer.set(s.player_id, new Set())
    usedByPlayer.get(s.player_id)!.add(s.slot)
    alreadyIn.add(s.catch_id)
  }

  const rows: any[] = []
  for (const cid of catchIds) {
    const c = (linkCatches ?? []).find((x: any) => x.id === cid)
    if (!c || c.status !== 'alive' || alreadyIn.has(cid)) continue
    const used = usedByPlayer.get(c.player_id) ?? new Set<number>()
    const nextSlot = [0, 1, 2, 3, 4, 5].find((s) => !used.has(s))
    if (nextSlot === undefined) continue
    used.add(nextSlot)
    usedByPlayer.set(c.player_id, used)
    rows.push({ id: crypto.randomUUID(), run_id: runId, player_id: c.player_id, catch_id: cid, slot: nextSlot })
  }
  if (rows.length === 0) return []
  const { data: created, error } = await supabase.from('party_slots').insert(rows).select()
  if (error) console.error('Failed to add soul link to party:', error)
  return created ?? []
}

async function _removeSoulLinkFromParty(runId: string, catchId: string) {
  const [{ data: links }, { data: slots }] = await Promise.all([
    supabase.from('soul_links').select('*').eq('run_id', runId),
    supabase.from('party_slots').select('id, player_id, slot, catch_id').eq('run_id', runId),
  ])
  const link = (links ?? []).find((l: any) => parseCatchIds(l.catch_ids).includes(catchId))
  const toRemove = new Set<string>(link ? parseCatchIds(link.catch_ids) : [catchId])
  const affectedPlayerIds = new Set<string>(
    (slots ?? []).filter((s: any) => toRemove.has(s.catch_id)).map((s: any) => s.player_id as string)
  )
  await supabase.from('party_slots').delete().in('catch_id', [...toRemove])

  // Compact each affected player's remaining slots. Updates stay sequential and
  // ascending so the (run_id, player_id, slot) unique constraint never collides.
  for (const playerId of affectedPlayerIds) {
    const remaining = (slots ?? [])
      .filter((s: any) => s.player_id === playerId && !toRemove.has(s.catch_id))
      .sort((a: any, b: any) => a.slot - b.slot)
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i].slot !== i) await supabase.from('party_slots').update({ slot: i }).eq('id', remaining[i].id)
    }
  }
}

// Replaces every party slot in the run (used when loading a saved / battle party).
async function _replaceParty(runId: string, slots: { player_id: string; slot: number; catch_id: string }[]) {
  await supabase.from('party_slots').delete().eq('run_id', runId)
  if (slots.length === 0) return []
  const { data, error } = await supabase.from('party_slots')
    .insert(slots.map((s) => ({ id: crypto.randomUUID(), run_id: runId, ...s })))
    .select()
  if (error) console.error('Failed to replace party:', error)
  return data ?? []
}

// Every table with a run's progress; what refers to catches comes before them
const PROGRESS_TABLES = ['party_slots', 'soul_links', 'saved_parties', 'battle_records', 'notes', 'catches'] as const

async function _readAll(table: string, runId: string): Promise<any[]> {
  const rows: any[] = []
  for (;;) {
    const { data, error } = await supabase.from(table).select('*').eq('run_id', runId).order('id').range(rows.length, rows.length + 999)
    if (error) throw new Error(error.message)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

async function _readRun(runId: string): Promise<any> {
  const { data, error } = await supabase.from('runs').select('*').eq('id', runId).single()
  if (error) throw new Error(error.message)
  return { ...data, ruleset: typeof data.ruleset === 'string' ? JSON.parse(data.ruleset) : data.ruleset ?? {} }
}

// Same format as dbExportRun. Unlike the getByRun methods it fails if anything
// couldn't be read, as this may become the only copy.
async function _exportRun(runId: string) {
  const [run, players, party_slots, soul_links, saved_parties, battle_records, notes, catches] = await Promise.all([
    _readRun(runId), _readAll('players', runId), ...PROGRESS_TABLES.map((t) => _readAll(t, runId)),
  ])
  return {
    version: 1, exported_at: new Date().toISOString(), run, players: players.sort((a: any, b: any) => a.position - b.position), catches,
    soul_links: soul_links.map((l: any) => ({ ...l, catch_ids: parseCatchIds(l.catch_ids) })), party_slots, notes,
    battle_records: battle_records.map((b: any) => ({ ...b, party_snapshot: parseSnapshot(b.party_snapshot) })),
    saved_parties: saved_parties.map((p: any) => ({ ...p, party_snapshot: parseSnapshot(p.party_snapshot) })),
  }
}

// Mirrors dbResetRun
async function _resetRun(runId: string) {
  for (const table of PROGRESS_TABLES) {
    const { error } = await supabase.from(table).delete().eq('run_id', runId)
    if (error) throw new Error(error.message)
  }
  // Rows the server's rules don't let us delete are skipped without an error
  const left = await Promise.all(PROGRESS_TABLES.map((t) => _readAll(t, runId)))
  if (left.some((rows) => rows.length)) throw new Error('The server didn\'t remove everything.')
  // Last: the new resetAt is what tells the other players' trackers
  const { catchMeta: _, ...ruleset } = (await _readRun(runId)).ruleset
  const now = new Date().toISOString()
  const { error } = await supabase.from('runs').update({ status: 'active', ruleset: { ...ruleset, resetAt: now }, updated_at: now }).eq('id', runId)
  if (error) throw new Error(error.message)
}

// ── Public API (mirrors window.api interface) ─────────────────────────────────

export const supabaseApi = trackMutations({
  runs: {
    get: async (id: string) => {
      const { data } = await supabase.from('runs').select('*').eq('id', id).single()
      if (!data) return null
      return { ...data, ruleset: typeof data.ruleset === 'string' ? JSON.parse(data.ruleset) : data.ruleset, collaborative: true }
    },
    update: async (id: string, updates: any) => {
      const payload: any = { ...updates, updated_at: new Date().toISOString() }
      await supabase.from('runs').update(payload).eq('id', id)
    },
    reset: (id: string) => _resetRun(id),
    exportRun: async (id: string) => {
      try {
        return { success: true, data: await _exportRun(id) }
      } catch (err: any) {
        return { success: false, error: err.message }
      }
    },
  },
  players: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('players').select('*').eq('run_id', runId).order('position')
      return data ?? []
    },
    create: async (data: any) => {
      const { data: created } = await supabase.from('players').insert({ id: crypto.randomUUID(), ...data }).select().single()
      return created
    },
    update: async (id: string, updates: any) => {
      await supabase.from('players').update(updates).eq('id', id)
    },
  },
  catches: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('catches').select('*').eq('run_id', runId)
      return data ?? []
    },
    create: async (data: any) => {
      const id = crypto.randomUUID()
      const { data: created } = await supabase.from('catches').insert({
        id, caught_at: new Date().toISOString(), status: 'alive', level: 5, ...data,
      }).select().single()
      if (created) await _checkAndAutoLink(created.run_id, created.route_id)
      return created
    },
    update: async (id: string, updates: any) => {
      const { data } = await supabase.from('catches').update(updates).eq('id', id).select().single()
      return data
    },
    delete: async (id: string) => {
      await supabase.from('catches').delete().eq('id', id)
    },
    kill: (catchId: string, diedRoute: string) => _killCatch(catchId, diedRoute),
    failEncounter: (runId: string, playerId: string, routeId: string) => _failEncounter(runId, playerId, routeId),
  },
  soulLinks: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('soul_links').select('*').eq('run_id', runId)
      return (data ?? []).map((l: any) => ({ ...l, catch_ids: parseCatchIds(l.catch_ids) }))
    },
    create: async (data: any) => {
      const { data: created } = await supabase.from('soul_links').insert({
        id: crypto.randomUUID(), status: 'active', nickname: null, ...data,
      }).select().single()
      return created ? { ...created, catch_ids: parseCatchIds(created.catch_ids) } : null
    },
    update: async (id: string, updates: { catchIds?: string[]; nickname?: string | null }) => {
      const payload: any = {}
      if (updates.catchIds !== undefined) payload.catch_ids = updates.catchIds
      if (updates.nickname !== undefined) payload.nickname = updates.nickname
      const { data } = await supabase.from('soul_links').update(payload).eq('id', id).select().single()
      return data ? { ...data, catch_ids: parseCatchIds(data.catch_ids) } : null
    },
    delete: async (id: string) => { await supabase.from('soul_links').delete().eq('id', id) },
  },
  party: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('party_slots').select('*').eq('run_id', runId).order('slot')
      return data ?? []
    },
    getByPlayer: async (runId: string, playerId: string) => {
      const { data } = await supabase.from('party_slots').select('*').eq('run_id', runId).eq('player_id', playerId).order('slot')
      return data ?? []
    },
    setSlot: async (runId: string, playerId: string, slot: number, catchId: string) => {
      await supabase.from('party_slots').delete().eq('run_id', runId).eq('player_id', playerId).eq('slot', slot)
      const { data } = await supabase.from('party_slots').insert({
        id: crypto.randomUUID(), run_id: runId, player_id: playerId, catch_id: catchId, slot
      }).select().single()
      return data
    },
    clearSlot: async (runId: string, playerId: string, slot: number) => {
      await supabase.from('party_slots').delete().eq('run_id', runId).eq('player_id', playerId).eq('slot', slot)
    },
    clearAll: async (runId: string, playerId: string) => {
      await supabase.from('party_slots').delete().eq('run_id', runId).eq('player_id', playerId)
    },
    addSoulLink: (runId: string, catchId: string) => _addSoulLinkToParty(runId, catchId),
    removeSoulLink: (runId: string, catchId: string) => _removeSoulLinkFromParty(runId, catchId),
    replaceAll: (runId: string, slots: { player_id: string; slot: number; catch_id: string }[]) => _replaceParty(runId, slots),
  },
  notes: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('notes').select('*').eq('run_id', runId)
      return data ?? []
    },
    create: async (data: any) => {
      const now = new Date().toISOString()
      const { data: created } = await supabase.from('notes').insert({
        id: crypto.randomUUID(), created_at: now, updated_at: now, ...data
      }).select().single()
      return created
    },
    update: async (id: string, content: string) => {
      const { data } = await supabase.from('notes').update({ content, updated_at: new Date().toISOString() }).eq('id', id).select().single()
      return data
    },
    delete: async (id: string) => { await supabase.from('notes').delete().eq('id', id) },
  },
  battles: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('battle_records').select('*').eq('run_id', runId).order('created_at')
      return (data ?? []).map((b: any) => ({ ...b, party_snapshot: parseSnapshot(b.party_snapshot) }))
    },
    create: async (data: any) => {
      const { data: created } = await supabase.from('battle_records').insert({
        id: crypto.randomUUID(), created_at: new Date().toISOString(), outcome: 'pending', ...data
      }).select().single()
      return created ? { ...created, party_snapshot: parseSnapshot(created.party_snapshot) } : null
    },
    update: async (id: string, updates: any) => {
      const payload: any = { ...updates }
      if (updates.outcome === 'victory') payload.completed_at = new Date().toISOString()
      const { data } = await supabase.from('battle_records').update(payload).eq('id', id).select().single()
      return data ? { ...data, party_snapshot: parseSnapshot(data.party_snapshot) } : null
    },
    delete: async (id: string) => { await supabase.from('battle_records').delete().eq('id', id) },
  },
  savedParties: {
    getByRun: async (runId: string) => {
      const { data } = await supabase.from('saved_parties').select('*').eq('run_id', runId).order('created_at')
      return (data ?? []).map((sp: any) => ({ ...sp, party_snapshot: parseSnapshot(sp.party_snapshot) }))
    },
    create: async (data: any) => {
      const { data: created } = await supabase.from('saved_parties').insert({
        id: crypto.randomUUID(), created_at: new Date().toISOString(), ...data
      }).select().single()
      return created ? { ...created, party_snapshot: parseSnapshot(created.party_snapshot) } : null
    },
    delete: async (id: string) => { await supabase.from('saved_parties').delete().eq('id', id) },
  },
})
