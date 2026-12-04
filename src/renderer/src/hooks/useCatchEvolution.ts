import { useMemo } from 'react'
import { useAppStore } from '../store/appStore'
import { usePokemonSpecies, useEvolutionChain, usePokemonByName } from '../api/pokeapi'
import { resolveCatchEvolution } from '../utils/evolutionUtils'
import type { CatchMeta } from '../types'

/** A catch's extras (evolution stop, added moves). Stable reference until it changes. */
export function useCatchMeta(catchId: string | null | undefined): CatchMeta | undefined {
  return useAppStore((s) => (catchId ? s.activeRun?.ruleset.catchMeta?.[catchId] : undefined))
}

/**
 * Resolves the species a caught Pokémon is shown as at the given level cap:
 * honours the run's guaranteed-evolution level and, when `catchId` is given,
 * that catch's evolution stop.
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
  const evoStop = useCatchMeta(catchId)?.evoStop ?? null
  const { data: speciesData } = usePokemonSpecies(pokemonId ?? 0)
  const { data: chainData } = useEvolutionChain(speciesData?.evolution_chain?.url ?? '')

  const evolvedName = useMemo(() => {
    if (!chainData || !pokemonName) return ''
    const resolved = resolveCatchEvolution(chainData.chain, pokemonName, { levelCap, guaranteedLevel, evoStop })
    return resolved !== pokemonName ? resolved : ''
  }, [chainData, pokemonName, levelCap, guaranteedLevel, evoStop])

  const { data: evolvedData } = usePokemonByName(evolvedName)
  return {
    evolvedName,
    displayId: evolvedData?.id ?? pokemonId ?? null,
    displayName: evolvedData?.name ?? pokemonName ?? null,
    evoStop,
    chain: chainData?.chain,
  }
}
