import { getGameById, type RouteInfo } from './games'
import type { Ruleset, Run } from '../types'

/**
 * Gen 4 location IDs as stored in a Pokémon's "met location" (one list for all
 * five games; 112–125 are Platinum additions, HeartGold and SoulSilver add the rest). Used to work out which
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
  // 126–234: HeartGold and SoulSilver
  'New Bark Town', 'Cherrygrove City', 'Violet City', 'Azalea Town', 'Cianwood City', 'Goldenrod City',
  'Olivine City', 'Ecruteak City', 'Mahogany Town', 'Lake of Rage', 'Blackthorn City', 'Mt. Silver',
  'Pallet Town', 'Viridian City', 'Pewter City', 'Cerulean City', 'Lavender Town', 'Vermilion City',
  'Celadon City', 'Fuchsia City', 'Cinnabar Island', 'Indigo Plateau', 'Saffron City',
  // 149–196: Route 1–48
  ...Array.from({ length: 48 }, (_, i) => `Route ${1 + i}`),
  "Diglett's Cave", 'Mt. Moon', 'Cerulean Cave', 'Rock Tunnel', 'Power Plant', 'Safari Zone',
  'Seafoam Islands', 'Sprout Tower', 'Bell Tower', 'Burned Tower', 'National Park', 'Radio Tower',
  'Ruins of Alph', 'Union Cave', 'Slowpoke Well', 'Lighthouse', 'Team Rocket HQ', 'Ilex Forest',
  'Goldenrod Tunnel', 'Mt. Mortar', 'Ice Path', 'Whirl Islands', 'Mt. Silver Cave', 'Dark Cave',
  'Victory Road', "Dragon's Den", 'Tohjo Falls', 'Viridian Forest', 'Pokéathlon Dome', 'S.S. Aqua',
  'Safari Zone Gate', 'Cliff Cave', 'Frontier Access', 'Bellchime Trail', 'Sinjoh Ruins', 'Embedded Tower',
  'Pokéwalker', 'Cliff Edge Gate',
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

/**
 * Gen 6 location IDs (X / Y, and Omega Ruby / Alpha Sapphire from 170 on;
 * both use the one list). Places have even IDs; an odd ID is the place
 * before it under its other name (Route 1's "Vaniville Pathway"), so the
 * table holds every other ID: the name of ID n is at n >> 1. From the games'
 * location-name table, as PKHeX has it.
 */
