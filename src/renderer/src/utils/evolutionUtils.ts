import type { ChainLink } from '../api/pokeapi'

/**
 * Walks an evolution chain starting from `currentSpeciesName` and returns
 * the final evolution stage, ignoring trigger type (level-up, trade, stone, etc.).
 * When a species has branched evolutions the first branch is followed.
 */
export function resolveFullEvolution(chain: ChainLink, currentSpeciesName: string): string {
  function findNode(link: ChainLink, name: string): ChainLink | null {
    if (link.species.name === name) return link
    for (const next of link.evolves_to) {
      const found = findNode(next, name)
      if (found) return found
    }
    return null
  }

  const startNode = findNode(chain, currentSpeciesName)
  if (!startNode) return currentSpeciesName

  function walkToEnd(link: ChainLink): string {
    if (link.evolves_to.length === 0) return link.species.name
    return walkToEnd(link.evolves_to[0])
  }

  return walkToEnd(startNode)
}

/**
 * Walks an evolution chain starting from `currentSpeciesName` and returns
 * the species name the Pokémon would be at the given level cap,
 * following only level-up triggered evolutions where min_level <= levelCap.
 *
 * If the species isn't found in the chain (e.g. alternate form), returns
 * the original name unchanged.
 */
export function resolveEvolutionAtLevel(
  chain: ChainLink,
  currentSpeciesName: string,
  levelCap: number,
): string {
  function findNode(link: ChainLink, name: string): ChainLink | null {
    if (link.species.name === name) return link
    for (const next of link.evolves_to) {
      const found = findNode(next, name)
      if (found) return found
    }
    return null
  }

  const startNode = findNode(chain, currentSpeciesName)
  if (!startNode) return currentSpeciesName

  function walkForward(link: ChainLink): string {
    for (const next of link.evolves_to) {
      const levelUpDetail = next.evolution_details.find(
        (d) => d.trigger.name === 'level-up' && d.min_level !== null && d.min_level <= levelCap,
      )
      if (levelUpDetail) return walkForward(next)
    }
    return link.species.name
  }

  return walkForward(startNode)
}


function findNode(link: ChainLink, name: string): ChainLink | null {
  if (link.species.name === name) return link
  for (const next of link.evolves_to) {
    const found = findNode(next, name)
    if (found) return found
  }
  return null
}

/** Species names from `from` down to `to` (both included), or null if `to` doesn't descend from `from`. */
function pathBetween(chain: ChainLink, from: string, to: string): string[] | null {
  const start = findNode(chain, from)
  if (!start) return null
  function walk(link: ChainLink): string[] | null {
    if (link.species.name === to) return [link.species.name]
    for (const next of link.evolves_to) {
      const rest = walk(next)
      if (rest) return [link.species.name, ...rest]
    }
    return null
  }
  return walk(start)
}

/**
 * The species a caught Pokémon is shown as: its evolution at the level cap (or
 * its full evolution once the guaranteed-evolution level is reached), but never
 * past `evoStop` when the player has stopped it evolving at that stage.
 */
export function resolveCatchEvolution(
  chain: ChainLink,
  caughtName: string,
  opts: { levelCap: number | null; guaranteedLevel: number | null; evoStop?: string | null },
): string {
  const { levelCap, guaranteedLevel, evoStop } = opts
  let evolved = caughtName
  if (guaranteedLevel !== null && levelCap !== null && levelCap >= guaranteedLevel) {
    evolved = resolveFullEvolution(chain, caughtName)
  } else if (levelCap !== null) {
    evolved = resolveEvolutionAtLevel(chain, caughtName, levelCap)
  }
  if (evoStop && evolved !== caughtName) {
    const path = pathBetween(chain, caughtName, evolved)
    if (path?.includes(evoStop)) return evoStop
  }
  return evolved
}

/**
 * Stages a caught Pokémon can be stopped at: the caught species and every later
 * stage that can still evolve further (a final stage needs no stop).
 */
export function evoStopOptions(chain: ChainLink, caughtName: string): string[] {
  const start = findNode(chain, caughtName)
  if (!start) return []
  const out: string[] = []
  function walk(link: ChainLink) {
    if (link.evolves_to.length === 0) return
    out.push(link.species.name)
    link.evolves_to.forEach(walk)
  }
  walk(start)
  return out
}

/**
 * True when `name` is at or past the level of one of its level-up evolutions
 * but hasn't evolved: in the game that means the player cancelled it (or it
 * holds an Everstone), so it shouldn't be projected further.
 */
export function evolutionHeldBack(chain: ChainLink, name: string, level: number): boolean {
  const node = findNode(chain, name)
  if (!node) return false
  return node.evolves_to.some((next) => next.evolution_details.some(
    (d) => d.trigger.name === 'level-up' && d.min_level !== null && d.min_level <= level,
  ))
}
