/** What a wild encounter needs there, as the player meets it. Fishing is added to every Surf place once postgame is on. */
export type WildMethod = 'Grass' | 'Cave' | 'Deep sand' | 'Marsh' | 'Indoors' | 'Bridge shadows' | 'Surf'

/**
 * One place on a game's map. What can be caught comes from the game's encounter list: `routes` are its wild
 * encounters, and gifts and statics are the ones whose `place` is this name.
 */
export interface MapArea {
  name: string
  kind: 'town' | 'route' | 'wild' | 'sea'
  /** Column and row on the map's grid */
  at: [number, number]
  routes?: string[]
  wild?: WildMethod[]
  /** Places with no wild encounter: the encounter that opens at the same time (unset = open from the start) */
  opensWith?: string
  grottos?: number
  /** A Pokémon that looks like an item on the ground */
  disguised?: string
  notes?: string[]
  postgame?: boolean
}

/** 'way' = not walked: a ferry, a plane or an underwater tunnel */
export type MapLink = [from: string, to: string, kind?: 'way']

export interface GameMap {
  areas: MapArea[]
  links: MapLink[]
  /** The run's one Hidden Grotto encounter, wherever it's found */
  grottoRoute?: string
  /** Where Surf comes from, for places that are only partly reached on foot */
  surfRoute?: string
}