const GEN6_LOCATIONS: (string | null)[] = [
  null, 'Mystery Zone', 'Faraway Place', 'Vaniville Town', 'Route 1', 'Aquacorde Town', 'Route 2', 'Santalune Forest',
  'Route 3', 'Santalune City', 'Route 4', 'Lumiose City', 'Prism Tower', 'Lysandre Labs', 'Route 5', 'Camphrier Town',
  'Shabboneau Castle', 'Route 6', 'Parfum Palace', 'Route 7', 'Cyllage City', 'Route 8', 'Ambrette Town', 'Route 9',
  'Battle Chateau', 'Route 10', 'Geosenge Town', 'Route 11', 'Reflection Cave', 'Shalour City', 'Tower of Mastery', 'Route 12',
  'Coumarine City', 'Route 13', 'Route 14', 'Laverre City', 'Poké Ball Factory', 'Route 15', 'Dendemille Town', 'Route 16',
  null, 'Frost Cavern', 'Route 17', 'Anistar City', 'Route 18', 'Couriway Town', 'Route 19', 'Snowbelle City',
  'Route 20', 'Pokémon Village', 'Route 21', 'Route 22', 'Victory Road', 'Pokémon League', 'Kiloude City', 'Battle Maison',
  'Azure Bay', 'Dendemille Gate', 'Couriway Gate', 'Ambrette Gate', 'Lumiose Gate', 'Shalour Gate', 'Coumarine Gate', 'Laverre Gate',
  'Anistar Gate', 'Snowbelle Gate', 'Glittering Cave', 'Connecting Cave', 'Kalos Power Plant', 'Team Flare Secret HQ', 'Terminus Cave', 'Lost Hotel',
  'Chamber of Emptiness', "Sea Spirit's Den", 'Friend Safari', 'Blazing Chamber', 'Flood Chamber', 'Ironworks Chamber', 'Dragonmark Chamber', 'Radiant Chamber',
  'Pokémon League Gate', 'Lumiose Station', 'Kiloude Station', 'Ambrette Aquarium', 'Unknown Dungeon', 'Littleroot Town', 'Oldale Town', 'Dewford Town',
  'Lavaridge Town', 'Fallarbor Town', 'Verdanturf Town', 'Pacifidlog Town', 'Petalburg City', 'Slateport City', 'Mauville City', 'Rustboro City',
  'Fortree City', 'Lilycove City', 'Mossdeep City', 'Sootopolis City', 'Ever Grande City', 'Pokémon League', 'Route 101', 'Route 102',
  'Route 103', 'Route 104', 'Route 105', 'Route 106', 'Route 107', 'Route 108', 'Route 109', 'Route 110',
  'Route 111', 'Route 112', 'Route 113', 'Route 114', 'Route 115', 'Route 116', 'Route 117', 'Route 118',
  'Route 119', 'Route 120', 'Route 121', 'Route 122', 'Route 123', 'Route 124', 'Route 125', 'Route 126',
  'Route 127', 'Route 128', 'Route 129', 'Route 130', 'Route 131', 'Route 132', 'Route 133', 'Route 134',
  'Meteor Falls', 'Rusturf Tunnel', null, 'Desert Ruins', 'Granite Cave', 'Petalburg Woods', 'Mt. Chimney', 'Jagged Pass',
  'Fiery Path', 'Mt. Pyre', 'Team Aqua Hideout', 'Seafloor Cavern', 'Cave of Origin', 'Victory Road', 'Shoal Cave', 'New Mauville',
  'Sea Mauville', 'Island Cave', 'Ancient Tomb', 'Sealed Chamber', 'Scorched Slab', 'Team Magma Hideout', 'Sky Pillar', 'Battle Resort',
  'Southern Island', 'S.S. Tidal', 'Safari Zone', 'Mirage Forest', 'Mirage Cave', 'Mirage Island', 'Mirage Mountain', 'Trackless Forest',
  'Pathless Plain', 'Nameless Cavern', 'Fabled Cave', 'Gnarled Den', 'Crescent Isle', 'Secret Islet', 'Soaring in the sky', 'Secret Shore',
  'Secret Meadow', 'Secret Base',
]

const GEN6_SPECIAL: Record<number, string> = {
  30001: 'Link Trade', 30002: 'Link Trade', 30003: 'Kanto', 30004: 'Johto', 30005: 'Hoenn', 30006: 'Sinnoh',
  30007: 'Distant Land', 30009: 'Unova', 30010: 'Kalos', 30011: 'Pokémon Link',
  40001: 'Lovely place', 40002: 'Faraway place',
  60001: 'Stranger', 60002: 'Day Care helpers', 60003: 'Treasure hunter', 60004: 'Old hot-springs visitor',
}

export function gen6LocationName(id: number): string | null {
  if (id >= 30000) return GEN6_SPECIAL[id] ?? null
  return GEN6_LOCATIONS[id >> 1] ?? null
}

/** A met-location ID's name in the given generation's list (4, 5 or 6) */
export function locationName(id: number, generation: number | undefined): string | null {
  if (generation === 6) return gen6LocationName(id)
  return generation === 5 ? gen5LocationName(id) : gen4LocationName(id)
}

/** The generation of a run's game (for location names) */
export function runGeneration(run: Run): number | undefined {
  return getGameById(run.game)?.generation
}

