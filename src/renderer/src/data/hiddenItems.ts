/** An item with nothing to see on its tile */
export interface HiddenItem {
  item: string
  where: string
  /** HMs needed to reach it */
  needs?: string
  /** When it can be reached, if not all year */
  season?: string
  /** Only in this version */
  only?: 'black2' | 'white2'
  /** Can turn up again after it's picked up */
  returns?: boolean
  postgame?: boolean
}

const hidden = (item: string, where: string, more: Omit<HiddenItem, 'item' | 'where'> = {}): HiddenItem => ({ item, where, ...more })

const BACK = { returns: true }
const SURF = { needs: 'Surf' }
const STRENGTH = { needs: 'Strength' }
const FALLS = { needs: 'Surf and Waterfall' }
const B2 = { only: 'black2' } as const
const W2 = { only: 'white2' } as const
const WINTER = { season: 'Winter only (Apr, Aug, Dec)' }
const NOT_WINTER = { season: 'Not in winter (Apr, Aug, Dec)' }
const WET_SEWERS = { ...SURF, season: 'Spring and summer only (Jan, Feb, May, Jun, Sep, Oct)' }

/**
 * Black 2/White 2's hidden items by the map's place names. Where they are and what they need is from
 * Altissimo's Unova location guide (altissimo1.github.io), in our own words, and compared with Serebii's
 * lists of what the Dowsing MCHN finds.
 */
