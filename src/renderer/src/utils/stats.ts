import type { PokemonData, MoveData } from '../api/pokeapi'
import type { CatchMeta, StatSpread } from '../types'
import { natureByName } from '../data/natures'
import { statsAsOf } from '../data/pastStats'

export type StatKey = keyof StatSpread

export const STAT_KEYS: StatKey[] = ['hp', 'attack', 'defense', 'spAttack', 'spDefense', 'speed']
export const STAT_SHORT: Record<StatKey, string> = { hp: 'HP', attack: 'Atk', defense: 'Def', spAttack: 'SpA', spDefense: 'SpD', speed: 'Spe' }
const POKEAPI_NAME: Record<StatKey, string> = {
  hp: 'hp', attack: 'attack', defense: 'defense', spAttack: 'special-attack', spDefense: 'special-defense', speed: 'speed',
}

/** IVs assumed for a Pokémon that hasn't been read from the game: the average of 0–31 */
export const TYPICAL_IV = 15

/** The species' base stats in a generation's games (Gen 1's Special counts as both special stats) */
export function baseStats(data: PokemonData, generation: number): StatSpread {
  const stats = statsAsOf(data, generation)
  const find = (name: string) => stats.find((s) => s.stat.name === name)?.base_stat
  const get = (k: StatKey) => find(POKEAPI_NAME[k]) ?? (k === 'spAttack' || k === 'spDefense' ? find('special') : undefined) ?? 0
  return { hp: get('hp'), attack: get('attack'), defense: get('defense'), spAttack: get('spAttack'), spDefense: get('spDefense'), speed: get('speed') }
}

/** Stats as the games (Gen 3+) compute them. Shedinja's HP is always 1. */
export function calcStats(base: StatSpread, level: number, ivs?: Partial<StatSpread>, evs?: Partial<StatSpread>, nature?: string | null, speciesName?: string): StatSpread {
  const n = natureByName(nature)
  const core = (k: StatKey) => Math.floor(((2 * base[k] + (ivs?.[k] ?? TYPICAL_IV) + Math.floor((evs?.[k] ?? 0) / 4)) * level) / 100)
  const other = (k: StatKey) => {
    const v = core(k) + 5
    return n?.up === k ? Math.floor(v * 1.1) : n?.down === k ? Math.floor(v * 0.9) : v
  }
  return {
    hp: speciesName === 'shedinja' ? 1 : core('hp') + level + 10,
    attack: other('attack'), defense: other('defense'), spAttack: other('spAttack'), spDefense: other('spDefense'), speed: other('speed'),
  }
}

/**
 * A catch's stats at `level` as the species it's shown as: with its real IVs,
 * EVs and nature when it has been read from the game, typical ones otherwise.
 */
export function catchStats(display: PokemonData, meta: CatchMeta | undefined, level: number, generation: number): StatSpread {
  return calcStats(baseStats(display, generation), level, meta?.ivs, meta?.evs, meta?.nature, display.name)
}

/**
 * One number for how strong a Pokémon is: HP, both defences, Speed, and the
 * attacking stat it uses — Attack or Sp. Atk, whichever its damaging moves
 * use (by count), or the higher one if that isn't known. Unlike the base stat
 * total, an attacking stat it doesn't use doesn't count.
 */
export function statScore(stats: StatSpread, moves?: (MoveData | undefined)[]): number {
  let physical = 0, special = 0
  for (const m of moves ?? []) {
    if (m?.damage_class.name === 'physical') physical++
    else if (m?.damage_class.name === 'special') special++
  }
  const attacking = physical > special ? stats.attack : special > physical ? stats.spAttack : Math.max(stats.attack, stats.spAttack)
  return stats.hp + stats.defense + stats.spDefense + stats.speed + attacking
}
