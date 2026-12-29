import type { StatSpread } from '../types'

/**
 * Pokémon Showdown's team text ("export" format), for importing a party into
 * its teambuilder. Showdown matches names by letters and digits alone, so
 * PokéAPI names would do; these are written as Showdown shows them.
 */

export interface ShowdownSet {
  nickname?: string | null
  /** PokéAPI species name, e.g. 'rotom' (a Pokémon name with a default-form suffix, like 'giratina-altered', also works) */
  species: string
  /** The game's form number (see FORMS) */
  form?: number
  gender?: 'M' | 'F' | 'N'
  /** English item name */
  item?: string | null
  /** PokéAPI ability name */
  ability?: string | null
  level: number
  shiny?: boolean
  happiness?: number
  /** Lowercase nature name */
  nature?: string | null
  evs?: StatSpread
  ivs?: StatSpread
  /** PokéAPI move names */
  moves: string[]
}

/** Showdown's format for a generation's custom games: any level, item or move */
export const customGameFormat = (generation: number, doubles = false) =>
  `gen${generation}${doubles && hasDoubles(generation) ? 'doubles' : ''}customgame`

/** Double battles came with Gen 3 */
export const hasDoubles = (generation: number) => generation >= 3

// PokéAPI Pokémon names for a species' default form
const DEFAULT_FORMS: Record<string, string> = {
  'deoxys-normal': 'deoxys', 'wormadam-plant': 'wormadam', 'giratina-altered': 'giratina', 'shaymin-land': 'shaymin',
  'basculin-red-striped': 'basculin', 'darmanitan-standard': 'darmanitan', 'tornadus-incarnate': 'tornadus',
  'thundurus-incarnate': 'thundurus', 'landorus-incarnate': 'landorus', 'keldeo-ordinary': 'keldeo', 'meloetta-aria': 'meloetta',
}

/** Forms that play differently, by the game's form number (Gen 4–5); others (Unown, Shellos…) are left as the base species */
const FORMS: Record<string, string[]> = {
  deoxys: ['', 'Attack', 'Defense', 'Speed'],
  wormadam: ['', 'Sandy', 'Trash'],
  rotom: ['', 'Heat', 'Wash', 'Frost', 'Fan', 'Mow'],
  giratina: ['', 'Origin'],
  shaymin: ['', 'Sky'],
  basculin: ['', 'Blue-Striped'],
  tornadus: ['', 'Therian'],
  thundurus: ['', 'Therian'],
  landorus: ['', 'Therian'],
  kyurem: ['', 'White', 'Black'],
  keldeo: ['', 'Resolute'],
}

const SPECIES_NAMES: Record<string, string> = {
  'mr-mime': 'Mr. Mime', 'mime-jr': 'Mime Jr.', 'mr-rime': 'Mr. Rime', farfetchd: 'Farfetch’d', sirfetchd: 'Sirfetch’d',
  'type-null': 'Type: Null', flabebe: 'Flabébé',
}

const MOVE_NAMES: Record<string, string> = {
  'double-edge': 'Double-Edge', 'self-destruct': 'Self-Destruct', 'soft-boiled': 'Soft-Boiled', 'u-turn': 'U-turn',
  'x-scissor': 'X-Scissor', 'will-o-wisp': 'Will-O-Wisp', 'lock-on': 'Lock-On', 'mud-slap': 'Mud-Slap',
  'wake-up-slap': 'Wake-Up Slap', 'v-create': 'V-create', 'trick-or-treat': 'Trick-or-Treat', 'freeze-dry': 'Freeze-Dry',
  'topsy-turvy': 'Topsy-Turvy', 'baby-doll-eyes': 'Baby-Doll Eyes', 'power-up-punch': 'Power-Up Punch',
  'multi-attack': 'Multi-Attack', 'forests-curse': 'Forest’s Curse', 'kings-shield': 'King’s Shield',
  'lands-wrath': 'Land’s Wrath', 'natures-madness': 'Nature’s Madness',
}