// A schematic of Unova two years on: places are where they are relative to each other, not to scale.
// Encounter methods and Hidden Grottos are from PokéAPI's Black 2/White 2 data.
const UNOVA_B2W2: GameMap = {
  grottoRoute: 'hidden-grotto-b2w2',
  surfRoute: 'aspertia-city',
  areas: [
    // Southwest
    { name: 'Aspertia City', kind: 'town', at: [0, 11], routes: ['aspertia-city'], wild: ['Surf'] },
    { name: 'Route 19', kind: 'route', at: [0, 10], routes: ['route-19-unova'], wild: ['Grass', 'Surf'] },
    { name: 'Floccesy Town', kind: 'town', at: [0, 9] },
    { name: 'Route 20', kind: 'route', at: [1, 9], routes: ['route-20-unova'], wild: ['Grass', 'Surf'], notes: ['The way east opens after Cheren.'] },
    { name: 'Floccesy Ranch', kind: 'wild', at: [1, 8], routes: ['floccesy-ranch'], wild: ['Grass', 'Surf'], grottos: 1 },
    { name: 'Virbank City', kind: 'town', at: [2, 9], routes: ['virbank-city'], wild: ['Surf'], opensWith: 'virbank-complex', notes: ['HM Cut, from Roxie.'] },
    { name: 'Virbank Complex', kind: 'wild', at: [2, 10], routes: ['virbank-complex'], wild: ['Grass', 'Surf'] },
    // Center
    { name: 'Castelia City', kind: 'town', at: [3, 7], routes: ['castelia-city-b2w2'], wild: ['Grass'], notes: ['The grass is in the Empty Lot, reached through Castelia Sewers.'] },
    { name: 'Castelia Sewers', kind: 'wild', at: [3, 8], routes: ['castelia-sewers'], wild: ['Cave', 'Surf'], notes: ['HM Strength, from Hugh.'] },
    { name: 'Relic Passage', kind: 'wild', at: [1, 7], routes: ['relic-passage'], wild: ['Cave', 'Surf'], notes: ['The Castelia Sewers end opens first. The rest is reached from the PWT, after Clay.'] },
    { name: 'Route 4', kind: 'route', at: [3, 6], routes: ['route-4-b2w2'], wild: ['Deep sand', 'Surf'], notes: ['Crustle block the way north until Colress moves them.'] },
    { name: 'Desert Resort', kind: 'wild', at: [2, 6], routes: ['desert-resort-b2w2'], wild: ['Deep sand'] },
    { name: 'Relic Castle', kind: 'wild', at: [2, 7], routes: ['relic-castle-b2w2'], wild: ['Deep sand'], notes: ['The lower floors, with Volcarona, are reached through Relic Passage after Clay.'] },
    { name: 'Nimbasa City', kind: 'town', at: [3, 5], opensWith: 'route-16-b2w2' },
    { name: 'Route 16', kind: 'route', at: [4, 5], routes: ['route-16-b2w2'], wild: ['Grass'] },
    { name: 'Lostlorn Forest', kind: 'wild', at: [4, 4], routes: ['lostlorn-forest-b2w2'], wild: ['Grass', 'Surf'], grottos: 1 },
    { name: 'Route 5', kind: 'route', at: [2, 5], routes: ['route-5-b2w2'], wild: ['Grass'], grottos: 1, notes: ['HM Fly, from Bianca.'] },
    // West
    { name: 'Driftveil Drawbridge', kind: 'sea', at: [1, 5], routes: ['driftveil-drawbridge'], wild: ['Bridge shadows'] },
    { name: 'Driftveil City', kind: 'town', at: [0, 5], opensWith: 'route-6-b2w2' },
    { name: 'PWT', kind: 'town', at: [0, 6], opensWith: 'route-7-b2w2', notes: ['Team Plasma\'s frigate docks here after Clay.'] },
    { name: 'Route 6', kind: 'route', at: [0, 4], routes: ['route-6-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, disguised: 'Foongus', notes: ['HM Surf, from Cheren, after Clay and the Plasma Frigate at the PWT.'] },
    { name: 'Mistralton Cave', kind: 'wild', at: [1, 4], routes: ['mistralton-cave-b2w2'], wild: ['Cave'], notes: ['Across the water from Route 6, so it needs Surf.'] },
    { name: 'Guidance Chamber', kind: 'wild', at: [1, 3], routes: ['guidance-chamber'], wild: ['Cave'], notes: ['At the top of Mistralton Cave. Needs Surf and Strength.'] },
    { name: 'Chargestone Cave', kind: 'wild', at: [0, 3], routes: ['chargestone-cave-b2w2'], wild: ['Cave'], notes: ['Bianca blocks the way through until Clay is beaten.'] },
    { name: 'Mistralton City', kind: 'town', at: [0, 2], opensWith: 'route-7-b2w2' },
    { name: 'Route 7', kind: 'route', at: [0, 1], routes: ['route-7-b2w2'], wild: ['Grass'], grottos: 1, disguised: 'Foongus' },
    { name: 'Celestial Tower', kind: 'wild', at: [0, 0], routes: ['celestial-tower'], wild: ['Indoors'] },
    // East
    { name: 'Lentimas Town', kind: 'town', at: [7, 3], opensWith: 'strange-house', notes: ['By plane from Mistralton City, after Skyla.'] },
    { name: 'Strange House', kind: 'wild', at: [7, 2], routes: ['strange-house'], wild: ['Indoors'] },
    { name: 'Reversal Mountain', kind: 'wild', at: [8, 3], routes: ['reversal-mountain'], wild: ['Grass', 'Cave'] },
    { name: 'Undella Town', kind: 'town', at: [9, 3], routes: ['undella-town-b2w2'], wild: ['Surf'] },
    { name: 'Undella Bay', kind: 'sea', at: [10, 3], routes: ['undella-bay-b2w2'], wild: ['Surf'] },
    { name: 'Seaside Cave', kind: 'wild', at: [10, 2], routes: ['seaside-cave'], wild: ['Cave', 'Surf'], notes: ['Reached with Surf from Undella Bay. Only the entrance is open until Team Plasma leaves Opelucid City.'] },
    { name: 'Route 14', kind: 'route', at: [9, 4], routes: ['route-14-b2w2'], wild: ['Grass', 'Surf'], notes: ['On foot, south along Undella Town\'s beach.'] },
    { name: 'Abundant Shrine', kind: 'wild', at: [8, 4], routes: ['abundant-shrine-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, notes: ['Up the waterfalls on Route 14, so it needs Waterfall.'] },
    { name: 'Route 13', kind: 'route', at: [9, 2], routes: ['route-13-b2w2'], wild: ['Grass', 'Surf'], grottos: 2 },
    { name: 'Lacunosa Town', kind: 'town', at: [9, 1], opensWith: 'route-13-b2w2' },
    { name: 'Route 12', kind: 'route', at: [8, 1], routes: ['route-12-b2w2'], wild: ['Grass'] },
    { name: 'Village Bridge', kind: 'town', at: [7, 1], routes: ['village-bridge-b2w2'], wild: ['Grass', 'Surf'] },
    { name: 'Route 11', kind: 'route', at: [6, 1], routes: ['route-11-b2w2'], wild: ['Grass', 'Surf'], disguised: 'Amoonguss' },
    { name: 'Opelucid City', kind: 'town', at: [5, 1], opensWith: 'route-9-b2w2' },
    { name: 'Route 9', kind: 'route', at: [4, 1], routes: ['route-9-b2w2'], wild: ['Grass'], grottos: 1 },
    { name: 'Humilau City', kind: 'town', at: [10, 0], routes: ['humilau-city'], wild: ['Surf'], notes: ['Through the Marine Tube from Undella Town.'] },
    { name: 'Route 21', kind: 'sea', at: [10, 1], routes: ['route-21-unova'], wild: ['Surf'] },
    { name: 'Route 22', kind: 'route', at: [9, 0], routes: ['route-22-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, disguised: 'Amoonguss' },
    { name: 'Giant Chasm', kind: 'wild', at: [8, 0], routes: ['giant-chasm-b2w2'], wild: ['Grass', 'Cave', 'Surf'], grottos: 1, notes: ['Team Plasma blocks the inner part and the way to Route 23 until Ghetsis is beaten.'] },
    { name: 'Route 23', kind: 'route', at: [7, 0], routes: ['route-23-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, disguised: 'Amoonguss' },
    { name: 'Victory Road', kind: 'wild', at: [6, 0], routes: ['victory-road-b2w2'], wild: ['Grass', 'Cave', 'Surf'], notes: ['HM Waterfall, from N at the entrance.'] },
    { name: 'Pokémon League', kind: 'town', at: [5, 0], opensWith: 'victory-road-b2w2' },
    // After the Champion
    { name: 'Dragonspiral Tower', kind: 'wild', at: [2, 0], routes: ['dragonspiral-tower-b2w2'], wild: ['Grass', 'Indoors', 'Surf'], postgame: true },
    { name: 'Moor of Icirrus', kind: 'wild', at: [3, 0], routes: ['moor-of-icirrus-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Twist Mountain', kind: 'wild', at: [1, 1], routes: ['twist-mountain-b2w2'], wild: ['Cave'], postgame: true },
    { name: 'Icirrus City', kind: 'town', at: [2, 1], routes: ['icirrus-city-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Route 8', kind: 'route', at: [3, 1], routes: ['route-8-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Clay Tunnel', kind: 'wild', at: [1, 2], routes: ['clay-tunnel'], wild: ['Cave', 'Surf'], postgame: true },
    { name: 'Underground Ruins', kind: 'wild', at: [2, 2], routes: ['underground-ruins', 'rock-peak-chamber', 'iceberg-chamber', 'iron-chamber'], wild: ['Cave'], postgame: true },
    { name: 'Nature Preserve', kind: 'wild', at: [2, 3], routes: ['nature-preserve'], wild: ['Grass', 'Surf'], postgame: true, notes: ['By plane from Mistralton City, once the whole Unova Pokédex has been seen.'] },
    { name: 'Marvelous Bridge', kind: 'sea', at: [5, 5], routes: ['marvelous-bridge-b2w2'], wild: ['Bridge shadows'], postgame: true },
    { name: 'Route 15', kind: 'route', at: [7, 5], routes: ['route-15-b2w2'], wild: ['Grass'], postgame: true },
    { name: 'Pinwheel Forest', kind: 'wild', at: [5, 7], routes: ['pinwheel-forest-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, postgame: true },
    { name: 'Nacrene City', kind: 'town', at: [6, 7], opensWith: 'route-3-b2w2', postgame: true },
    { name: 'Route 3', kind: 'route', at: [7, 7], routes: ['route-3-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, postgame: true },
    { name: 'Wellspring Cave', kind: 'wild', at: [7, 8], routes: ['wellspring-cave-b2w2'], wild: ['Cave', 'Surf'], postgame: true },
    { name: 'Striaton City', kind: 'town', at: [8, 7], routes: ['striaton-city-b2w2'], wild: ['Surf'], postgame: true },
    { name: 'Dreamyard', kind: 'wild', at: [8, 6], routes: ['dreamyard-b2w2'], wild: ['Grass'], postgame: true },
    { name: 'Route 2', kind: 'route', at: [8, 8], routes: ['route-2-b2w2'], wild: ['Grass'], grottos: 1, postgame: true },
    { name: 'Route 1', kind: 'route', at: [8, 9], routes: ['route-1-b2w2'], wild: ['Grass', 'Surf'], postgame: true },
    { name: 'Nuvema Town', kind: 'town', at: [8, 10], opensWith: 'route-1-b2w2', postgame: true, notes: ['Super Rod, from Cedric Juniper.'] },
    { name: 'Route 17', kind: 'sea', at: [7, 9], routes: ['route-17-b2w2'], wild: ['Surf'], postgame: true },
    { name: 'Route 18', kind: 'route', at: [6, 9], routes: ['route-18-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, postgame: true },
    { name: 'P2 Laboratory', kind: 'wild', at: [5, 9], routes: ['p2-laboratory-b2w2'], wild: ['Grass', 'Surf'], postgame: true },
  ],
  links: [
    ['Aspertia City', 'Route 19'], ['Route 19', 'Floccesy Town'], ['Floccesy Town', 'Route 20'], ['Route 20', 'Floccesy Ranch'],
    ['Route 20', 'Virbank City'], ['Virbank City', 'Virbank Complex'], ['Virbank City', 'Castelia City', 'way'],
    ['Castelia City', 'Castelia Sewers'], ['Castelia City', 'Route 4'], ['Castelia Sewers', 'Relic Passage'],
    ['Route 4', 'Desert Resort'], ['Desert Resort', 'Relic Castle'], ['Relic Castle', 'Relic Passage'], ['Relic Passage', 'PWT'],
    ['Route 4', 'Nimbasa City'], ['Nimbasa City', 'Route 16'], ['Route 16', 'Lostlorn Forest'], ['Nimbasa City', 'Route 5'],
    ['Route 5', 'Driftveil Drawbridge'], ['Driftveil Drawbridge', 'Driftveil City'], ['Driftveil City', 'PWT'], ['Driftveil City', 'Route 6'],
    ['Route 6', 'Mistralton Cave'], ['Mistralton Cave', 'Guidance Chamber'], ['Route 6', 'Chargestone Cave'],
    ['Chargestone Cave', 'Mistralton City'], ['Mistralton City', 'Route 7'], ['Route 7', 'Celestial Tower'],
    ['Lentimas Town', 'Strange House'], ['Lentimas Town', 'Reversal Mountain'], ['Reversal Mountain', 'Undella Town'],
    ['Undella Town', 'Undella Bay'], ['Undella Bay', 'Seaside Cave'], ['Undella Town', 'Route 14'], ['Route 14', 'Abundant Shrine'],
    ['Undella Town', 'Route 13'], ['Route 13', 'Lacunosa Town'], ['Lacunosa Town', 'Route 12'], ['Route 12', 'Village Bridge'],
    ['Village Bridge', 'Route 11'], ['Route 11', 'Opelucid City'], ['Opelucid City', 'Route 9'],
    ['Seaside Cave', 'Route 21'], ['Route 21', 'Humilau City'], ['Humilau City', 'Route 22'], ['Route 22', 'Giant Chasm'],
    ['Giant Chasm', 'Route 23'], ['Route 23', 'Victory Road'], ['Victory Road', 'Pokémon League'],
    ['Route 7', 'Twist Mountain'], ['Twist Mountain', 'Icirrus City'], ['Icirrus City', 'Dragonspiral Tower'], ['Icirrus City', 'Route 8'],
    ['Route 8', 'Moor of Icirrus'], ['Route 8', 'Route 9'], ['Twist Mountain', 'Clay Tunnel'], ['Clay Tunnel', 'Underground Ruins'],
    ['Mistralton City', 'Nature Preserve', 'way'], ['Route 16', 'Marvelous Bridge'], ['Marvelous Bridge', 'Route 15'], ['Route 15', 'Route 14'],
    ['Castelia City', 'Pinwheel Forest'], ['Pinwheel Forest', 'Nacrene City'], ['Nacrene City', 'Route 3'], ['Route 3', 'Wellspring Cave'],
    ['Route 3', 'Striaton City'], ['Striaton City', 'Dreamyard'], ['Striaton City', 'Route 2'], ['Route 2', 'Route 1'],
    ['Route 1', 'Nuvema Town'], ['Route 1', 'Route 17'], ['Route 17', 'Route 18'], ['Route 18', 'P2 Laboratory'],
  ],
}

const MAPS: Record<string, GameMap> = { black2: UNOVA_B2W2, white2: UNOVA_B2W2 }

/** The map of a run's game, if there is one yet */
export const gameMap = (game: string | undefined): GameMap | undefined => (game ? MAPS[game] : undefined)
