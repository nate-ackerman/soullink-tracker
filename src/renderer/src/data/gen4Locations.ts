import { getGameById, type RouteInfo } from './games'
import type { Run } from '../types'

/**
 * Gen 4 location IDs as stored in a Pokémon's "met location" (Diamond, Pearl
 * and Platinum; 112–125 are Platinum additions). Used to work out which
 * encounter route a Pokémon read from the game was caught on. Written from the
 * games' location-name table; every match is shown to the player and can be
 * changed before anything is logged.
 */
export const GEN4_LOCATIONS: string[] = [
  'Mystery Zone', 'Twinleaf Town', 'Sandgem Town', 'Floaroma Town', 'Solaceon Town', 'Celestic Town',
  'Jubilife City', 'Canalave City', 'Oreburgh City', 'Eterna City', 'Hearthome City', 'Pastoria City',
  'Veilstone City', 'Sunyshore City', 'Snowpoint City', 'Pokémon League',
  // 16–45: Route 201–230
  ...Array.from({ length: 30 }, (_, i) => `Route ${201 + i}`),
  'Oreburgh Mine', 'Valley Windworks', 'Eterna Forest', 'Fuego Ironworks', 'Mt. Coronet', 'Spear Pillar',
  'Great Marsh', 'Solaceon Ruins', 'Victory Road', 'Pal Park', 'Amity Square', 'Ravaged Path',
  'Floaroma Meadow', 'Oreburgh Gate', 'Fullmoon Island', 'Sendoff Spring', 'Turnback Cave', 'Flower Paradise',
  'Snowpoint Temple', 'Wayward Cave', 'Ruin Maniac Cave', 'Maniac Tunnel', 'Trophy Garden', 'Iron Island',
  'Old Chateau', 'Galactic HQ', 'Verity Lakefront', 'Valor Lakefront', 'Acuity Lakefront', 'Spring Path',
  'Lake Verity', 'Lake Valor', 'Lake Acuity', 'Newmoon Island', 'Battle Tower', 'Fight Area',
  'Survival Area', 'Resort Area', 'Stark Mountain', 'Seabreak Path', 'Hall of Origin', 'Verity Cavern',
  'Valor Cavern', 'Acuity Cavern', 'Jubilife TV', 'Pokétch Co.', 'GTS', "Trainers' School",
  'Mining Museum', 'Flower Shop', 'Cycle Shop', 'Contest Hall', 'Poffin House', 'Foreign Building',
  'Pokémon Day Care', 'Veilstone Store', 'Game Corner', 'Canalave Library', 'Vista Lighthouse', 'Sunyshore Market',
  'Pokémon Mansion', 'Footstep House', 'Café', 'Grand Lake', 'Restaurant', 'Battle Park',
  'Battle Frontier', 'Battle Factory', 'Battle Castle', 'Battle Arcade', 'Battle Hall', 'Distortion World',
  'Global Terminal', 'Villa', 'Battleground', "Rotom's Room", 'T.G. Eterna Bldg', 'Iron Ruins',
  'Iceberg Ruins', 'Rock Peak Ruins',
]

const SPECIAL: Record<number, string> = {
  2000: 'Day-Care Couple', 2001: 'Trade', 2002: 'Pokémon Ranger',
  3000: 'Lovely place', 3001: 'Pokémon Ranger', 3002: 'Faraway place', 3003: 'Pokémon Movie',
}

export function gen4LocationName(id: number): string | null {
  return GEN4_LOCATIONS[id] ?? SPECIAL[id] ?? null
}

/**
 * Gen 5 location IDs (Black 2 / White 2; Black / White use the same numbers
 * for the places they share). From the games' location-name table; null where
 * the name isn't a place (the player's home is a name with placeholders).
 */