const SMALL_WORDS = new Set(['of', 'the', 'to', 'or'])
const titleWords = (name: string) =>
  name.split('-').map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')
const titleHyphens = (name: string) => name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('-')

/** Showdown's name for a species in a form: 'rotom', 2 → 'Rotom-Wash' */
export function speciesName(species: string, form = 0): string {
  const base = DEFAULT_FORMS[species] ?? species
  const suffix = FORMS[base]?.[form] ?? ''
  const name = SPECIES_NAMES[base] ?? titleHyphens(base)
  return suffix ? `${name}-${suffix}` : name
}

export const moveName = (name: string) => MOVE_NAMES[name] ?? titleWords(name)
export const abilityName = (name: string) => titleWords(name)

const HP_TYPES = ['Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark']

/** Hidden Power's type from IVs (Gen 3–7) */
export function hiddenPowerType(ivs: StatSpread): string {
  const bits = [ivs.hp, ivs.attack, ivs.defense, ivs.speed, ivs.spAttack, ivs.spDefense]
  const n = bits.reduce((sum, iv, i) => sum + ((iv & 1) << i), 0)
  return HP_TYPES[Math.floor((n * 15) / 63)]
}

const STAT_LABELS: [keyof StatSpread, string][] = [
  ['hp', 'HP'], ['attack', 'Atk'], ['defense', 'Def'], ['spAttack', 'SpA'], ['spDefense', 'SpD'], ['speed', 'Spe'],
]

/** A nickname Showdown will take: no brackets or @ (they'd be read as the species, gender or item), at most 18 characters */
export function cleanNickname(nickname: string | null | undefined): string {
  return (nickname ?? '').replace(/[()[\]@|,]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18).trim()
}

/** One Pokémon in Showdown's team text */
export function showdownSetText(set: ShowdownSet, generation: number): string {
  const species = speciesName(set.species, set.form)
  const nick = cleanNickname(set.nickname)
  let head = nick && nick.toLowerCase() !== species.toLowerCase() ? `${nick} (${species})` : species
  if (set.gender === 'M' || set.gender === 'F') head += ` (${set.gender})`
  if (set.item && generation >= 2) head += ` @ ${set.item}`
  const lines = [head]
  if (set.ability && generation >= 3) lines.push(`Ability: ${abilityName(set.ability)}`)
  if (set.level !== 100) lines.push(`Level: ${set.level}`)
  if (set.shiny) lines.push('Shiny: Yes')
  if (set.happiness !== undefined && set.happiness < 255) lines.push(`Happiness: ${set.happiness}`)
  if (set.evs) {
    const evs = STAT_LABELS.filter(([k]) => set.evs![k] > 0).map(([k, l]) => `${set.evs![k]} ${l}`)
    if (evs.length) lines.push(`EVs: ${evs.join(' / ')}`)
  }
  if (set.nature && generation >= 3) lines.push(`${set.nature.charAt(0).toUpperCase()}${set.nature.slice(1)} Nature`)
  if (set.ivs) {
    const ivs = STAT_LABELS.filter(([k]) => set.ivs![k] !== 31).map(([k, l]) => `${set.ivs![k]} ${l}`)
    if (ivs.length) lines.push(`IVs: ${ivs.join(' / ')}`)
  }
  for (const m of set.moves.slice(0, 4)) {
    lines.push(m === 'hidden-power' && set.ivs && generation >= 3 && generation <= 7
      ? `- Hidden Power [${hiddenPowerType(set.ivs)}]`
      : `- ${moveName(m)}`)
  }
  return lines.join('\n')
}

/** A whole team in Showdown's team text */
export const showdownTeamText = (sets: ShowdownSet[], generation: number) =>
  sets.map((s) => showdownSetText(s, generation)).join('\n\n') + '\n'
