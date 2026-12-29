import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import { fetchMove, useMoveAsOf, type MoveData, type ResolvedPokemon } from '../api/pokeapi'
import { useStatGeneration, useUpdatedTypeChart } from './useMoveGeneration'
import { getTypesForGeneration } from '../data/typeColors'
import { recentLevelUpMovesFor, moveMultiplier, givesTypeCoverage } from '../utils/moveUtils'
import { catchStats, statScore } from '../utils/stats'
import type { Catch, CatchMeta, StatSpread } from '../types'

/** How strong a catch is, for comparing party options */
export interface CatchStrength {
  /** Stats at the scoring level, as the species it's shown as */
  stats: StatSpread
  /** HP + Def + SpD + Spe + the attacking stat its moves use */
  score: number
  /** Stats from its real IVs, EVs and nature, and moves from its moveset: it was read from the game */
  fromGame: boolean
  /** Moves the coverage is worked out from */
  moves: string[]
  /** Types (of `types`) its moves hit super-effectively, as a bitmask */
  coverage: number
  /** Types of the moves that give coverage (damaging, and their type decides the damage) */
  moveTypes: string[]
}

/**
 * Stat score and offensive coverage for each catch. Pokémon read from the
 * game use their real IVs, EVs, nature and moveset; the rest use typical
 * IVs and their 4 most recent level-up moves (plus moves added by hand).
 * Stats are compared at the level cap (Lv. 50 when there's none).
 */
export function useCatchStrength(catches: Catch[], resolved: Map<string, ResolvedPokemon>, opts: {
  catchMeta: Record<string, CatchMeta> | undefined
  levelCap: number | null
  gameId: string
  generation: number
}) {
  const { catchMeta, levelCap, gameId, generation } = opts
  const scoreLevel = levelCap ?? 50
  const updatedChart = useUpdatedTypeChart()
  const statGen = useStatGeneration()
  const types = useMemo(() => getTypesForGeneration(generation), [generation])

  const movesByCatch = useMemo(() => {
    const out = new Map<string, string[]>()
    for (const c of catches) {
      const r = resolved.get(c.id)
      if (!r) continue
      const meta = catchMeta?.[c.id]
      const own = meta?.moves ?? []
      out.set(c.id, meta?.syncedAt
        ? own
        : [...new Set([...own, ...recentLevelUpMovesFor(r.display, gameId, generation, levelCap ?? c.level)])])
    }
    return out
  }, [catches, resolved, catchMeta, gameId, generation, levelCap])

  const names = useMemo(() => [...new Set([...movesByCatch.values()].flat())], [movesByCatch])
  const asOf = useMoveAsOf()
  const queries = useQueries({
    queries: names.map((name) => ({ queryKey: ['move', name], queryFn: () => fetchMove(name), staleTime: Infinity })),
  })
  // Settled once every move has loaded or failed (a failed one just doesn't count)
  const movesLoaded = queries.every((q) => !q.isPending)
  const moveStamp = queries.map((q) => q.dataUpdatedAt).join()

  const strength = useMemo(() => {
    const moveData = new Map<string, MoveData>()
    queries.forEach((q, i) => { if (q.data) moveData.set(names[i], asOf(q.data as MoveData)) })
    const out = new Map<string, CatchStrength>()
    for (const c of catches) {
      const r = resolved.get(c.id)
      const moves = movesByCatch.get(c.id)
      if (!r || !moves) continue
      const meta = catchMeta?.[c.id]
      const data = moves.map((m) => moveData.get(m))
      // At the level cap, or its real level if it's already past it
      const stats = catchStats(r.display, meta, Math.max(scoreLevel, meta?.syncedAt ? meta.level ?? 0 : 0), statGen)
      let coverage = 0
      for (const m of data) {
        if (!givesTypeCoverage(m)) continue
        types.forEach((t, i) => { if (moveMultiplier(m!.type.name, [t], generation, updatedChart) > 1) coverage |= 1 << i })
      }
      const moveTypes = [...new Set(data.filter(givesTypeCoverage).map((m) => m!.type.name))]
      out.set(c.id, { stats, score: statScore(stats, data.filter(givesTypeCoverage)), fromGame: !!meta?.syncedAt, moves, coverage, moveTypes })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catches, resolved, movesByCatch, catchMeta, scoreLevel, types, generation, statGen, updatedChart, moveStamp])

  return { strength, movesLoaded, types, scoreLevel }
}

/** Number of types in a coverage bitmask */
export function coverageCount(mask: number): number {
  let n = 0
  for (let m = mask; m; m &= m - 1) n++
  return n
}
