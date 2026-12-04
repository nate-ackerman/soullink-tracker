/** Natures in the games' own order (Gen 3+: the PID mod 25 picks one). */
export const NATURE_NAMES = [
  'Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty',
  'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax',
  'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive',
  'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash',
  'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky',
]

export type NatureStat = 'attack' | 'defense' | 'speed' | 'spAttack' | 'spDefense'

/** The order the index runs through: boosted stat is index / 5, lowered is index % 5 */
const ORDER: NatureStat[] = ['attack', 'defense', 'speed', 'spAttack', 'spDefense']

export interface NatureInfo {
  name: string
  /** null for the five neutral natures */
  up: NatureStat | null
  down: NatureStat | null
}

export function natureInfo(index: number): NatureInfo {
  const up = ORDER[Math.floor(index / 5)]
  const down = ORDER[index % 5]
  return { name: NATURE_NAMES[index] ?? '?', up: up === down ? null : up, down: up === down ? null : down }
}

/** Nature by name, any case ('Adamant', 'adamant'); undefined if unknown */
export function natureByName(name: string | null | undefined): NatureInfo | undefined {
  if (!name) return undefined
  const i = NATURE_NAMES.findIndex((n) => n.toLowerCase() === name.toLowerCase())
  return i < 0 ? undefined : natureInfo(i)
}
