import { extractMovesForGeneration, type LearnsetMove, type MoveData, type PokemonData } from '../api/pokeapi'
import { getTypeMatchups } from '../data/typeColors'

/**
 * The (up to) 4 most recently learned level-up moves at `level` — the moveset a
 * wild Pokémon, or a trainer's Pokémon without a custom moveset, has at that
 * level. Evolution-only moves (level 0) aren't part of it. Oldest first.
 */
export function recentLevelUpMoves(levelUpMoves: LearnsetMove[], level: number): string[] {
  return levelUpMoves
    .filter((m) => m.learnMethod === 'level-up' && m.levelLearnedAt >= 1 && m.levelLearnedAt <= level)
    .sort((a, b) => a.levelLearnedAt - b.levelLearnedAt)
    .slice(-4)
    .map((m) => m.name)
}

/** recentLevelUpMoves for a Pokémon's learnset in the run's game. */
export function recentLevelUpMovesFor(data: PokemonData, gameId: string, generation: number, level: number): string[] {
  return recentLevelUpMoves(extractMovesForGeneration(data, gameId, generation), level)
}

export const isDamagingMove = (m: MoveData | undefined) => !!m && m.damage_class.name !== 'status'

/** Type effectiveness of a move against a defender (1 = neutral). */
export function moveMultiplier(moveType: string, defenderTypes: string[], generation: number): number {
  return getTypeMatchups(defenderTypes, generation)[moveType] ?? 1
}

export const formatMultiplier = (m: number) => (m === 0.5 ? '½×' : m === 0.25 ? '¼×' : `${m}×`)
