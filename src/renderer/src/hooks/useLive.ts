import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/appStore'
import { statGenerationOf } from './useMoveGeneration'
import type { Catch, CatchMeta, Player, SoulLink, StatSpread } from '../types'
import { useMoveDetailsBatch, useAbilityBatch, fetchPokemon, type PokemonData } from '../api/pokeapi'
import { NATURE_NAMES } from '../data/natures'
import { STAT_KEYS, baseStats, calcStats } from '../utils/stats'
import type { LiveFaint, LiveMon, LiveState, LiveWildEnd } from '../types/live'
import type { RouteInfo } from '../data/games'
import { runRoutes, routesForLocation } from '../data/gen4Locations'
import { sameNickname } from '../utils/nicknames'
import HELD_ITEMS from '../data/heldItems.json'

// ── Opponents seen this battle ────────────────────────────────────────────────

/**
 * The opponent's Pokémon that have been out in the current battle (the rest
 * are hidden, as in the game). Noted from every state that arrives (the
 * sidebar keeps listening on every page), so switches aren't missed while
 * the Live Game page isn't open.
 */
const seen = { key: '', pids: new Set<number>() }

function noteSeen(state: LiveState | null): void {
  const battle = state?.battle
  if (!battle) return
  const key = `${battle.kind}:${battle.opponentParty?.map((m) => m.pid).join(',') ?? battle.arrayAddress}`
  if (key !== seen.key) { seen.key = key; seen.pids = new Set() }
  for (const b of battle.battlers) if (b.side === 'opponent') seen.pids.add(b.pid)
  // One that has fainted was out at some point
  for (const m of battle.opponentParty ?? []) if (m.hp === 0) seen.pids.add(m.pid)
}

/** Whether this opponent Pokémon has been out in the current battle */
export function opponentSeen(pid: number): boolean {
  return seen.pids.has(pid)
}

/** The live game state pushed from the main process. */
export function useLiveState(): LiveState | null {
  const [state, setState] = useState<LiveState | null>(null)
  useEffect(() => {
    if (!window.api?.live) return  // never break the app over the optional live reader
    let alive = true
    window.api.live.getState().then((s) => { if (alive) { noteSeen(s); setState(s) } })
    const off = window.api.live.onState((s) => { noteSeen(s); setState(s) })
    return () => { alive = false; off() }
  }, [])
  return state
}

// ── Small localStorage-backed stores (shared by the sidebar and the page) ──────

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

function useStored(key: string | null): string | null {
  return useSyncExternalStore(subscribe, () => (key ? localStorage.getItem(key) : null))
}
function setStored(key: string, value: string | null) {
  if (value === null) localStorage.removeItem(key)
  else localStorage.setItem(key, value)
  emit()
}

/** Whether the party cards show actual stats or the species' base stats (remembered on this computer) */
export function useLiveStatView(): ['actual' | 'base', (view: 'actual' | 'base') => void] {
  const view = useStored('live_stat_view') === 'base' ? 'base' : 'actual'
  return [view, (v) => setStored('live_stat_view', v === 'base' ? 'base' : null)]
}

/** Whether a Live Game page card is minimized (remembered on this computer) */
export function useLiveCollapsed(name: string): [boolean, (collapsed: boolean) => void] {
  const key = `live_collapsed_${name}`
  return [useStored(key) === '1', (collapsed) => setStored(key, collapsed ? '1' : null)]
}

/** Which of the run's players is playing on this computer. */
export function useLivePlayer(runId: string | null, players: Player[]): [Player | null, (id: string) => void] {
  const key = runId ? `live_player_${runId}` : null
  const stored = useStored(key)
  const player = players.find((p) => p.id === stored) ?? (players.length === 1 ? players[0] : null)
  return [player, (id) => key && setStored(key, id)]
}

/** Suggestions the player dismissed: "pid:<pid>" (not a run Pokémon) or "faint:<pid>:<at>" (not dead). */
export function useLiveDismissed(runId: string | null): [Set<string>, (k: string) => void] {
  const key = runId ? `live_dismissed_${runId}` : null
  const raw = useStored(key)
  const set = useMemo(() => new Set<string>(raw ? JSON.parse(raw) : []), [raw])
  return [set, (k) => { if (key) setStored(key, JSON.stringify([...set, k].slice(-500))) }]
}

