import { useMemo } from 'react'
import { useAppStore } from '../store/appStore'
import { usePokemonSpecies, useEvolutionChain, type ChainLink } from '../api/pokeapi'

/** National Dex numbers of every species in an evolution chain */
function chainIds(link: ChainLink, out = new Set<number>()): Set<number> {
  const id = Number(link.species.url.match(/\/(\d+)\/?$/)?.[1])
  if (id) out.add(id)
  link.evolves_to.forEach((l) => chainIds(l, out))
  return out
}

/**
 * The run's catches of a species' evolution line (before or after it in the
 * line), dead ones included, by any player; failed encounters don't count.
 * `ready` once the line is known. For the dupes clause.
 */
export function useLineCaught(species: number) {
  const catches = useAppStore((s) => s.catches)
  const { data: speciesData } = usePokemonSpecies(species)
  const { data: chain } = useEvolutionChain(speciesData?.evolution_chain?.url ?? '')
  const family = useMemo(() => (chain ? chainIds(chain.chain) : new Set([species])), [chain, species])
  const caught = useMemo(
    () => catches.filter((c) => c.pokemon_id && family.has(c.pokemon_id) && c.status !== 'failed'),
    [catches, family],
  )
  return { ready: species > 0 && !!chain, speciesData, caught }
}
