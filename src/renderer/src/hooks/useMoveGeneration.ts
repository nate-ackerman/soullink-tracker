import { useAppStore } from '../store/appStore'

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