// The run was reset, here or by another player: what was seen and turned down in
// it no longer counts
useAppStore.subscribe((s, before) => {
  const run = s.activeRun
  if (!run || run.id !== before.activeRun?.id || run.ruleset?.resetAt === before.activeRun.ruleset?.resetAt) return
  setStored(`live_dismissed_${run.id}`, null)
  localStorage.removeItem(`rare_candies_${run.id}`)
  void window.api?.live?.forget()
})

export const faintKey = (f: LiveFaint) => `faint:${f.pid}:${f.at}`

// ── Suggestions ────────────────────────────────────────────────────────────────

export interface DeathSuggestion { mon: LiveMon | null; catch_: Catch; faint: LiveFaint }
/** `pending`: not known yet, as it may have been caught (shown, but not counted as something to review) */
export interface FailedSuggestion { end: LiveWildEnd; route: RouteInfo; pending: boolean }
export const wildKey = (e: LiveWildEnd) => `wild:${e.key}`
/** The in-game nickname of a linked Pokémon, offered as its soul link's nickname */
export interface NicknameSuggestion { mon: LiveMon; link: SoulLink; nickname: string; catchId: string }
export const nickKey = (n: NicknameSuggestion) => `nick:${n.link.id}:${n.nickname}`

export interface LiveSuggestions {
  player: Player | null
  setPlayer: (id: string) => void
  /** Game Pokémon not linked to any catch in the run yet (party, or just caught into the PC) */
  newMons: LiveMon[]
  /** PIDs of newMons that are in the PC rather than the party */
  inPc: Set<number>
  /** Wild Pokémon that got away (or may have) on a route where this player has no encounter yet */
  failed: FailedSuggestion[]
  /** Linked Pokémon that fainted and are still alive in the run */
  deaths: DeathSuggestion[]
  /** This player's alive catches that aren't linked to a game Pokémon */
  unlinked: Catch[]
  /**
   * This player's alive catches linked to a Pokémon that isn't in the party (or
   * just caught into the PC): after a crash and a recatch, the catch can be
   * linked to the new Pokémon instead
   */
  relinkable: Catch[]
  /** Linked Pokémon whose in-game nickname isn't their soul link's nickname */
  nicknames: NicknameSuggestion[]
  dismiss: (k: string) => void
  count: number
}

