/** What a wild encounter needs there, as the player meets it. Fishing is added to every Surf place once postgame is on. */
export type WildMethod = 'Grass' | 'Cave' | 'Deep sand' | 'Marsh' | 'Indoors' | 'Bridge shadows' | 'Surf'

export type Point = [x: number, y: number]

/**
 * One place on a game's map. What can be caught comes from the game's encounter list: `routes` are its wild
 * encounters, and gifts and statics are the ones whose `place` is this name.
 */
export interface MapArea {
  name: string
  /** A town is a circle and any other place a square. Unset for a road. */
  kind?: 'town' | 'wild'
  small?: boolean
  /** Where it is on the map, in the game's own town map pixels */
  at?: Point
  /** A route or bridge instead: the road's line, under the markers at its ends */
  path?: Point[]
  /** Which side of the place its name is on */
  side: 'n' | 'e' | 's' | 'w'
  /** The point the name is beside, where it isn't the place itself or the middle of its road */
  label?: Point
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

/** A road with no place of its own. Shown only with every place in `with`. */
export interface MapLink { path: Point[]; tunnel?: boolean; with: string[] }

/** The land drawn under a map */
export interface MapScenery {
  /** Outlines, smoothed when drawn */
  land: Point[][]
  desert: Point[][]
  mountains: Point[][]
  rivers: { path: Point[]; width: number }[]
}

export interface GameMap {
  /** Width and height, in the same pixels as the places */
  size: Point
  areas: MapArea[]
  links: MapLink[]
  scenery: MapScenery
  /** The run's one Hidden Grotto encounter, wherever it's found */
  grottoRoute?: string
  /** Where Surf comes from, for places that are only partly reached on foot */
  surfRoute?: string
}

// Laid out like the in-game town map. Guidance Chamber, Underground Ruins and Nature Preserve aren't on that
// map, so they're put by the places they're reached from.
// Encounter methods and Hidden Grottos are from PokéAPI's Black 2/White 2 data.
const UNOVA_B2W2: GameMap = {
  size: [256, 168],
  scenery: {
    land: [
      [[-200, -200], [420, -200], [276, 4], [256, 18], [247, 27], [243, 36], [238, 43], [235, 51], [231, 59], [230, 68], [227, 78], [224, 86], [221, 93], [223, 100], [231, 106], [242, 110], [250, 117], [253, 132], [249, 148], [241, 158], [235, 166], [226, 165], [223, 156], [221, 148], [212, 144], [199, 143], [191, 137], [186, 127], [185, 119], [190, 113], [189, 106], [181, 100], [177, 95], [165, 95], [168, 103], [171, 113], [167, 125], [162, 134], [163, 146], [155, 152], [146, 158], [136, 162], [125, 161], [115, 155], [111, 146], [109, 134], [109, 114], [111, 105], [107, 97], [101, 94], [93, 94], [90, 99], [92, 106], [88, 114], [82, 120], [76, 127], [72, 135], [63, 142], [48, 147], [38, 153], [32, 161], [29, 190], [-200, 400]],
      [[69, 146], [74, 142], [79, 146], [74, 151]],
      [[94, 160], [99, 155], [104, 160], [99, 165]],
    ],
    desert: [
      [[111, 97], [164, 97], [169, 112], [165, 121], [150, 122], [134, 125], [113, 121], [110, 110]],
      [[191, 40], [212, 42], [216, 52], [230, 62], [227, 78], [221, 92], [208, 92], [212, 74], [202, 58], [180, 58], [176, 48]],
    ],
    mountains: [
      [[48, 66], [66, 47], [78, 57], [88, 72], [90, 86], [74, 88], [58, 76]],
      [[24, 88], [40, 80], [56, 88], [72, 100], [80, 112], [60, 110], [38, 102]],
      [[32, 57], [54, 40], [66, 37], [62, 48], [44, 60]],
      [[176, 66], [190, 58], [206, 56], [214, 68], [206, 84], [194, 92], [180, 84]],
      [[160, -8], [184, -8], [184, 14], [170, 24], [158, 16]],
    ],
    rivers: [
      { path: [[95, -6], [97, 10], [100, 17], [99, 28], [105, 42]], width: 2 },
      { path: [[104, 39], [109, 48]], width: 5 },
      { path: [[109, 48], [104, 60], [101, 71], [97, 80], [98, 92]], width: 7 },
      { path: [[144, -6], [142, 12], [142, 30], [151, 41], [161, 45]], width: 2 },
      { path: [[158, 44], [164, 50]], width: 5 },
      { path: [[164, 50], [165, 60], [165, 74], [166, 84], [169, 92]], width: 7 },
    ],
  },
  grottoRoute: 'hidden-grotto-b2w2',
  surfRoute: 'aspertia-city',
  areas: [
    // Southwest
    { name: 'Aspertia City', kind: 'town', at: [14, 152], side: 'e', routes: ['aspertia-city'], wild: ['Surf'] },
    { name: 'Route 19', path: [[14, 152], [14, 131], [33, 127]], side: 'w', routes: ['route-19-unova'], wild: ['Grass', 'Surf'] },
    { name: 'Floccesy Town', kind: 'town', at: [33, 127], side: 's' },
    { name: 'Route 20', path: [[33, 127], [69, 127]], side: 's', routes: ['route-20-unova'], wild: ['Grass', 'Surf'], notes: ['The way east opens after Cheren.'] },
    { name: 'Floccesy Ranch', kind: 'wild', at: [41, 118], side: 'n', routes: ['floccesy-ranch'], wild: ['Grass', 'Surf'], grottos: 1 },
    { name: 'Virbank City', kind: 'town', at: [69, 127], side: 'e', routes: ['virbank-city'], wild: ['Surf'], opensWith: 'virbank-complex', notes: ['HM Cut, from Roxie.'] },
    { name: 'Virbank Complex', kind: 'wild', at: [64, 138], side: 'w', routes: ['virbank-complex'], wild: ['Grass', 'Surf'] },
    { name: 'Pokéstar Studios', kind: 'town', at: [64, 115], side: 'e', small: true, opensWith: 'route-4-b2w2' },
    // Center
    { name: 'Castelia City', kind: 'town', at: [132, 130], side: 's', routes: ['castelia-city-b2w2'], wild: ['Grass'], notes: ['By ferry from Virbank City.', 'The grass is in the Empty Lot, reached through Castelia Sewers.'] },
    { name: 'Castelia Sewers', kind: 'wild', at: [155, 143], side: 's', routes: ['castelia-sewers'], wild: ['Cave', 'Surf'], notes: ['HM Strength, from Hugh.'] },
    { name: 'Relic Passage', kind: 'wild', at: [105, 118], side: 's', routes: ['relic-passage'], wild: ['Cave', 'Surf'], notes: ['The Castelia Sewers end opens first. The rest is reached from the PWT, after Clay.'] },
    { name: 'Route 4', path: [[132, 91], [132, 130]], side: 'e', routes: ['route-4-b2w2'], wild: ['Deep sand', 'Surf'], notes: ['Crustle block the way north until Colress moves them.'] },
    { name: 'Desert Resort', path: [[115, 104], [130.4, 104]], side: 's', routes: ['desert-resort-b2w2'], wild: ['Deep sand'] },
    { name: 'Relic Castle', kind: 'wild', at: [115, 104], side: 'n', routes: ['relic-castle-b2w2'], wild: ['Deep sand'], notes: ['The lower floors, with Volcarona, are reached through Relic Passage after Clay.'] },
    { name: 'Nimbasa City', kind: 'town', at: [132, 91], side: 'n', opensWith: 'route-16-b2w2' },
    { name: 'Route 16', path: [[132, 91], [150, 91]], side: 's', label: [144.5, 91], routes: ['route-16-b2w2'], wild: ['Grass'] },
    { name: 'Lostlorn Forest', kind: 'wild', at: [146, 84], side: 'n', routes: ['lostlorn-forest-b2w2'], wild: ['Grass', 'Surf'], grottos: 1 },
    { name: 'Route 5', path: [[114, 91], [132, 91]], side: 'n', label: [120, 91], routes: ['route-5-b2w2'], wild: ['Grass'], grottos: 1, notes: ['HM Fly, from Bianca.'] },
    // West
    { name: 'Driftveil Drawbridge', path: [[73, 91], [94, 91], [96, 89], [112, 89], [114, 91]], side: 's', routes: ['driftveil-drawbridge'], wild: ['Bridge shadows'] },
    { name: 'Driftveil City', kind: 'town', at: [73, 91], side: 'w', opensWith: 'route-6-b2w2' },
    { name: 'PWT', kind: 'town', at: [77, 102], side: 'w', small: true, opensWith: 'route-7-b2w2', notes: ['Team Plasma\'s frigate docks here after Clay.'] },
    { name: 'Route 6', path: [[40, 67], [73, 91]], side: 'w', label: [63, 84], routes: ['route-6-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, disguised: 'Foongus', notes: ['HM Surf, from Cheren, after Clay and the Plasma Frigate at the PWT.'] },
    { name: 'Mistralton Cave', kind: 'wild', at: [64, 71], side: 'w', routes: ['mistralton-cave-b2w2'], wild: ['Cave'], notes: ['Across the water from Route 6, so it needs Surf.'] },
    { name: 'Guidance Chamber', kind: 'wild', at: [61, 57], side: 's', routes: ['guidance-chamber'], wild: ['Cave'], notes: ['At the top of Mistralton Cave. Needs Surf and Strength.'] },
    { name: 'Chargestone Cave', kind: 'wild', at: [42, 80], side: 'w', routes: ['chargestone-cave-b2w2'], wild: ['Cave'], notes: ['Bianca blocks the way through until Clay is beaten.'] },
    { name: 'Mistralton City', kind: 'town', at: [40, 67], side: 'w', opensWith: 'route-7-b2w2' },
    { name: 'Route 7', path: [[40, 67], [73, 43]], side: 'w', label: [49, 57.5], routes: ['route-7-b2w2'], wild: ['Grass'], grottos: 1, disguised: 'Foongus' },
    { name: 'Celestial Tower', kind: 'wild', at: [54, 50], side: 'w', routes: ['celestial-tower'], wild: ['Indoors'] },
    // East
    { name: 'Lentimas Town', kind: 'town', at: [187, 67], side: 'w', opensWith: 'strange-house', notes: ['By plane from Mistralton City, after Skyla.'] },
    { name: 'Strange House', kind: 'wild', at: [198, 59], side: 'w', routes: ['strange-house'], wild: ['Indoors'] },
    { name: 'Reversal Mountain', kind: 'wild', at: [206, 67], side: 's', label: [208, 67], routes: ['reversal-mountain'], wild: ['Grass', 'Cave'] },
    { name: 'Undella Town', kind: 'town', at: [223, 67], side: 's', label: [227, 67], routes: ['undella-town-b2w2'], wild: ['Surf'] },
    { name: 'Undella Bay', kind: 'wild', at: [242, 63], side: 'n', routes: ['undella-bay-b2w2'], wild: ['Surf'] },
    { name: 'Seaside Cave', kind: 'wild', at: [235, 53], side: 'w', routes: ['seaside-cave'], wild: ['Cave', 'Surf'], notes: ['Reached with Surf from Undella Bay. Only the entrance is open until Team Plasma leaves Opelucid City.'] },
    { name: 'Route 14', path: [[223, 67], [189, 91]], side: 'e', label: [204, 81], routes: ['route-14-b2w2'], wild: ['Grass', 'Surf'], notes: ['On foot, south along Undella Town\'s beach.'] },
    { name: 'Abundant Shrine', kind: 'wild', at: [197, 77], side: 'w', routes: ['abundant-shrine-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, notes: ['Up the waterfalls on Route 14, so it needs Waterfall.'] },
    { name: 'Route 13', path: [[189, 43], [223, 67]], side: 'e', label: [203, 53], routes: ['route-13-b2w2'], wild: ['Grass', 'Surf'], grottos: 2 },
    { name: 'Lacunosa Town', kind: 'town', at: [189, 43], side: 'n', opensWith: 'route-13-b2w2' },
    { name: 'Route 12', path: [[171, 43], [189, 43]], side: 's', label: [177, 43], routes: ['route-12-b2w2'], wild: ['Grass'] },
    { name: 'Village Bridge', path: [[150, 43], [152, 41], [168, 41], [170, 43]], side: 'n', routes: ['village-bridge-b2w2'], wild: ['Grass', 'Surf'] },
    { name: 'Route 11', path: [[132, 43], [150, 43]], side: 's', label: [144.5, 43], routes: ['route-11-b2w2'], wild: ['Grass', 'Surf'], disguised: 'Amoonguss' },
    { name: 'Opelucid City', kind: 'town', at: [132, 43], side: 'n', opensWith: 'route-9-b2w2' },
    { name: 'Route 9', path: [[114, 43], [132, 43]], side: 's', label: [120, 43], routes: ['route-9-b2w2'], wild: ['Grass'], grottos: 1 },
    { name: 'Humilau City', kind: 'town', at: [235, 36], side: 'n', routes: ['humilau-city'], wild: ['Surf'], notes: ['Through the Marine Tube from Undella Town.'] },
    { name: 'Route 21', path: [[235, 36], [235, 53]], side: 'e', routes: ['route-21-unova'], wild: ['Surf'] },
    { name: 'Route 22', path: [[208, 36], [235, 36]], side: 'n', label: [219, 36], routes: ['route-22-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, disguised: 'Amoonguss' },
    { name: 'Giant Chasm', kind: 'wild', at: [208, 36], side: 's', routes: ['giant-chasm-b2w2'], wild: ['Grass', 'Cave', 'Surf'], grottos: 1, notes: ['Team Plasma blocks the inner part and the way to Route 23 until Ghetsis is beaten.'] },
    { name: 'Route 23', path: [[184, 16], [196, 16], [196, 36], [208, 36]], side: 'e', label: [196, 26], routes: ['route-23-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, disguised: 'Amoonguss' },
    { name: 'Victory Road', kind: 'wild', at: [184, 16], side: 'n', routes: ['victory-road-b2w2'], wild: ['Grass', 'Cave', 'Surf'], notes: ['HM Waterfall, from N at the entrance.'] },
    { name: 'Pokémon League', kind: 'town', at: [170, 14], side: 'w', opensWith: 'victory-road-b2w2' },
    // After the Champion
    { name: 'Dragonspiral Tower', kind: 'wild', at: [66, 31], side: 'n', routes: ['dragonspiral-tower-b2w2'], wild: ['Grass', 'Indoors', 'Surf'], postgame: true },
    { name: 'Moor of Icirrus', kind: 'wild', at: [88, 36], side: 'n', routes: ['moor-of-icirrus-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Twist Mountain', kind: 'wild', at: [72, 55], side: 'e', routes: ['twist-mountain-b2w2'], wild: ['Cave'], postgame: true },
    { name: 'Icirrus City', kind: 'town', at: [73, 43], side: 'w', routes: ['icirrus-city-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Route 8', path: [[73, 43], [94, 43]], side: 's', label: [87, 43], routes: ['route-8-b2w2'], wild: ['Marsh', 'Surf'], postgame: true },
    { name: 'Clay Tunnel', kind: 'wild', at: [72, 77], side: 'e', routes: ['clay-tunnel'], wild: ['Cave', 'Surf'], postgame: true },
    { name: 'Underground Ruins', kind: 'wild', at: [72, 66], side: 'e', routes: ['underground-ruins', 'rock-peak-chamber', 'iceberg-chamber', 'iron-chamber'], wild: ['Cave'], postgame: true },
    { name: 'Nature Preserve', kind: 'wild', at: [20, 48], side: 's', routes: ['nature-preserve'], wild: ['Grass', 'Surf'], postgame: true, notes: ['By plane from Mistralton City, once the whole Unova Pokédex has been seen.'] },
    { name: 'Marvelous Bridge', path: [[150, 91], [152, 89], [168, 89], [170, 91]], side: 'n', routes: ['marvelous-bridge-b2w2'], wild: ['Bridge shadows'], postgame: true },
    { name: 'Route 15', path: [[170, 91], [189, 91]], side: 's', label: [177.5, 91], routes: ['route-15-b2w2'], wild: ['Grass'], postgame: true },
    { name: 'Black City', kind: 'town', at: [189, 91], side: 'e', opensWith: 'route-15-b2w2', postgame: true },
    { name: 'Pinwheel Forest', kind: 'wild', at: [194, 125], side: 's', routes: ['pinwheel-forest-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, postgame: true },
    { name: 'Nacrene City', kind: 'town', at: [203, 118], side: 'n', label: [201, 118], opensWith: 'route-3-b2w2', postgame: true },
    { name: 'Route 3', path: [[203, 118], [228, 118]], side: 's', routes: ['route-3-b2w2'], wild: ['Grass', 'Surf'], grottos: 2, postgame: true },
    { name: 'Wellspring Cave', kind: 'wild', at: [215, 110], side: 'n', routes: ['wellspring-cave-b2w2'], wild: ['Cave', 'Surf'], postgame: true },
    { name: 'Striaton City', kind: 'town', at: [228, 118], side: 'n', routes: ['striaton-city-b2w2'], wild: ['Surf'], postgame: true },
    { name: 'Dreamyard', kind: 'wild', at: [239, 118], side: 's', routes: ['dreamyard-b2w2'], wild: ['Grass'], postgame: true },
    { name: 'Route 2', path: [[228, 118], [232, 138]], side: 'w', routes: ['route-2-b2w2'], wild: ['Grass'], grottos: 1, postgame: true },
    { name: 'Accumula Town', kind: 'town', at: [232, 138], side: 'e', opensWith: 'route-1-b2w2', postgame: true },
    { name: 'Route 1', path: [[232, 138], [232, 158]], side: 'e', label: [232, 148], routes: ['route-1-b2w2'], wild: ['Grass', 'Surf'], postgame: true },
    { name: 'Nuvema Town', kind: 'town', at: [232, 158], side: 's', opensWith: 'route-1-b2w2', postgame: true, notes: ['Super Rod, from Cedric Juniper.'] },
    { name: 'Route 17', path: [[214, 158], [232, 158]], side: 's', label: [217.5, 158], routes: ['route-17-b2w2'], wild: ['Surf'], postgame: true },
    { name: 'Route 18', path: [[202, 158], [214, 158]], side: 'w', label: [202, 158], routes: ['route-18-b2w2'], wild: ['Grass', 'Surf'], grottos: 1, postgame: true },
    { name: 'P2 Laboratory', kind: 'wild', at: [214, 151], side: 'w', routes: ['p2-laboratory-b2w2'], wild: ['Grass', 'Surf'], postgame: true },
  ],
  links: [
    { path: [[170, 14], [184, 16]], with: ['Pokémon League', 'Victory Road'] },
    { path: [[187, 67], [223, 67]], with: ['Lentimas Town', 'Undella Town'] },
    { path: [[223, 67], [232, 58], [235, 53]], with: ['Undella Town', 'Seaside Cave'] },
    // The Marine Tube
    { path: [[223, 67], [230, 67], [232, 69], [252, 69], [252, 38], [243, 38], [240, 36], [235, 36]], with: ['Undella Town', 'Humilau City'] },
    { path: [[77, 102], [105, 118], [132, 130], [155, 143]], tunnel: true, with: ['PWT', 'Castelia Sewers'] },
    { path: [[72, 55], [73, 91]], tunnel: true, with: ['Twist Mountain', 'Clay Tunnel'] },
    // Tubeline Bridge
    { path: [[94, 43], [96, 41], [112, 41], [114, 43]], with: ['Route 8', 'Route 9'] },
    // Skyarrow Bridge
    { path: [[132, 130], [146, 128], [152, 124], [187, 118], [203, 118]], with: ['Castelia City', 'Nacrene City'] },
  ],
}

const white2: GameMap = { ...UNOVA_B2W2, areas: UNOVA_B2W2.areas.map((a) => (a.name === 'Black City' ? { ...a, name: 'White Forest' } : a)) }

const MAPS: Record<string, GameMap> = { black2: UNOVA_B2W2, white2 }

/** The map of a run's game, if there is one yet */
export const gameMap = (game: string | undefined): GameMap | undefined => (game ? MAPS[game] : undefined)
