import { useMemo } from 'react'
import { useAppStore } from '../store/appStore'
import { usePokemonSpecies, useEvolutionChain, usePokemonByName, usePokemonById } from '../api/pokeapi'
import { resolveCatchEvolution } from '../utils/evolutionUtils'
import type { CatchMeta } from '../types'

/** The species a catch is in the game, when it has been read from the game (it's shown as that). */
export const gameSpeciesOf = (meta: CatchMeta | undefined): number | null => (meta?.syncedAt && meta.species ? meta.species : null)

/** A catch's extras (evolution stop, added moves). Stable reference until it changes. */
export function useCatchMeta(catchId: string | null | undefined): CatchMeta | undefined {
  return useAppStore((s) => (catchId ? s.activeRun?.ruleset.catchMeta?.[catchId] : undefined))
}

/**
 * Resolves the species a caught Pokémon is shown as at the given level cap:
 * honours the run's guaranteed-evolution level and, when `catchId` is given,
 * that catch's evolution stop. A catch read from the game is shown as the
 * species it is there instead.
 *
 * `evolvedName` is '' when the Pokémon is shown as the species it was caught as.
 */
export function useCatchEvolution({ pokemonId, pokemonName, catchId, levelCap }: {
  pokemonId: number | null | undefined
  pokemonName: string | null | undefined
  catchId?: string | null
  levelCap: number | null
}) {
  const guaranteedLevel = useAppStore((s) => s.activeRun?.ruleset.guaranteedEvolutionLevel ?? null)
  const meta = useCatchMeta(catchId)
  const evoStop = meta?.evoStop ?? null
  const gameSpecies = gameSpeciesOf(meta)
  const { data: gameData } = usePokemonById(gameSpecies ?? 0)
  const { data: speciesData } = usePokemonSpecies(pokemonId ?? 0)
  const { data: chainData } = useEvolutionChain(speciesData?.evolution_chain?.url ?? '')

  const evolvedName = useMemo(() => {
    if (!chainData || !pokemonName) return ''
    const resolved = resolveCatchEvolution(chainData.chain, pokemonName, { levelCap, guaranteedLevel, evoStop })
    return resolved !== pokemonName ? resolved : ''
  }, [chainData, pokemonName, levelCap, guaranteedLevel, evoStop])

  const { data: evolvedData } = usePokemonByName(gameSpecies ? '' : evolvedName)
  if (gameSpecies) {
    const name = gameData?.name ?? pokemonName ?? null
    return { evolvedName: name && name !== pokemonName ? name : '', displayId: gameSpecies, displayName: name, evoStop, chain: chainData?.chain }
  }
  return {
    evolvedName,
    displayId: evolvedData?.id ?? pokemonId ?? null,
    displayName: evolvedData?.name ?? pokemonName ?? null,
    evoStop,
    chain: chainData?.chain,
  }
}