export function useLiveSuggestions(state: LiveState | null): LiveSuggestions {
  const { activeRun, players, catches, soulLinks } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, players: s.players, catches: s.catches, soulLinks: s.soulLinks })))
  const runId = activeRun?.id ?? null
  const [player, setPlayer] = useLivePlayer(runId, players)
  const [dismissed, dismiss] = useLiveDismissed(runId)
  const catchMeta = activeRun?.ruleset.catchMeta

  return useMemo(() => {
    const empty = { player, setPlayer, newMons: [], inPc: new Set<number>(), failed: [], deaths: [], unlinked: [], relinkable: [], nicknames: [], dismiss, count: 0 }
    if (!state || state.status !== 'tracking' || !activeRun || !player) return empty

    const byPid = new Map<number, Catch>()
    for (const c of catches) {
      const pid = catchMeta?.[c.id]?.pid
      if (pid !== undefined) byPid.set(pid, c)
    }
    const pcMons = state.wildEnds.filter((e) => e.outcome === 'caught-pc' && e.mon).map((e) => e.mon!)
    const inPc = new Set(pcMons.map((m) => m.pid))
    const newMons = [...state.party, ...pcMons.filter((m) => !state.party.some((p) => p.pid === m.pid))]
      .filter((m) => !m.isEgg && !byPid.has(m.pid) && !dismissed.has(`pid:${m.pid}`))

    // A wild Pokémon that wasn't caught, on a route where this player has no
    // encounter yet: one suggestion per route (the first battle there)
    const routes = runRoutes(activeRun)
    const logged = new Set(catches.filter((c) => c.player_id === player.id).map((c) => c.route_id))
    const failed: FailedSuggestion[] = []
    for (const end of state.wildEnds) {
      if ((end.outcome !== 'not-caught' && end.outcome !== 'pending') || end.location === null || dismissed.has(wildKey(end))) continue
      const route = routesForLocation(end.location, routes, activeRun.generation)[0]
      if (!route || logged.has(route.id) || failed.some((f) => f.route.id === route.id)) continue
      failed.push({ end, route, pending: end.outcome === 'pending' })
    }

    // Newest faint per Pokémon, if its catch is still alive
    const latest = new Map<number, LiveFaint>()
    for (const f of state.faints) latest.set(f.pid, f)
    const deaths: DeathSuggestion[] = []
    for (const f of latest.values()) {
      const c = byPid.get(f.pid)
      if (!c || c.status !== 'alive' || c.player_id !== player.id || dismissed.has(faintKey(f))) continue
      deaths.push({ mon: state.party.find((m) => m.pid === f.pid) ?? null, catch_: c, faint: f })
    }

    // A nickname given in the game, offered for the soul link of a Pokémon new
    // to the run (not one that was already in a soul link when it was linked), once,
    // and only if the link doesn't have that name already: once anyone has named the
    // link, only a player whose own nickname is different is asked.
    // Skipped when a character couldn't be read: the text table only covers Latin
    // letters and digits
    const nicknames: NicknameSuggestion[] = []
    for (const mon of state.party) {
      const nickname = mon.nickname.trim()
      const c = byPid.get(mon.pid)
      if (!mon.isNicknamed || mon.isEgg || !nickname || nickname.includes('?') || !c || c.player_id !== player.id || c.status !== 'alive') continue
      if (!catchMeta?.[c.id]?.offerNickname) continue
      const link = soulLinks.find((l) => l.catch_ids.includes(c.id))
      if (!link || sameNickname(link.nickname, nickname)) continue
      const n = { mon, link, nickname, catchId: c.id }
      if (!dismissed.has(nickKey(n))) nicknames.push(n)
    }

    const linkedIds = new Set([...byPid.values()].map((c) => c.id))
    const unlinked = catches.filter((c) => c.player_id === player.id && c.status === 'alive' && !linkedIds.has(c.id) && !c.id.startsWith('optimistic-'))
    const seen = new Set([...state.party.map((m) => m.pid), ...inPc])
    const relinkable = catches.filter((c) => {
      const pid = catchMeta?.[c.id]?.pid
      return c.player_id === player.id && c.status === 'alive' && pid !== undefined && !seen.has(pid)
    })
    return { player, setPlayer, newMons, inPc, failed, deaths, unlinked, relinkable, nicknames, dismiss, count: newMons.length + deaths.length + failed.filter((f) => !f.pending).length + nicknames.length }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, activeRun, player, catches, catchMeta, dismissed, soulLinks])
}

// ── Keeping the run's catches in step with the game ──────────────────────────

type GameFields = Required<Pick<CatchMeta,
  'species' | 'moves' | 'ability' | 'nature' | 'level' | 'stats' | 'ivs' | 'evs' | 'item' | 'gender' | 'shiny' | 'happiness' | 'form'>>

/** A held item's English name from its number in a Gen 4 or Gen 5 game (null: none, or one not known) */
export const heldItemName = (id: number): string | null => (id ? (HELD_ITEMS as Record<string, string>)[id] ?? null : null)

/** Shiny: as the reader says (Gen 6), else from its personality value and its original trainer's IDs (Gen 3–5) */
export const isShiny = (m: Pick<LiveMon, 'pid' | 'otId' | 'otSecretId' | 'shiny'>): boolean =>
  m.shiny ?? ((m.otId ^ m.otSecretId ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 8

const spread = (s: { [K in keyof StatSpread]: number }): StatSpread =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, s[k]])) as unknown as StatSpread
const sameSpread = (a: StatSpread | undefined, b: StatSpread) => !!a && STAT_KEYS.every((k) => a[k] === b[k])

function sameGameFields(meta: CatchMeta | undefined, g: GameFields): boolean {
  return !!meta?.syncedAt
    && (meta.moves ?? []).join() === g.moves.join()
    && meta.species === g.species && meta.ability === g.ability && meta.nature === g.nature && meta.level === g.level
    && meta.item === g.item && meta.gender === g.gender && meta.shiny === g.shiny && meta.happiness === g.happiness && meta.form === g.form
    && sameSpread(meta.stats, g.stats) && sameSpread(meta.ivs, g.ivs) && sameSpread(meta.evs, g.evs)
}

