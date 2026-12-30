import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/appStore'
import { battleLabel, battleProgress, battlesForRun, getGameById, routeUnlocks } from '../data/games'
import { runRoutes } from '../data/gen4Locations'

export type RouteStatus = 'empty' | 'pending' | 'linked' | 'failed'
/** 'ungated' = nothing says when it opens: a custom encounter, or a game without that data */
export type RouteAccess = 'accessible' | 'inaccessible' | 'ungated'

/** The run's encounter list, what's logged on each and which are open yet */
export function useEncounters() {
  const { activeRun, players, catches, battleRecords } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, players: s.players, catches: s.catches, battleRecords: s.battleRecords })))
  const game = activeRun ? getGameById(activeRun.game) : undefined
  const battles = battlesForRun(game, activeRun?.ruleset.difficulty)
  const unlocks = routeUnlocks(game, battles, activeRun?.ruleset.hideNonImportantBattles)
  // How far the run has got, from which battles were won (a fight that was never logged doesn't hold it back)
  const passed = battleProgress(battles, battleRecords).passed

  return {
    game,
    routes: activeRun ? runRoutes(activeRun, catches) : [],
    hasGating: unlocks.size > 0,
    status(routeId: string): RouteStatus {
      const rc = catches.filter((c) => c.route_id === routeId)
      if (rc.length === 0) return 'empty'
      if (rc.some((c) => c.status === 'failed')) return 'failed'
      const caughtIds = new Set(rc.map((c) => c.player_id))
      return players.every((p) => caughtIds.has(p.id)) ? 'linked' : 'pending'
    },
    /** A route is reachable once the fight that opens it is passed */
    access(routeId: string): RouteAccess {
      const unlock = unlocks.get(routeId)
      if (unlock === undefined) return 'ungated'
      return unlock < passed ? 'accessible' : 'inaccessible'
    },
    /** The fight that opens a route, for "After …"; null when it's open from the start or not known */
    opener(routeId: string): string | null {
      const unlock = unlocks.get(routeId)
      return unlock === undefined || unlock < 0 ? null : battleLabel(game, battles, unlock)
    },
  }
}
