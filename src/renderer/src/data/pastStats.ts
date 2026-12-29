import type { PokemonData } from '../api/pokeapi'

/**
 * Base stats as they were in older games. PokéAPI gives a Pokémon's newest
 * ones; the games changed some with each generation (Pikachu's Defense was 30
 * until Gen 6). From PokéAPI's list of past stats, checked against Pokémon
 * Showdown's data for Gens 2–9 and Platinum's own.
 */
type Changes = Partial<Record<'hp' | 'attack' | 'defense' | 'special-attack' | 'special-defense' | 'speed', number>>

/** By the last generation that had them, then PokéAPI Pokémon ID */
const PAST_STATS: Record<number, Record<number, Changes>> = {
  3: {
    193: { speed: 95 }, // yanma
    200: { 'special-attack': 85 }, // misdreavus
    242: { hp: 255 }, // blissey
    315: { 'special-attack': 100 }, // roselia
    355: { defense: 90 }, // duskull
    356: { 'special-defense': 130 }, // dusclops
  },
  5: {
    12: { 'special-attack': 80 }, // butterfree
    15: { attack: 80 }, // beedrill
    18: { speed: 91 }, // pidgeot
    25: { defense: 30, 'special-defense': 40 }, // pikachu
    26: { speed: 100 }, // raichu
    31: { attack: 82 }, // nidoqueen
    34: { attack: 92 }, // nidoking
    36: { 'special-attack': 85 }, // clefable
    40: { 'special-attack': 75 }, // wigglytuff
    45: { 'special-attack': 100 }, // vileplume
    62: { attack: 85 }, // poliwrath
    65: { 'special-defense': 85 }, // alakazam
    71: { 'special-defense': 60 }, // victreebel
    76: { attack: 110 }, // golem
    181: { defense: 75 }, // ampharos
    182: { defense: 85 }, // bellossom
    184: { 'special-attack': 50 }, // azumarill
    189: { 'special-defense': 85 }, // jumpluff
    267: { 'special-attack': 90 }, // beautifly
    295: { 'special-defense': 63 }, // exploud
    398: { 'special-defense': 50 }, // staraptor
    407: { defense: 55 }, // roserade
    508: { attack: 100 }, // stoutland
    521: { attack: 105 }, // unfezant
    526: { 'special-defense': 70 }, // gigalith
    537: { attack: 85 }, // seismitoad
    542: { 'special-defense': 70 }, // leavanny
    545: { attack: 90 }, // scolipede
    553: { defense: 70 }, // krookodile
  },
  6: {
    24: { attack: 85 }, // arbok
    51: { attack: 80 }, // dugtrio
    83: { attack: 65 }, // farfetchd
    85: { speed: 100 }, // dodrio
    101: { speed: 140 }, // electrode
    103: { 'special-defense': 65 }, // exeggutor
    164: { 'special-attack': 76 }, // noctowl
    168: { 'special-defense': 60 }, // ariados
    211: { defense: 75 }, // qwilfish
    219: { hp: 50, 'special-attack': 80 }, // magcargo
    222: { hp: 55, defense: 85, 'special-defense': 85 }, // corsola
    226: { hp: 65 }, // mantine
    277: { 'special-attack': 50 }, // swellow
    279: { 'special-attack': 85 }, // pelipper
    284: { 'special-attack': 80, speed: 60 }, // masquerain
    301: { speed: 70 }, // delcatty
    313: { defense: 55, 'special-defense': 75 }, // volbeat
    314: { defense: 55, 'special-defense': 75 }, // illumise
    337: { hp: 70 }, // lunatone
    338: { hp: 70 }, // solrock
    358: { hp: 65, defense: 70, 'special-defense': 80 }, // chimecho
    527: { hp: 55 }, // woobat
    558: { attack: 95 }, // crustle
    614: { attack: 110 }, // beartic
    615: { hp: 70, defense: 30 }, // cryogonal
    10037: { 'special-defense': 95 }, // alakazam-mega
  },
  7: {
    199: { 'special-defense': 110 }, // slowking
    681: { defense: 150, 'special-defense': 150 }, // aegislash-shield
    10026: { attack: 150, 'special-attack': 150 }, // aegislash-blade
  },
  8: {
    488: { defense: 120, 'special-defense': 130 }, // cresselia
    888: { attack: 130 }, // zacian
    889: { attack: 130 }, // zamazenta
    10188: { attack: 170 }, // zacian-crowned
    10189: { attack: 130, defense: 145, 'special-defense': 145 }, // zamazenta-crowned
  },
}

/** Gen 1 had one Special stat (Bulbasaur to Mew) */
const GEN1_SPECIAL = [
  65, 80, 100, 50, 65, 85, 50, 65, 85, 20, 25, 80, 20, 25, 45, 35, 50, 70, 25, 50, 31, 61, 40, 65, 50,
  90, 30, 55, 40, 55, 75, 40, 55, 75, 60, 85, 65, 100, 25, 50, 40, 75, 75, 85, 100, 55, 80, 40, 90, 45,
  70, 40, 65, 50, 80, 35, 60, 50, 80, 40, 50, 70, 105, 120, 135, 35, 50, 65, 70, 85, 100, 100, 120, 30, 45,
  55, 65, 80, 40, 80, 95, 120, 58, 35, 60, 70, 95, 40, 65, 45, 85, 100, 115, 130, 30, 90, 115, 25, 50, 55,
  80, 60, 125, 40, 50, 35, 35, 60, 60, 85, 30, 45, 105, 100, 40, 70, 95, 50, 80, 70, 100, 100, 55, 95, 85,
  85, 55, 70, 20, 100, 95, 48, 65, 110, 110, 110, 75, 90, 115, 45, 70, 60, 65, 125, 125, 125, 50, 70, 100, 154,
  100,
]

/**
 * A Pokémon's base stats in a generation's games, in PokéAPI's order and with
 * its names; in Gen 1, `special` takes the place of the two special stats.
 */
export function statsAsOf(data: Pick<PokemonData, 'id' | 'stats'>, generation: number): PokemonData['stats'] {
  const past: Changes = {}
  // Newest first, so what a stat was in the nearest later generation wins
  for (const gen of Object.keys(PAST_STATS).map(Number).sort((a, b) => b - a)) {
    if (gen >= generation) Object.assign(past, PAST_STATS[gen][data.id])
  }
  const stats = data.stats.map((s) => ({ ...s, base_stat: past[s.stat.name as keyof Changes] ?? s.base_stat }))
  const special = generation === 1 ? GEN1_SPECIAL[data.id - 1] : undefined
  if (special === undefined) return stats
  return stats.filter((s) => s.stat.name !== 'special-defense')
    .map((s) => (s.stat.name === 'special-attack' ? { base_stat: special, stat: { name: 'special' } } : s))
}