/**
 * While the game is connected, copies each linked party Pokémon's moves,
 * species, ability, nature, level, stats, IVs, EVs, held item, gender, shininess,
 * friendship and form into its catch whenever they
 * differ from what the run has (only this computer's player's catches).
 *
 * A catch sent straight to the PC is synced once too, from the copy read there:
 * stored Pokémon keep no level or stats, so its level is the battle's and its
 * stats are worked out from base stats, IVs, EVs and nature. After that only
 * the party updates it.
 */
export function useLiveCatchSync(state: LiveState | null) {
  const { activeRun, players, catches, updateCatchMeta } = useAppStore(useShallow((s) => ({
    activeRun: s.activeRun, players: s.players, catches: s.catches, updateCatchMeta: s.updateCatchMeta,
  })))
  const [player] = useLivePlayer(activeRun?.id ?? null, players)
  const statGen = statGenerationOf(activeRun)
  const party = useMemo(() => (state?.status === 'tracking'
    ? state.party
      .filter((m) => !m.isEgg && m.stats && m.maxHp !== undefined && m.level !== undefined)
      .map((m) => ({ mon: m, level: m.level!, stats: { hp: m.maxHp!, ...m.stats! } as StatSpread | null }))
    : []), [state])
  const pcCatches = useMemo(() => (state?.status === 'tracking'
    ? state.wildEnds.filter((e) => e.outcome === 'caught-pc' && e.mon && !state.party.some((m) => m.pid === e.mon!.pid)).map((e) => ({ mon: e.mon!, level: e.level }))
    : []), [state])
  const pcSpecies = useMemo(() => [...new Set(pcCatches.map((p) => p.mon.species))], [pcCatches])
  const pcData = useQueries({ queries: pcSpecies.map((id) => ({ queryKey: ['pokemon', id], queryFn: () => fetchPokemon(id), staleTime: Infinity })) })
  const pcStamp = pcData.map((q) => q.dataUpdatedAt).join()
  const sources = useMemo(() => [
    ...party.map((p) => ({ ...p, firstOnly: false })),
    ...pcCatches.map(({ mon, level }) => {
      const data = pcData[pcSpecies.indexOf(mon.species)]?.data as PokemonData | undefined
      const stats = data ? calcStats(baseStats(data, statGen), level, mon.ivs, mon.evs, NATURE_NAMES[mon.nature], data.name) : null
      return { mon, level, stats, firstOnly: true }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [party, pcCatches, pcSpecies, pcStamp, statGen])
  const moveIds = useMemo(() => [...new Set(sources.flatMap((s) => s.mon.moves.map(String)))], [sources])
  const abilityIds = useMemo(() => [...new Set(sources.map((s) => s.mon.ability).filter(Boolean).map(String))], [sources])
  const moves = useMoveDetailsBatch(moveIds)
  const abilities = useAbilityBatch(abilityIds)
  const loaded = `${moves.size}/${abilities.size}`

  useEffect(() => {
    if (!activeRun || !player || sources.length === 0) return
    const meta = activeRun.ruleset.catchMeta ?? {}
    for (const { mon, level, stats, firstOnly } of sources) {
      const c = catches.find((x) => x.player_id === player.id && meta[x.id]?.pid === mon.pid)
      if (!c || !stats) continue
      if (firstOnly && meta[c.id]?.syncedAt) continue   // the PC copy only fills in a catch never synced
      const moveNames = mon.moves.map((id) => moves.get(String(id))?.name)
      const ability = abilities.get(String(mon.ability))?.name
      if (moveNames.some((n) => !n) || !ability) continue   // names still loading
      const g: GameFields = {
        species: mon.species,
        moves: moveNames as string[],
        ability,
        nature: (NATURE_NAMES[mon.nature] ?? 'hardy').toLowerCase(),
        level,
        stats: spread(stats),
        ivs: spread(mon.ivs),
        evs: spread(mon.evs),
        item: heldItemName(mon.heldItem),
        gender: mon.gender === 'male' ? 'M' : mon.gender === 'female' ? 'F' : 'N',
        shiny: isShiny(mon),
        happiness: mon.friendship,
        form: mon.form,
      }
      if (sameGameFields(meta[c.id], g)) continue
      // The store updates at once, so the next run of this effect sees it as done
      updateCatchMeta(c.id, { ...g, syncedAt: new Date().toISOString() })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, activeRun, player, catches, loaded])
}
