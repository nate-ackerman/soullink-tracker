import { useAppStore } from '../store/appStore'
import type { Run } from '../types'

/** The newest generation PokéAPI's current move data describes */
export const LATEST_MOVE_GENERATION = 9

/**
 * Which generation's move behaviour (type, power, accuracy, PP, effect) the
 * active run uses: its own setting, else its game's generation. With no run,
 * moves are shown as they are now.
 */
export function useMoveGeneration(): { moveGen: number; gameGen: number } {
  const generation = useAppStore((s) => s.activeRun?.generation)
  const setting = useAppStore((s) => s.activeRun?.ruleset.moveGeneration)
  const gameGen = generation ?? LATEST_MOVE_GENERATION
  return { moveGen: setting ?? gameGen, gameGen }
}

/**
 * Whether the active run's game has had its type chart updated to Gen 6's. A
 * setting of its own: randomizers update moves and type matchups separately.
 */
export function useUpdatedTypeChart(): boolean {
  return useAppStore((s) => !!s.activeRun?.ruleset.updatedTypeChart && s.activeRun.generation < 6)
}

/** Which generation's base stats a run's game has: its own setting if a randomizer updated them, else its game's */
export const statGenerationOf = (run: Run | null | undefined): number =>
  run ? Math.max(run.generation, run.ruleset.baseStatGeneration ?? 0) : LATEST_MOVE_GENERATION

export const useStatGeneration = (): number => useAppStore((s) => statGenerationOf(s.activeRun))