export const GEN5_LOCATIONS: (string | null)[] = [
  null, 'Mystery Zone', 'Faraway place', null, 'Nuvema Town', 'Accumula Town', 'Striaton City', 'Nacrene City',
  'Castelia City', 'Nimbasa City', 'Driftveil City', 'Mistralton City', 'Icirrus City', 'Opelucid City', 'Route 1', 'Route 2',
  'Route 3', 'Route 4', 'Route 5', 'Route 6', 'Route 7', 'Route 8', 'Route 9', 'Route 10',
  'Route 11', 'Route 12', 'Route 13', 'Route 14', 'Route 15', 'Route 16', 'Route 17', 'Route 18',
  'Dreamyard', 'Pinwheel Forest', 'Desert Resort', 'Relic Castle', 'PWT', 'Chargestone Cave', 'Twist Mountain', 'Dragonspiral Tower',
  'Victory Road', 'Lacunosa Town', 'Undella Town', 'Anville Town', 'Pokémon League', "N's Castle", 'Royal Unova', 'Gear Station',
  'Battle Subway', 'Musical Theater', 'Black City', 'White Forest', 'Unity Tower', 'Wellspring Cave', 'Mistralton Cave', 'Rumination Field',
  'Celestial Tower', 'Moor of Icirrus', 'Shopping Mall', "Challenger's Cave", 'Poké Transfer Lab', 'Giant Chasm', 'Liberty Garden', 'P2 Laboratory',
  'Skyarrow Bridge', 'Driftveil Drawbridge', 'Tubeline Bridge', 'Village Bridge', 'Marvelous Bridge', 'Entralink', 'Abundant Shrine', 'Undella Bay',
  'Lostlorn Forest', 'Trial Chamber', 'Guidance Chamber', 'Entree Forest', 'Nimbasa City', 'Driftveil City', 'Mistralton City', 'Icirrus City',
  'Opelucid City', 'Nuvema Town', 'White Forest', 'Black City', 'Cold Storage', 'Chargestone Cave', 'Twist Mountain', 'Dragonspiral Tower',
  'Giant Chasm', 'Driftveil Drawbridge', 'Tubeline Bridge', 'Village Bridge', 'Marvelous Bridge', 'Route 5', 'Route 6', 'Route 7',
  'Route 8', 'Route 9', 'Route 11', 'Route 12', 'Route 13', 'Route 14', 'Route 15', 'Route 16',
  'Lacunosa Town', 'Undella Town', 'Accumula Gate', 'Undella Gate', 'Nacrene Gate', 'Castelia Gate', 'Nimbasa Gate', 'Opelucid Gate',
  'Black Gate', 'White Gate', 'Bridge Gate', 'Route Gate', 'Abyssal Ruins', 'Aspertia City', 'Virbank City', 'Humilau City',
  'Pokéstar Studios', 'Join Avenue', 'Floccesy Town', 'Lentimas Town', 'Route 19', 'Route 20', 'Route 21', 'Route 22',
  'Route 23', 'Castelia Sewers', 'Floccesy Ranch', 'Virbank Complex', 'Reversal Mountain', 'Strange House', 'Victory Road', 'Plasma Frigate',
  'Relic Passage', 'Clay Tunnel', null, 'White Treehollow', 'Black Tower', 'Seaside Cave', 'Cave of Being', 'Hidden Grotto',
  'Marine Tube', 'Virbank Gate', 'Aspertia Gate', 'Nature Preserve', 'Medal Office', 'Underground Ruins', 'Rock Peak Chamber', 'Iceberg Chamber',
  'Iron Chamber', 'Pledge Grove',
]

const GEN5_SPECIAL: Record<number, string> = {
  30002: 'Link Trade', 30003: 'Link Trade', 30004: 'Kanto', 30005: 'Johto', 30006: 'Hoenn', 30007: 'Sinnoh',
  30008: 'Distant Land', 30014: 'Entralink', 30015: 'Pokémon Dream Radar',
  40001: 'Lovely place', 40002: 'Faraway place',
  60001: 'Stranger', 60002: 'Day-Care Couple', 60003: 'PKMN Breeder',
}

export function gen5LocationName(id: number): string | null {
  return GEN5_LOCATIONS[id] ?? GEN5_SPECIAL[id] ?? null
}

/** A met-location ID's name in the given generation's list (4 or 5) */
export function locationName(id: number, generation: number | undefined): string | null {
  return generation === 5 ? gen5LocationName(id) : gen4LocationName(id)
}

/** Games whose met locations can be matched to the run's routes */
const ROUTE_MATCH_GAMES = new Set(['diamond', 'pearl', 'platinum', 'black', 'white', 'black2', 'white2'])

export function routeMatchingSupported(gameId: string): boolean {
  return ROUTE_MATCH_GAMES.has(gameId)
}

/** The generation of a run's game (for location names) */
export function runGeneration(run: Run): number | undefined {
  return getGameById(run.game)?.generation
}

/** Location names that the encounter list calls something else */
const ALIASES: Record<string, string[]> = {
  'Ruin Maniac Cave': ['ruin-maniac-tunnel'],
  'Maniac Tunnel': ['ruin-maniac-tunnel'],
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')

/** The run's encounter list as the Encounters page shows it (hidden removed, custom added, renames applied). */
export function runRoutes(run: Run): RouteInfo[] {
  const game = getGameById(run.game)
  const hidden = new Set(run.ruleset.hiddenEncounters ?? [])
  const renamed = run.ruleset.renamedEncounters ?? {}
  return [
    ...[...(game?.routes ?? [])].sort((a, b) => a.order - b.order).filter((r) => !hidden.has(r.id)),
    ...(run.ruleset.addedEncounters ?? []).map((r) => ({ ...r, order: 9999 })),
  ].map((r) => ({ ...r, name: renamed[r.id] ?? r.name }))
}

/**
 * Encounter routes matching a met location, best first: an exact name match,
 * then variants such as "Route 218 (Old Rod)" or "Lake Verity (Mesprit)".
 */
export function routesForLocation(locationId: number, routes: RouteInfo[], generation?: number): RouteInfo[] {
  const name = locationName(locationId, generation)
  if (!name) return []
  const aliased = (ALIASES[name] ?? []).map((id) => routes.find((r) => r.id === id)).filter((r): r is RouteInfo => !!r)
  const n = norm(name)
  const exact = routes.filter((r) => norm(r.name) === n)
  const variants = routes.filter((r) => r.name.startsWith(name + ' ('))
  return [...new Set([...aliased, ...exact, ...variants])]
}

/** The run's starter route (a gift-starter encounter), if any */
export function starterRoute(routes: RouteInfo[]): RouteInfo | undefined {
  return routes.find((r) => r.id.startsWith('gift-starter'))
}
