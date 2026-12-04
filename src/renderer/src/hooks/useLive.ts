import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/appStore'
import type { Catch, Player } from '../types'
import type { LiveFaint, LiveMon, LiveState, LiveWildEnd } from '../types/live'
import type { RouteInfo } from '../data/games'
import { runRoutes, routesForLocation } from '../data/gen4Locations'

/** The live game state pushed from the main process. */
export function useLiveState(): LiveState | null {
  const [state, setState] = useState<LiveState | null>(null)
  useEffect(() => {
    if (!window.api?.live) return  // never break the app over the optional live reader
    let alive = true
    window.api.live.getState().then((s) => { if (alive) setState(s) })
    const off = window.api.live.onState(setState)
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

export const faintKey = (f: LiveFaint) => `faint:${f.pid}:${f.at}`

// ── Suggestions ────────────────────────────────────────────────────────────────

export interface DeathSuggestion { mon: LiveMon | null; catch_: Catch; faint: LiveFaint }
export interface FailedSuggestion { end: LiveWildEnd; route: RouteInfo }
export const wildKey = (e: LiveWildEnd) => `wild:${e.key}`

export interface LiveSuggestions {
  player: Player | null
  setPlayer: (id: string) => void
  /** Game Pokémon not linked to any catch in the run yet (party, or just caught into the PC) */
  newMons: LiveMon[]
  /** PIDs of newMons that are in the PC rather than the party */
  inPc: Set<number>
  /** Wild Pokémon that got away on a route where this player has no encounter yet */
  failed: FailedSuggestion[]
  /** Linked Pokémon that fainted and are still alive in the run */
  deaths: DeathSuggestion[]
  /** This player's alive catches that aren't linked to a game Pokémon */
  unlinked: Catch[]
  dismiss: (k: string) => void
  count: number
}

export function useLiveSuggestions(state: LiveState | null): LiveSuggestions {
  const { activeRun, players, catches } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, players: s.players, catches: s.catches })))
  const runId = activeRun?.id ?? null
  const [player, setPlayer] = useLivePlayer(runId, players)
  const [dismissed, dismiss] = useLiveDismissed(runId)
  const catchMeta = activeRun?.ruleset.catchMeta

  return useMemo(() => {
    const empty = { player, setPlayer, newMons: [], inPc: new Set<number>(), failed: [], deaths: [], unlinked: [], dismiss, count: 0 }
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
      if (end.outcome !== 'not-caught' || end.location === null || dismissed.has(wildKey(end))) continue
      const route = routesForLocation(end.location, routes)[0]
      if (!route || logged.has(route.id) || failed.some((f) => f.route.id === route.id)) continue
      failed.push({ end, route })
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

    const linkedIds = new Set([...byPid.values()].map((c) => c.id))
    const unlinked = catches.filter((c) => c.player_id === player.id && c.status === 'alive' && !linkedIds.has(c.id) && !c.id.startsWith('optimistic-'))
    return { player, setPlayer, newMons, inPc, failed, deaths, unlinked, dismiss, count: newMons.length + deaths.length + failed.length }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, activeRun, player, catches, catchMeta, dismissed])
}