/** Location names that the encounter list calls something else */
const ALIASES: Record<string, string[]> = {
  'Ruin Maniac Cave': ['ruin-maniac-tunnel'],
  'Maniac Tunnel': ['ruin-maniac-tunnel'],
  'Mt. Silver': ['mount-silver'],
  'Mt. Silver Cave': ['mount-silver'],
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')

/** Places in some games' lists that have no encounter of their own */
const NON_ENCOUNTER_IDS = new Set([
  'ss-anne', 'silph-co',
  'indigo-plateau', 'indigo-plateau-johto',
  'pokemon-league-hoenn', 'pokemon-league-sinnoh', 'pokemon-league-unova',
  'team-rocket-hq',
  'join-avenue',
  'floaroma-meadow',
  'mt-chimney',
])

/** The game's encounters a run can turn on or off: all but retired ones, and postgame ones only with that setting on */
export function choosableRoutes(run: Run): RouteInfo[] {
  return [...(getGameById(run.game)?.routes ?? [])]
    .sort((a, b) => a.order - b.order)
    .filter((r) => !NON_ENCOUNTER_IDS.has(r.id) && r.only !== 'retired' && (r.only !== 'postgame' || !!run.ruleset.postgameEncounters))
}

type Shown = Pick<Ruleset, 'hiddenEncounters' | 'enabledEncounters'>

/** Whether a choosable encounter is ticked: optional ones are off until turned on, the rest on until turned off */
export const routeShown = (rules: Shown, r: RouteInfo): boolean =>
  !rules.hiddenEncounters?.includes(r.id) && (r.only !== 'optional' || !!rules.enabledEncounters?.includes(r.id))

/** The ruleset fields after ticking or unticking an encounter */
export function withRouteShown(rules: Shown, r: RouteInfo, show: boolean) {
  const without = (ids?: string[]) => (ids ?? []).filter((id) => id !== r.id)
  const optional = r.only === 'optional'
  return {
    hiddenEncounters: show || optional ? without(rules.hiddenEncounters) : [...without(rules.hiddenEncounters), r.id],
    enabledEncounters: show && optional ? [...without(rules.enabledEncounters), r.id] : without(rules.enabledEncounters),
  }
}

/**
 * The run's encounter list, the same everywhere in the app: the game's own (without those turned off,
 * and those off by default unless turned on), then custom ones, with renames applied. An encounter that
 * isn't in the list by default is still there once something is logged on it (`catches`).
 */
export function runRoutes(run: Run, catches: { route_id: string }[]): RouteInfo[] {
  const { addedEncounters, renamedEncounters } = run.ruleset
  const listed = new Set(choosableRoutes(run).filter((r) => routeShown(run.ruleset, r)).map((r) => r.id))
  const hidden = new Set(run.ruleset.hiddenEncounters ?? [])
  const logged = new Set(catches.map((c) => c.route_id))
  return [
    ...[...(getGameById(run.game)?.routes ?? [])].sort((a, b) => a.order - b.order)
      .filter((r) => !hidden.has(r.id) && (listed.has(r.id) || logged.has(r.id))),
    ...(addedEncounters ?? []).map((r) => ({ ...r, order: 9999 })),
  ].map((r) => ({ ...r, name: renamedEncounters?.[r.id] ?? r.name }))
}

/**
 * Encounter routes matching a met location, best first: an exact name match,
 * then variants such as "Route 218 (Old Rod)" or "Lake Verity (Mesprit)", and gifts and statics found there.
 */
export function routesForLocation(locationId: number, routes: RouteInfo[], generation?: number): RouteInfo[] {
  const name = locationName(locationId, generation)
  if (!name) return []
  const aliased = (ALIASES[name] ?? []).map((id) => routes.find((r) => r.id === id)).filter((r): r is RouteInfo => !!r)
  const n = norm(name)
  const exact = routes.filter((r) => norm(r.name) === n)
  const variants = routes.filter((r) => r.name.startsWith(name + ' (') || r.place === name)
  return [...new Set([...aliased, ...exact, ...variants])]
}

/** The route a wild battle at a location counts for: the place's own entry, not a gift's or static's */
export function wildRoute(locationId: number, routes: RouteInfo[], generation?: number): RouteInfo | undefined {
  return routesForLocation(locationId, routes, generation).find((r) => !r.place)
}

/**
 * Gen 6: each run route's met-location ID (the first in the game's list that
 * matches it), for saying where a battle is when it couldn't be read.
 */
export function gen6LocationsForRoutes(routes: RouteInfo[]): Map<string, number> {
  const out = new Map<string, number>()
  GEN6_LOCATIONS.forEach((name, i) => {
    if (!name) return
    for (const r of routesForLocation(i * 2, routes, 6)) if (!out.has(r.id)) out.set(r.id, i * 2)
  })
  return out
}

/** The run's starter route (a gift-starter encounter), if any */
export function starterRoute(routes: RouteInfo[]): RouteInfo | undefined {
  return routes.find((r) => r.id.startsWith('gift-starter'))
}
