import TYPE_COMBOS from '../data/typeCombos.json'
import { getTypeMatchups } from '../data/typeColors'

/**
 * Type combinations Pokémon actually have, per generation (species introduced
 * up to that generation, with the types they had then; alternate forms such as
 * regional forms and Megas aren't included). Built from PokéAPI's data.
 */
export function typeCombosFor(generation: number): string[][] {
  const g = Math.min(9, Math.max(1, generation))
  return (TYPE_COMBOS as Record<string, string[]>)[g].map((k) => k.split('/'))
}

export interface PartyMemberTypes {
  /** Its own types, for what hits it */
  types: string[]
  /** Types of its damaging moves that count for coverage, for what it hits */
  moveTypes: string[]
}

export interface TypeComboReport {
  /** Combinations none of the party's moves hit super-effectively */
  walls: string[][]
  /** Combinations whose two types between them hit every Pokémon in the party super-effectively */
  threats: string[][]
  /** In both lists: nothing hits them hard, and they hit everyone hard */
  both: string[][]
}

/**
 * For a party (one player's Pokémon), which type combinations it can't hit
 * super-effectively, and which can hit all of it super-effectively with their
 * own types. Abilities (Levitate, Wonder Guard…) aren't taken into account.
 */
export function typeComboReport(members: PartyMemberTypes[], generation: number, updatedChart: boolean): TypeComboReport {
  const combos = typeCombosFor(generation)
  const defenders = members.filter((m) => m.types.length > 0)
  const moveTypes = [...new Set(members.flatMap((m) => m.moveTypes))]
  const walls: string[][] = []
  const threats: string[][] = []
  const both: string[][] = []
  for (const combo of combos) {
    const vs = getTypeMatchups(combo, generation, updatedChart)
    const wall = !moveTypes.some((t) => (vs[t] ?? 1) > 1)
    const threat = defenders.length > 0 && defenders.every((m) => {
      const hits = getTypeMatchups(m.types, generation, updatedChart)
      return combo.some((t) => (hits[t] ?? 1) > 1)
    })
    if (wall) walls.push(combo)
    if (threat) threats.push(combo)
    if (wall && threat) both.push(combo)
  }
  return { walls, threats, both }
}
