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
export function routesForLocation(locationId: number, routes: RouteInfo[]): RouteInfo[] {
  const name = gen4LocationName(locationId)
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