const UNOVA_B2W2: Record<string, HiddenItem[]> = {
  'Floccesy Town': [hidden('Potion', 'Dead end reached from Route 20', { season: 'Autumn only (Mar, Jul, Nov)' })],
  'Route 19': [hidden('Expert Belt', 'Hill by Floccesy Town', SURF)],
  'Route 20': [
    hidden('Poké Ball', 'Dead end northwest of Hiker Jerome: the left of the two rocks at its top'),
    hidden('Heart Scale', 'East side', SURF),
    hidden('Big Mushroom', 'Ledge by the bridge, at its west end', FALLS),
  ],
  'Virbank City': [hidden('Antidote', 'Blue nursery south of the Pokémon Center: trash can on its west side')],
  'Virbank Complex': [
    hidden('Pearl', 'Outside: end of the path along the water, coming from Virbank City'),
    hidden('Great Ball', 'Inside: bare spot in the grass, southeast of Youngster Masahiro'),
    hidden('TinyMushroom', 'Inside: bare spot in the dark grass to the east', BACK),
  ],
  'Castelia Sewers': [
    hidden('HP Up', 'The part furthest south', WET_SEWERS),
    hidden('Poison Gem', 'Northeast of the HP Up spot', WET_SEWERS),
    hidden('Max Repel', 'Southwest of Janitor Felix', WET_SEWERS),
    hidden('Nugget', 'East of Worker Zack', WET_SEWERS),
    hidden('Ultra Ball', 'Northwest of Worker Scott', WET_SEWERS),
  ],
  'Relic Passage': [
    hidden('Escape Rope', 'Castelia Sewers end: south of the woman Scientist'),
    hidden('Green Shard', 'PWT end: rock by Psychic Tully'),
    hidden('Blue Shard', 'PWT end: rock southwest of Hiker Tobias'),
    hidden('Max Repel', 'PWT end: dead end south of Hiker Tobias'),
    hidden('Red Shard', 'PWT end: rock by Psychic Ena'),
    hidden('Yellow Shard', 'PWT end: rock by Backpacker Annie'),
    hidden('Rock Gem', 'PWT end: the room entered from the south', STRENGTH),
  ],
  'Route 4': [
    hidden('Red Shard', 'Southeast of the vending machine, between the first and second stairs', B2),
    hidden('Hyper Potion', 'Deep sand south of Policeman Neagle', B2),
    hidden('Stardust', 'East of Youngster Sinclair', B2),
    hidden('Yellow Shard', 'Also east of Youngster Sinclair', B2),
    hidden('Green Shard', 'West of Hooligans Rob & Sal', B2),
    hidden('Red Shard', 'Deep sand toward the west end of the street', W2),
    hidden('Stardust', 'Deep sand south of Pokéfan Sachiko', W2),
    hidden('Hyper Potion', 'North of Rich Boy Keenan', W2),
    hidden('Green Shard', 'West of Pokéfan Sachiko', W2),
    hidden('Yellow Shard', 'North of Pokéfan Norbert', W2),
  ],
  'Desert Resort': [
    hidden('Star Piece', 'Deep sand north of Pokémon Ranger Jaden'),
    hidden('Blue Shard', 'Deep sand by Backpacker Clara'),
    hidden('Ground Gem', 'By Psychic Tommy'),
    hidden('Red Shard', 'Deep sand by Backpacker Walt'),
    hidden('Super Repel', 'Northeast: deep sand by the cliff'),
    hidden('Fire Stone', 'South of Backpacker Tami'),
  ],
  'Relic Castle': [
    hidden('Heart Scale', 'B1F: sand pile west of Psychic Low'),
    hidden('Sun Stone', 'Bottom floor: the room before Volcarona\'s'),
  ],
  'Nimbasa City': [
    hidden('Thunderstone', 'By the Pokémon Center'),
    hidden('Revive', 'Trash can by the Ferris wheel'),
  ],
  'Route 16': [hidden('TinyMushroom', 'North of Backpacker Blossom', { ...STRENGTH, ...BACK })],
  'Lostlorn Forest': [
    hidden('Leaf Stone', 'West side of the dead end'),
    hidden('Grass Gem', 'Upper area, in its northwest', FALLS),
  ],
  'Route 5': [hidden('Hyper Potion', 'On the road by Dancer Brian')],
  'Driftveil City': [
    hidden('Ultra Ball', 'Southwest of the statue by the drawbridge'),
    hidden('Rare Bone', 'Dirt pile south of Clay Tunnel', { postgame: true }),
  ],
  'PWT': [
    hidden('Ether', 'Southeast of the way into Relic Passage'),
    hidden('Zinc', 'Trash can north of the fountain'),
  ],
  'Route 6': [
    hidden('TinyMushroom', 'Grass south of the research lab: the one bare tile', BACK),
    hidden('Protein', 'Grass west of the Hiker'),
    hidden('Big Mushroom', 'East of the research lab', { ...SURF, ...BACK }),
  ],
  'Mistralton Cave': [
    hidden('Super Repel', '1F: east of the entrance', STRENGTH),
    hidden('Green Shard', '2F: south of where you come in'),
    hidden('Ultra Ball', '2F: north of where you come in'),
    hidden('Full Heal', '3F: west of where you come in'),
    hidden('Dragon Gem', '3F: dead end north of the old man'),
  ],
  'Chargestone Cave': [
    hidden('Yellow Shard', '1F: under the crystal north of Guitarist Anna'),
    hidden('Hyper Potion', '1F: north of the bridge'),
    hidden('Carbos', '1F: southwest corner, reached from B1F'),
    hidden('Ultra Ball', 'B1F: north of the Nugget Brothers'),
    hidden('Electric Gem', 'B2F: dead end northeast of Ace Trainer Vicky'),
  ],
  'Mistralton City': [
    hidden('Flying Gem', 'Between the two airplanes nearest the Gym'),
    hidden('Iron', 'House east of the Pokémon Center: trash can'),
  ],
  'Route 7': [
    hidden('TinyMushroom', 'Behind Celestial Tower', BACK),
    hidden('Revive', 'Rock southwest of the house in the north'),
  ],
  'Celestial Tower': [hidden('Ghost Gem', '5F: west of the bell\'s platform')],
  'Reversal Mountain': [
    hidden('Elixir', '1F: stalagmite south of the Scientist', B2),
    hidden('Star Piece', '1F: stalagmite east of Battle Girl Chan', B2),
    hidden('Calcium', '1F: end of the dead end south of the Ace Trainers', B2),
    hidden('Blue Shard', '1F: end of the dead end east of Backpacker Kiyo and Hiker Markus', B2),
    hidden('Green Shard', '1F: stalagmite north of Backpacker Kiyo and Hiker Markus', B2),
    hidden('Water Gem', 'B1F: small stalagmite', B2),
    hidden('Elixir', '1F: by the Battle Girl', W2),
    hidden('Star Piece', '1F: rock by the Black Belt', W2),
    hidden('Calcium', '1F: end of the dead end west of the Ace Trainers', W2),
    hidden('Yellow Shard', '1F: rock in the southern dead end west of the Ace Trainers', W2),
    hidden('Red Shard', '1F: rock in the southeast', W2),
    hidden('Fire Gem', 'B1F: rock beside the big rock', W2),
  ],
  'Undella Town': [
    hidden('Shiny Stone', 'In front of the bulldozer'),
    hidden('Heart Scale', 'Southwest of the Pokémon Center', BACK),
    hidden('Pearl', 'South of the gate', BACK),
    hidden('Pearl', 'Southeast of the Berry Juice', BACK),
  ],
  'Undella Bay': [hidden('Heart Scale', 'Sand east of Undella Town\'s Pokémon Center', BACK)],
  'Seaside Cave': [
    hidden('Blue Shard', '1F: south of Pokémon Ranger Mikiko'),
    hidden('Calcium', '1F: rock in the northeast'),
  ],
  'Route 14': [
    hidden('Protein', 'Cliff east of the way into Abundant Shrine', FALLS),
    hidden('Nugget', 'By the waterfall, east of Black Belt Jay', FALLS),
  ],
  'Abundant Shrine': [
    hidden('Calcium', 'East side of the ledge by the pond'),
    hidden('TinyMushroom', 'Southeast of Youngster Wes', BACK),
    hidden('Big Mushroom', 'West of Youngster Jaye', BACK),
    hidden('PP Max', 'East end of the fence that\'s north of the Shiny Stone'),
  ],
  'Route 13': [
    hidden('Pearl', 'Beach north of Fisherman Jones', BACK),
    hidden('Big Pearl', 'Beach north of Parasol Lady Laura', BACK),
    hidden('Zinc', 'Hill by Parasol Lady Laura'),
    hidden('Heart Scale', 'By a rock east of Ace Trainer Miguel', BACK),
    hidden('Heart Scale', 'Rock by the Hyper Potion', BACK),
  ],
  'Route 12': [
    hidden('Max Repel', 'North side, by the dark grass'),
    hidden('Rare Candy', 'East of the highest hill'),
    hidden('Ultra Ball', 'Dark grass, in its northeast'),
  ],
  'Village Bridge': [
    hidden('Big Mushroom', 'Northeast part', BACK),
    hidden('Max Ether', 'Southwest part'),
    hidden('PP Up', 'Trash can in the northwest'),
  ],
  'Route 11': [
    hidden('Max Potion', 'West grass patch, in its far northwest corner'),
    hidden('HP Up', 'Top of the waterfall: ledge on the east', FALLS),
  ],
  'Route 9': [hidden('Dark Gem', 'East of where Challenger\'s Cave used to open')],
  'Humilau City': [
    hidden('Heart Scale', 'By a Swimmer, south of the Lady'),
    hidden('Full Restore', 'Trash can in the hut of the Roughneck who trades a Tangrowth'),
  ],
  'Route 22': [
    hidden('Carbos', 'Cliff in the northwest'),
    hidden('Green Shard', 'The cliff standing alone mid-route'),
  ],
  'Giant Chasm': [
    hidden('Moon Stone', 'Entrance: on the broken bridge'),
    hidden('Max Potion', 'Entrance: grass patch in the south'),
    hidden('Star Piece', 'Cave: rock by the south exit'),
    hidden('Ultra Ball', 'Cave: nook in the northwest corner'),
    hidden('Ice Gem', 'Cave: northeast corner, behind a boulder', STRENGTH),
  ],
  'Route 23': [
    hidden('Rare Candy', 'East of Ace Trainer Juliet'),
    hidden('Star Piece', 'Rock southeast of Black Belt Luke'),
    hidden('Ultra Ball', 'Dead end where the forest starts', { needs: 'Cut' }),
    hidden('Yellow Shard', 'Rock south of the boulder puzzle', { needs: 'Cut and Strength' }),
    hidden('PP Up', 'The mountain standing alone', { needs: 'Cut and Strength' }),
  ],
  'Victory Road': [
    hidden('Iron', 'Maze south of the Pokémon Center: a dead end'),
    hidden('Dusk Stone', 'Maze south of the Pokémon Center: rock in a dead end'),
    hidden('Full Restore', '2F: rock east of Veteran Abraham'),
    hidden('Max Revive', '2F: by the southeast way in'),
    hidden('Max Elixir', '2F, back part: east side', SURF),
    hidden('Rare Candy', 'Second outdoor part: rock east of Battle Girl Chalina'),
    hidden('Normal Gem', 'Second outdoor part: rock west of Ace Trainer Carroll'),
    hidden('Red Shard', 'North cave: in a rock'),
  ],
  // After the Champion
  'Clay Tunnel': [
    hidden('Blue Shard', 'Rock in the corner northwest of Hiker Teppei'),
    hidden('Full Heal', 'Down the stairs east of Hiker Morgann'),
    hidden('Steel Gem', 'Second room: rock on the pond\'s island', SURF),
    hidden('Water Stone', 'Second room: rock in the southwest of the pond'),
    hidden('Iron', 'Rock east of a pond', SURF),
    hidden('Big Nugget', 'Rock by the way into Underground Ruins'),
  ],
  'Twist Mountain': [
    hidden('Rare Bone', 'Rock south of the Dusk Ball', NOT_WINTER),
    hidden('Full Restore', 'Outside: trash can by the vending machine', NOT_WINTER),
    hidden('Ultra Ball', 'Veteran Chloris\'s cave: southwest corner'),
    hidden('Yellow Shard', 'Rock south of Worker Patton'),
    hidden('Rare Candy', 'Northeast of Worker Ryan', WINTER),
  ],
  'Dragonspiral Tower': [
    hidden('Red Shard', '2F: rock in the north'),
    hidden('Comet Shard', '7F: northeast corner'),
  ],
  'Moor of Icirrus': [
    hidden('TinyMushroom', 'West side: gap between the trees', BACK),
    hidden('Dawn Stone', 'By the trees southwest of Fisherman Eustace'),
    hidden('Big Mushroom', 'Gap between the trees west of Fisherman Arnold', BACK),
  ],
  'Route 8': [
    hidden('Max Repel', 'Between Fisherman Ryder and Parasol Lady Tyra (in winter, this needs Surf)'),
    hidden('Rare Candy', 'Northwest of Icirrus City'),
  ],
  'Route 15': [
    hidden('HP Up', 'Behind a rock east of Backpacker Talon'),
    hidden('Ultra Ball', 'By the dark grass', STRENGTH),
  ],
  'Pinwheel Forest': [
    hidden('Ultra Ball', 'Outside: behind the fence, east of School Kid Keston'),
    hidden('Max Elixir', 'Outside: puddle by Ace Trainer Kelsey'),
    hidden('Fighting Gem', 'Outside: east ledge, northwest of Battle Girl Lee'),
    hidden('Rare Candy', 'Forest: river\'s edge, east of the bridge'),
    hidden('Ultra Ball', 'Forest: grass by Youngster Keita'),
    hidden('BalmMushroom', 'Forest: west of Lass Helia and Youngster Henley', BACK),
    hidden('Green Shard', 'Forest: by the riverside dark grass, east of the bridge'),
    hidden('Bug Gem', 'Forest: northeast of Youngster Nicholas'),
  ],
  'Nacrene City': [hidden('PP Up', 'West end of the railroad tracks')],
  'Route 3': [
    hidden('Ultra Ball', 'West of Fisherman Mack', SURF),
    hidden('Nugget', 'Ledge by Lass Shannon'),
    hidden('Rare Candy', 'Sandbox west of the Day Care'),
  ],
  'Wellspring Cave': [
    hidden('Carbos', 'B1F: east of Black Belt Thomas'),
    hidden('Max Revive', 'B1F: east of Veteran Shaun'),
    hidden('Ultra Ball', 'B1F: southwest of Veteran Shaun'),
  ],
  'Striaton City': [
    hidden('PP Up', 'East of the way to Route 3', SURF),
    hidden('Full Restore', 'By the fountain, west of the running girl'),
  ],
  'Dreamyard': [
    hidden('PP Up', 'South part: northwest of the east stairs'),
    hidden('Psychic Gem', 'Northwest, by the west stairs: the eastern dark grass patch'),
  ],
  'Route 2': [
    hidden('PP Max', 'By the Lass behind the small tree', { needs: 'Cut' }),
    hidden('Max Revive', 'On the road, between the two ledges'),
  ],
  'Accumula Town': [hidden('Max Repel', 'Trash can by the benches')],
  'Route 1': [
    hidden('Ultra Ball', 'North of the second grass patch'),
    hidden('Protein', 'Middle dark grass patch', SURF),
  ],
  'Nuvema Town': [hidden('Zinc', 'Southwest of Hilbert or Hilda\'s house')],
  'Route 17': [
    hidden('Blue Shard', 'Southwest of Fisherman Lydon'),
    hidden('Shoal Salt', 'The L-shaped shallows', BACK),
    hidden('Shoal Shell', 'Shallows southwest of P2 Laboratory', BACK),
  ],
  'Route 18': [
    hidden('Pearl', 'Beach southeast of the Battle Girl', BACK),
    hidden('Pearl String', 'Rock on the west shore'),
    hidden('Rare Candy', 'Southwest of Black Belt Zachary', STRENGTH),
    hidden('Heart Scale', 'Down the stairs east of the Magma Stone'),
    hidden('PP Max', 'West of the Iron'),
    hidden('Prism Scale', 'East beach', BACK),
  ],
}

const HIDDEN: Record<string, Record<string, HiddenItem[]>> = { black2: UNOVA_B2W2, white2: UNOVA_B2W2 }

/** The hidden items at a place on a game's map */
export const hiddenItemsAt = (game: string, place: string, postgame: boolean): HiddenItem[] =>
  (HIDDEN[game]?.[place] ?? []).filter((h) => (!h.only || h.only === game) && (!h.postgame || postgame))
