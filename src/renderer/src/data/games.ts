import leagueData from './leagueData.json'

export interface RouteInfo {
  id: string
  name: string
  order: number
  /**
   * Not in the list by default: 'postgame' = only with the run's postgame setting on; 'optional' = off until
   * ticked in Manage Encounters; 'retired' = no longer an encounter, kept so ones already logged still show.
   */
  only?: 'postgame' | 'optional' | 'retired'
  /** Where a gift or static is, as the game names the place (matches a Pokémon's met location) */
  place?: string
}

export interface TrainerPokemon {
  species: string        // PokeAPI slug (e.g. 'geodude', 'mr-mime')
  level: number          // Raw level, before modifier scaling
  ability?: string       // PokeAPI ability slug — omit if unknown
  moves?: string[]       // Up to 4 PokeAPI move slugs — omit to use learnset fallback
  heldItem?: string      // Display string (e.g. 'Sitrus Berry') — omit if none
  starter?: string       // Player starter type this Pokémon belongs to (e.g. 'fire', 'water', 'grass') — omit if always present
}

export interface GymLeader {
  name: string
  city: string
  badge: string
  levelCap: number
  types: string[]
  kind?: 'gym' | 'rival' | 'boss' | 'elite4' | 'champion' | 'other'
  /** Routes accessible before this checkpoint (gates this fight). Optional — only set for games with full checkpoint data. */
  locations?: RouteInfo[]
  team?: TrainerPokemon[]
  /** Path portion of trainer image URL from nuzlocke.data, e.g. '/leaders/frlg-brock'. Full URL: https://img.nuzlocke.app{imageUrl}.webp. A full URL is used as it is, and a list is several trainers side by side. */
  imageUrl?: string | string[]
  /** Only fought on this difficulty (Black 2/White 2 Challenge Mode teams differ). Unset = every difficulty. */
  mode?: Difficulty
}

export type Difficulty = 'normal' | 'challenge'

export interface GameInfo {
  id: string
  name: string
  generation: number
  region: string
  routes: RouteInfo[]
  gymLeaders: GymLeader[]
  /** gymLeaders are already in story order; keep it instead of sorting by level cap. */
  storyOrder?: boolean
  /** The game has a Normal/Challenge Mode choice that changes trainer teams. */
  hasDifficulty?: boolean
  /** The hand-written checkpoints whose `locations` gate routes (gymLeaders may be replaced by full battle data). */
  checkpoints?: GymLeader[]
  /**
   * What a checkpoint's `locations` are: 'after' (default) = places that open once that fight is won;
   * 'before' = places reachable while that fight is next. The first checkpoint's are open from the start either way.
   */
  gating?: 'before' | 'after'
}

interface LeagueBattle {
  nzId: string
  kind: GymLeader['kind']
  name: string
  specialty: string
  imageUrl?: string | string[]
  team: TrainerPokemon[]
  mode?: Difficulty
  /** Only in these game versions (version-exclusive fights); unset = every version. */
  versions?: string[]
}

// ── Gen 1 ─────────────────────────────────────────────────────────────────────

const gen1Routes: RouteInfo[] = [
  { id: 'gift-starter-oak', name: 'Starter (Gift — Prof. Oak)', order: 0 },
  { id: 'route-1', name: 'Route 1', order: 1 },
  { id: 'viridian-city', name: 'Viridian City', order: 2 },
  { id: 'route-22', name: 'Route 22', order: 3 },
  { id: 'route-2', name: 'Route 2', order: 4 },
  { id: 'viridian-forest', name: 'Viridian Forest', order: 5 },
  { id: 'route-3', name: 'Route 3', order: 6 },
  { id: 'route-4', name: 'Route 4', order: 7 },
  { id: 'mt-moon', name: 'Mt. Moon', order: 8 },
  { id: 'cerulean-city', name: 'Cerulean City', order: 9 },
  { id: 'route-24', name: 'Route 24 (Nugget Bridge)', order: 10 },
  { id: 'route-25', name: 'Route 25', order: 11 },
  { id: 'route-5', name: 'Route 5', order: 12 },
  { id: 'route-6', name: 'Route 6', order: 13 },
  { id: 'vermilion-city', name: 'Vermilion City', order: 14 },
  { id: 'ss-anne', name: 'S.S. Anne', order: 15 },
  { id: 'diglett-cave', name: "Diglett's Cave", order: 16 },
  { id: 'route-11', name: 'Route 11', order: 17 },
  { id: 'route-9', name: 'Route 9', order: 18 },
  { id: 'route-10', name: 'Route 10', order: 19 },
  { id: 'rock-tunnel', name: 'Rock Tunnel', order: 20 },
  { id: 'lavender-town', name: 'Lavender Town', order: 21 },
  { id: 'pokemon-tower', name: 'Pokémon Tower', order: 22 },
  { id: 'route-12', name: 'Route 12', order: 23 },
  { id: 'route-8', name: 'Route 8', order: 24 },
  { id: 'route-7', name: 'Route 7', order: 25 },
  { id: 'celadon-city', name: 'Celadon City', order: 26 },
  { id: 'gift-eevee-celadon', name: 'Eevee (Gift — Celadon Mansion)', order: 27 },
  { id: 'saffron-city', name: 'Saffron City', order: 28 },
  { id: 'silph-co', name: 'Silph Co.', order: 29 },
  { id: 'gift-lapras-silph', name: 'Lapras (Gift — Silph Co. 7F)', order: 30 },
  { id: 'gift-hitmon-dojo', name: 'Hitmonlee / Hitmonchan (Gift — Fighting Dojo)', order: 31 },
  { id: 'route-16', name: 'Route 16', order: 32 },
  { id: 'route-17', name: 'Route 17 (Cycling Road)', order: 33 },
  { id: 'route-18', name: 'Route 18', order: 34 },
  { id: 'fuchsia-city', name: 'Fuchsia City', order: 35 },
  { id: 'safari-zone', name: 'Safari Zone', order: 36 },
  { id: 'route-15', name: 'Route 15', order: 37 },
  { id: 'route-14', name: 'Route 14', order: 38 },
  { id: 'route-13', name: 'Route 13', order: 39 },
  { id: 'power-plant', name: 'Power Plant', order: 40 },
  { id: 'route-19', name: 'Route 19', order: 41 },
  { id: 'route-20', name: 'Route 20', order: 42 },
  { id: 'seafoam-islands', name: 'Seafoam Islands', order: 43 },
  { id: 'cinnabar-island', name: 'Cinnabar Island', order: 44 },
  { id: 'pokemon-mansion', name: 'Pokémon Mansion', order: 45 },
  { id: 'route-21', name: 'Route 21', order: 46 },
  { id: 'route-23', name: 'Route 23', order: 47 },
  { id: 'victory-road', name: 'Victory Road', order: 48 },
  { id: 'indigo-plateau', name: 'Indigo Plateau', order: 49 },
  { id: 'cerulean-cave', name: 'Cerulean Cave', order: 50 },
]

const gen1FRLGRoutes: RouteInfo[] = [
  { id: 'gift-starter-oak', name: 'Starter (Gift — Prof. Oak)', order: 0 },
  { id: 'route-1', name: 'Route 1', order: 1 },
  { id: 'viridian-city', name: 'Viridian City', order: 2 },
  { id: 'route-22', name: 'Route 22', order: 3 },
  { id: 'route-2', name: 'Route 2', order: 4 },
  { id: 'viridian-forest', name: 'Viridian Forest', order: 5 },
  { id: 'route-3', name: 'Route 3', order: 6 },
  { id: 'route-4', name: 'Route 4', order: 7 },
  { id: 'mt-moon', name: 'Mt. Moon', order: 8 },
  { id: 'cerulean-city', name: 'Cerulean City', order: 9 },
  { id: 'route-24', name: 'Route 24 (Nugget Bridge)', order: 10 },
  { id: 'route-25', name: 'Route 25', order: 11 },
  { id: 'route-5', name: 'Route 5', order: 12 },
  { id: 'route-6', name: 'Route 6', order: 13 },
  { id: 'vermilion-city', name: 'Vermilion City', order: 14 },
  { id: 'ss-anne', name: 'S.S. Anne', order: 15 },
  { id: 'diglett-cave', name: "Diglett's Cave", order: 16 },
  { id: 'route-11', name: 'Route 11', order: 17 },
  { id: 'route-9', name: 'Route 9', order: 18 },
  { id: 'route-10', name: 'Route 10', order: 19 },
  { id: 'rock-tunnel', name: 'Rock Tunnel', order: 20 },
  { id: 'lavender-town', name: 'Lavender Town', order: 21 },
  { id: 'pokemon-tower', name: 'Pokémon Tower', order: 22 },
  { id: 'route-12', name: 'Route 12', order: 23 },
  { id: 'route-8', name: 'Route 8', order: 24 },
  { id: 'route-7', name: 'Route 7', order: 25 },
  { id: 'celadon-city', name: 'Celadon City', order: 26 },
  { id: 'gift-eevee-celadon', name: 'Eevee (Gift — Celadon Mansion)', order: 27 },
  { id: 'saffron-city', name: 'Saffron City', order: 28 },
  { id: 'silph-co', name: 'Silph Co.', order: 29 },
  { id: 'gift-lapras-silph', name: 'Lapras (Gift — Silph Co. 7F)', order: 30 },
  { id: 'gift-hitmon-dojo', name: 'Hitmonlee / Hitmonchan (Gift — Fighting Dojo)', order: 31 },
  { id: 'route-16', name: 'Route 16', order: 32 },
  { id: 'route-17', name: 'Route 17 (Cycling Road)', order: 33 },
  { id: 'route-18', name: 'Route 18', order: 34 },
  { id: 'fuchsia-city', name: 'Fuchsia City', order: 35 },
  { id: 'safari-zone', name: 'Safari Zone', order: 36 },
  { id: 'route-15', name: 'Route 15', order: 37 },
  { id: 'route-14', name: 'Route 14', order: 38 },
  { id: 'route-13', name: 'Route 13', order: 39 },
  { id: 'power-plant', name: 'Power Plant', order: 40 },
  { id: 'route-19', name: 'Route 19', order: 41 },
  { id: 'route-20', name: 'Route 20', order: 42 },
  { id: 'seafoam-islands', name: 'Seafoam Islands', order: 43 },
  { id: 'cinnabar-island', name: 'Cinnabar Island', order: 44 },
  { id: 'pokemon-mansion', name: 'Pokémon Mansion', order: 45 },
  { id: 'one-island', name: 'One Island', order: 46 },
  { id: 'two-island', name: 'Two Island', order: 47 },
  { id: 'gift-togepi-two-island', name: 'Togepi Egg (Gift — Two Island)', order: 48 },
  { id: 'three-island', name: 'Three Island', order: 49 },
  { id: 'route-21', name: 'Route 21', order: 50 },
  { id: 'route-23', name: 'Route 23', order: 51 },
  { id: 'victory-road', name: 'Victory Road', order: 52 },
  { id: 'indigo-plateau', name: 'Indigo Plateau', order: 53 },
  { id: 'four-island', name: 'Four Island', order: 54 },
  { id: 'five-island', name: 'Five Island', order: 55 },
  { id: 'six-island', name: 'Six Island', order: 56 },
  { id: 'seven-island', name: 'Seven Island', order: 57 },
  { id: 'cerulean-cave', name: 'Cerulean Cave', order: 58 },
]

const gen1RBGyms: GymLeader[] = [
  { name: 'Blue', city: 'Pallet Town', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Route 22', badge: 'Rival', levelCap: 9, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Route 24', badge: 'Rival (optional)', levelCap: 18, types: [], kind: 'rival' },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 14, types: ['rock', 'ground'],
    team: [{ species: 'geodude', level: 12 }, { species: 'onix', level: 14 }] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 21, types: ['water'],
    team: [{ species: 'staryu', level: 18 }, { species: 'starmie', level: 21 }] },
  { name: 'Blue', city: 'S.S. Anne', badge: 'Rival', levelCap: 20, types: [], kind: 'rival' },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 24, types: ['electric'],
    team: [{ species: 'voltorb', level: 21 }, { species: 'pikachu', level: 18 }, { species: 'raichu', level: 24 }] },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 29, types: ['grass'],
    team: [{ species: 'victreebel', level: 29 }, { species: 'tangela', level: 24 }, { species: 'vileplume', level: 29 }] },
  { name: 'Giovanni', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 29, types: ['ground'], kind: 'boss' },
  { name: 'Blue', city: 'Pokémon Tower', badge: 'Rival', levelCap: 25, types: [], kind: 'rival' },
  { name: 'Koga', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 43, types: ['poison'],
    team: [{ species: 'koffing', level: 37 }, { species: 'muk', level: 39 }, { species: 'koffing', level: 37 }, { species: 'weezing', level: 43 }] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 43, types: ['psychic'],
    team: [{ species: 'kadabra', level: 38 }, { species: 'mr-mime', level: 37 }, { species: 'venomoth', level: 38 }, { species: 'alakazam', level: 43 }] },
  { name: 'Giovanni', city: 'Silph Co.', badge: 'Team Rocket', levelCap: 41, types: ['ground'], kind: 'boss' },
  { name: 'Blue', city: 'Silph Co.', badge: 'Rival', levelCap: 40, types: [], kind: 'rival' },
  { name: 'Blaine', city: 'Cinnabar Island', badge: 'Volcano Badge', levelCap: 47, types: ['fire'],
    team: [{ species: 'growlithe', level: 42 }, { species: 'ponyta', level: 40 }, { species: 'rapidash', level: 42 }, { species: 'arcanine', level: 47 }] },
  { name: 'Giovanni', city: 'Viridian City', badge: 'Earth Badge', levelCap: 50, types: ['ground'],
    team: [{ species: 'rhyhorn', level: 45 }, { species: 'dugtrio', level: 42 }, { species: 'nidoqueen', level: 44 }, { species: 'nidoking', level: 45 }, { species: 'rhydon', level: 50 }] },
  { name: 'Blue', city: 'Route 22', badge: 'Rival (Pre-E4)', levelCap: 53, types: [], kind: 'rival' },
  { name: 'Lorelei', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 56, types: ['ice', 'water'], kind: 'elite4',
    team: [{ species: 'dewgong', level: 54 }, { species: 'cloyster', level: 53 }, { species: 'slowbro', level: 54 }, { species: 'jynx', level: 56 }, { species: 'lapras', level: 56 }] },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 58, types: ['fighting', 'rock'], kind: 'elite4',
    team: [{ species: 'onix', level: 53 }, { species: 'hitmonchan', level: 55 }, { species: 'hitmonlee', level: 55 }, { species: 'onix', level: 54 }, { species: 'machamp', level: 58 }] },
  { name: 'Agatha', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 60, types: ['ghost', 'poison'], kind: 'elite4',
    team: [{ species: 'gengar', level: 54 }, { species: 'haunter', level: 53 }, { species: 'gengar', level: 58 }, { species: 'arbok', level: 54 }, { species: 'gengar', level: 60 }] },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 62, types: ['dragon'], kind: 'elite4',
    team: [{ species: 'gyarados', level: 56 }, { species: 'dragonair', level: 54 }, { species: 'dragonair', level: 54 }, { species: 'aerodactyl', level: 60 }, { species: 'dragonite', level: 62 }] },
  { name: 'Blue', city: 'Indigo Plateau', badge: 'Champion', levelCap: 65, types: [], kind: 'champion',
    team: [{ species: 'pidgeot', level: 59 }, { species: 'alakazam', level: 59 }, { species: 'rhydon', level: 61 }, { species: 'arcanine', level: 61 }, { species: 'exeggutor', level: 61 }, { species: 'blastoise', level: 65 }] },
]

const gen1YellowGyms: GymLeader[] = [
  { name: 'Blue', city: 'Pallet Town', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Route 22', badge: 'Rival', levelCap: 9, types: [], kind: 'rival' },
  { name: 'Jessie & James', city: 'Mt. Moon', badge: 'Team Rocket', levelCap: 14, types: ['poison'], kind: 'boss' },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 12, types: ['rock', 'ground'] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 21, types: ['water'] },
  { name: 'Blue', city: 'Route 24', badge: 'Rival', levelCap: 18, types: [], kind: 'rival' },
  { name: 'Blue', city: 'S.S. Anne', badge: 'Rival', levelCap: 20, types: [], kind: 'rival' },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 28, types: ['electric'] },
  { name: 'Jessie & James', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 25, types: ['poison'], kind: 'boss' },
  { name: 'Giovanni', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 29, types: ['ground'], kind: 'boss' },
  { name: 'Jessie & James', city: 'Pokémon Tower', badge: 'Team Rocket', levelCap: 27, types: ['poison'], kind: 'boss' },
  { name: 'Blue', city: 'Pokémon Tower', badge: 'Rival', levelCap: 25, types: [], kind: 'rival' },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 32, types: ['grass'] },
  { name: 'Jessie & James', city: 'Silph Co.', badge: 'Team Rocket', levelCap: 31, types: ['poison'], kind: 'boss' },
  { name: 'Giovanni', city: 'Silph Co.', badge: 'Team Rocket', levelCap: 41, types: ['ground'], kind: 'boss' },
  { name: 'Blue', city: 'Silph Co.', badge: 'Rival', levelCap: 40, types: [], kind: 'rival' },
  { name: 'Koga', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 50, types: ['poison'] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 50, types: ['psychic'] },
  { name: 'Blaine', city: 'Cinnabar Island', badge: 'Volcano Badge', levelCap: 54, types: ['fire'] },
  { name: 'Giovanni', city: 'Viridian City', badge: 'Earth Badge', levelCap: 55, types: ['ground'] },
  { name: 'Blue', city: 'Victory Road', badge: 'Rival (Pre-E4)', levelCap: 50, types: [], kind: 'rival' },
  { name: 'Lorelei', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 56, types: ['ice', 'water'], kind: 'elite4' },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 58, types: ['fighting', 'rock'], kind: 'elite4' },
  { name: 'Agatha', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 60, types: ['ghost', 'poison'], kind: 'elite4' },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 62, types: ['dragon'], kind: 'elite4' },
  { name: 'Blue', city: 'Indigo Plateau', badge: 'Champion', levelCap: 65, types: [], kind: 'champion' },
]

const gen3FRLGGyms: GymLeader[] = [
  { name: 'Blue', city: 'Pallet Town', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Route 22', badge: 'Rival', levelCap: 9, types: [], kind: 'rival' },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 14, types: ['rock', 'ground'] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 21, types: ['water'] },
  { name: 'Blue', city: 'Route 24', badge: 'Rival (optional)', levelCap: 18, types: [], kind: 'rival' },
  { name: 'Blue', city: 'S.S. Anne', badge: 'Rival', levelCap: 20, types: [], kind: 'rival' },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 24, types: ['electric'] },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 29, types: ['grass'] },
  { name: 'Giovanni', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 29, types: ['ground'], kind: 'boss' },
  { name: 'Blue', city: 'Pokémon Tower', badge: 'Rival', levelCap: 25, types: [], kind: 'rival' },
  { name: 'Koga', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 43, types: ['poison'] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 43, types: ['psychic'] },
  { name: 'Giovanni', city: 'Silph Co.', badge: 'Team Rocket', levelCap: 41, types: ['ground'], kind: 'boss' },
  { name: 'Blue', city: 'Silph Co.', badge: 'Rival', levelCap: 40, types: [], kind: 'rival' },
  { name: 'Blaine', city: 'Cinnabar Island', badge: 'Volcano Badge', levelCap: 47, types: ['fire'] },
  { name: 'Giovanni', city: 'Viridian City', badge: 'Earth Badge', levelCap: 50, types: ['ground'] },
  { name: 'Blue', city: 'Victory Road', badge: 'Rival (Pre-E4)', levelCap: 53, types: [], kind: 'rival' },
  { name: 'Lorelei', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 54, types: ['ice', 'water'], kind: 'elite4' },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 56, types: ['fighting', 'rock'], kind: 'elite4' },
  { name: 'Agatha', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 58, types: ['ghost', 'poison'], kind: 'elite4' },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 60, types: ['dragon'], kind: 'elite4' },
  { name: 'Blue', city: 'Indigo Plateau', badge: 'Champion', levelCap: 63, types: [], kind: 'champion' },
]

// ── Gen 2 ─────────────────────────────────────────────────────────────────────

const gen2Routes: RouteInfo[] = [
  { id: 'gift-starter-elm', name: 'Starter (Gift — Prof. Elm)', order: 0 },
  { id: 'new-bark-town', name: 'New Bark Town', order: 1 },
  { id: 'route-29', name: 'Route 29', order: 2 },
  { id: 'route-46', name: 'Route 46', order: 3 },
  { id: 'cherrygrove-city', name: 'Cherrygrove City', order: 4 },
  { id: 'route-30', name: 'Route 30', order: 5 },
  { id: 'gift-togepi-route30', name: 'Togepi Egg (Gift — Mr. Pokémon, Route 30)', order: 6 },
  { id: 'route-31', name: 'Route 31', order: 7 },
  { id: 'dark-cave', name: 'Dark Cave', order: 8 },
  { id: 'violet-city', name: 'Violet City', order: 9 },
  { id: 'sprout-tower', name: 'Sprout Tower', order: 10 },
  { id: 'route-32', name: 'Route 32', order: 11 },
  { id: 'ruins-of-alph', name: 'Ruins of Alph', order: 12 },
  { id: 'union-cave', name: 'Union Cave', order: 13 },
  { id: 'route-33', name: 'Route 33', order: 14 },
  { id: 'azalea-town', name: 'Azalea Town', order: 15 },
  { id: 'slowpoke-well', name: 'Slowpoke Well', order: 16 },
  { id: 'ilex-forest', name: 'Ilex Forest', order: 17 },
  { id: 'route-34', name: 'Route 34', order: 18 },
  { id: 'goldenrod-city', name: 'Goldenrod City', order: 19 },
  { id: 'gift-eevee-goldenrod', name: 'Eevee (Gift — Bill, Goldenrod City)', order: 20 },
  { id: 'route-35', name: 'Route 35', order: 21 },
  { id: 'national-park', name: 'National Park', order: 22 },
  { id: 'route-36', name: 'Route 36', order: 23 },
  { id: 'route-37', name: 'Route 37', order: 24 },
  { id: 'ecruteak-city', name: 'Ecruteak City', order: 25 },
  { id: 'burned-tower', name: 'Burned Tower', order: 26 },
  { id: 'tin-tower', name: 'Tin Tower', order: 27 },
  { id: 'route-38', name: 'Route 38', order: 28 },
  { id: 'route-39', name: 'Route 39', order: 29 },
  { id: 'olivine-city', name: 'Olivine City', order: 30 },
  { id: 'route-40', name: 'Route 40', order: 31 },
  { id: 'route-41', name: 'Route 41', order: 32 },
  { id: 'whirl-islands', name: 'Whirl Islands', order: 33 },
  { id: 'cianwood-city', name: 'Cianwood City', order: 34 },
  { id: 'route-42', name: 'Route 42', order: 35 },
  { id: 'mt-mortar', name: 'Mt. Mortar', order: 36 },
  { id: 'gift-tyrogue-mt-mortar', name: 'Tyrogue (Gift — Karate King, Mt. Mortar)', order: 37 },
  { id: 'mahogany-town', name: 'Mahogany Town', order: 38 },
  { id: 'route-43', name: 'Route 43', order: 39 },
  { id: 'lake-of-rage', name: 'Lake of Rage', order: 40 },
  { id: 'team-rocket-hq', name: 'Team Rocket HQ', order: 41 },
  { id: 'route-44', name: 'Route 44', order: 42 },
  { id: 'ice-path', name: 'Ice Path', order: 43 },
  { id: 'blackthorn-city', name: 'Blackthorn City', order: 44 },
  { id: 'dragons-den', name: "Dragon's Den", order: 45 },
  { id: 'gift-dratini-dragons-den', name: "Dratini (Gift — Dragon's Den Elder)", order: 46 },
  { id: 'route-45', name: 'Route 45', order: 47 },
  { id: 'route-27', name: 'Route 27', order: 48 },
  { id: 'tohjo-falls', name: 'Tohjo Falls', order: 49 },
  { id: 'route-26', name: 'Route 26', order: 50 },
  { id: 'victory-road-johto', name: 'Victory Road', order: 51 },
  { id: 'indigo-plateau-johto', name: 'Indigo Plateau', order: 52 },
  // Kanto post-game
  { id: 'vermilion-city-kanto', name: 'Vermilion City (Kanto)', order: 53 },
  { id: 'route-6-kanto', name: 'Route 6 (Kanto)', order: 54 },
  { id: 'route-5-kanto', name: 'Route 5 (Kanto)', order: 55 },
  { id: 'route-7-kanto', name: 'Route 7 (Kanto)', order: 56 },
  { id: 'route-8-kanto', name: 'Route 8 (Kanto)', order: 57 },
  { id: 'route-10-kanto', name: 'Route 10 (Kanto)', order: 58 },
  { id: 'rock-tunnel-kanto', name: 'Rock Tunnel (Kanto)', order: 59 },
  { id: 'route-9-kanto', name: 'Route 9 (Kanto)', order: 60 },
  { id: 'cerulean-city-kanto', name: 'Cerulean City (Kanto)', order: 61 },
  { id: 'route-24-kanto', name: 'Route 24 (Kanto)', order: 62 },
  { id: 'route-25-kanto', name: 'Route 25 (Kanto)', order: 63 },
  { id: 'route-4-kanto', name: 'Route 4 (Kanto)', order: 64 },
  { id: 'mt-moon-kanto', name: 'Mt. Moon (Kanto)', order: 65 },
  { id: 'pewter-city-kanto', name: 'Pewter City (Kanto)', order: 66 },
  { id: 'route-3-kanto', name: 'Route 3 (Kanto)', order: 67 },
  { id: 'route-2-kanto', name: 'Route 2 (Kanto)', order: 68 },
  { id: 'viridian-city-kanto', name: 'Viridian City (Kanto)', order: 69 },
  { id: 'diglett-cave-kanto', name: "Diglett's Cave (Kanto)", order: 70 },
  { id: 'route-1-kanto', name: 'Route 1 (Kanto)', order: 71 },
  { id: 'pallet-town-kanto', name: 'Pallet Town (Kanto)', order: 72 },
  { id: 'route-21-kanto', name: 'Route 21 (Kanto)', order: 73 },
  { id: 'cinnabar-island-kanto', name: 'Cinnabar Island (Kanto)', order: 74 },
  { id: 'route-20-kanto', name: 'Route 20 (Kanto)', order: 75 },
  { id: 'route-19-kanto', name: 'Route 19 (Kanto)', order: 76 },
  { id: 'fuchsia-city-kanto', name: 'Fuchsia City (Kanto)', order: 77 },
  { id: 'route-15-kanto', name: 'Route 15 (Kanto)', order: 78 },
  { id: 'route-14-kanto', name: 'Route 14 (Kanto)', order: 79 },
  { id: 'route-13-kanto', name: 'Route 13 (Kanto)', order: 80 },
  { id: 'route-12-kanto', name: 'Route 12 (Kanto)', order: 81 },
  { id: 'route-11-kanto', name: 'Route 11 (Kanto)', order: 82 },
  { id: 'route-16-kanto', name: 'Route 16 (Kanto)', order: 83 },
  { id: 'route-17-kanto', name: 'Route 17 (Kanto)', order: 84 },
  { id: 'route-18-kanto', name: 'Route 18 (Kanto)', order: 85 },
  { id: 'saffron-city-kanto', name: 'Saffron City (Kanto)', order: 86 },
  { id: 'celadon-city-kanto', name: 'Celadon City (Kanto)', order: 87 },
  { id: 'route-22-kanto', name: 'Route 22 (Kanto)', order: 88 },
  { id: 'route-28-kanto', name: 'Route 28', order: 89 },
  { id: 'mount-silver', name: 'Mount Silver', order: 90 },
]

const gen4HGSSRoutes: RouteInfo[] = [
  { id: 'gift-starter-elm', name: 'Starter (Gift — Prof. Elm)', order: 0 },
  { id: 'new-bark-town', name: 'New Bark Town', order: 1 },
  { id: 'route-29', name: 'Route 29', order: 2 },
  { id: 'route-46', name: 'Route 46', order: 3 },
  { id: 'cherrygrove-city', name: 'Cherrygrove City', order: 4 },
  { id: 'route-30', name: 'Route 30', order: 5 },
  { id: 'gift-togepi-route30', name: 'Togepi Egg (Gift — Mr. Pokémon, Route 30)', order: 6 },
  { id: 'route-31', name: 'Route 31', order: 7 },
  { id: 'dark-cave', name: 'Dark Cave', order: 8 },
  { id: 'violet-city', name: 'Violet City', order: 9 },
  { id: 'sprout-tower', name: 'Sprout Tower', order: 10 },
  { id: 'route-32', name: 'Route 32', order: 11 },
  { id: 'ruins-of-alph', name: 'Ruins of Alph', order: 12 },
  { id: 'union-cave', name: 'Union Cave', order: 13 },
  { id: 'route-33', name: 'Route 33', order: 14 },
  { id: 'azalea-town', name: 'Azalea Town', order: 15 },
  { id: 'slowpoke-well', name: 'Slowpoke Well', order: 16 },
  { id: 'ilex-forest', name: 'Ilex Forest', order: 17 },
  { id: 'route-34', name: 'Route 34', order: 18 },
  { id: 'goldenrod-city', name: 'Goldenrod City', order: 19 },
  { id: 'gift-eevee-goldenrod', name: 'Eevee (Gift — Bill, Goldenrod City)', order: 20 },
  { id: 'route-35', name: 'Route 35', order: 21 },
  { id: 'national-park', name: 'National Park', order: 22 },
  { id: 'route-36', name: 'Route 36', order: 23 },
  { id: 'route-37', name: 'Route 37', order: 24 },
  { id: 'ecruteak-city', name: 'Ecruteak City', order: 25 },
  { id: 'burned-tower', name: 'Burned Tower', order: 26 },
  { id: 'tin-tower', name: 'Bell Tower', order: 27 },
  { id: 'route-38', name: 'Route 38', order: 28 },
  { id: 'route-39', name: 'Route 39', order: 29 },
  { id: 'olivine-city', name: 'Olivine City', order: 30 },
  { id: 'route-40', name: 'Route 40', order: 31 },
  { id: 'route-41', name: 'Route 41', order: 32 },
  { id: 'whirl-islands', name: 'Whirl Islands', order: 33 },
  { id: 'cianwood-city', name: 'Cianwood City', order: 34 },
  { id: 'cliff-edge-gate', name: 'Cliff Edge Gate', order: 35 },
  { id: 'route-47', name: 'Route 47', order: 36 },
  { id: 'cliff-cave', name: 'Cliff Cave', order: 37 },
  { id: 'route-48', name: 'Route 48', order: 38 },
  { id: 'safari-zone-hgss', name: 'Safari Zone', order: 39 },
  { id: 'route-42', name: 'Route 42', order: 40 },
  { id: 'mt-mortar', name: 'Mt. Mortar', order: 41 },
  { id: 'gift-tyrogue-mt-mortar', name: 'Tyrogue (Gift — Karate King, Mt. Mortar)', order: 42 },
  { id: 'mahogany-town', name: 'Mahogany Town', order: 43 },
  { id: 'route-43', name: 'Route 43', order: 44 },
  { id: 'lake-of-rage', name: 'Lake of Rage', order: 45 },
  { id: 'team-rocket-hq', name: 'Team Rocket HQ', order: 46 },
  { id: 'route-44', name: 'Route 44', order: 47 },
  { id: 'ice-path', name: 'Ice Path', order: 48 },
  { id: 'blackthorn-city', name: 'Blackthorn City', order: 49 },
  { id: 'dragons-den', name: "Dragon's Den", order: 50 },
  { id: 'gift-dratini-dragons-den', name: "Dratini (Gift — Dragon's Den Elder)", order: 51 },
  { id: 'route-45', name: 'Route 45', order: 52 },
  { id: 'route-27', name: 'Route 27', order: 53 },
  { id: 'tohjo-falls', name: 'Tohjo Falls', order: 54 },
  { id: 'route-26', name: 'Route 26', order: 55 },
  { id: 'victory-road-johto', name: 'Victory Road', order: 56 },
  { id: 'indigo-plateau-johto', name: 'Indigo Plateau', order: 57 },
  { id: 'route-28-kanto', name: 'Route 28', order: 58 },
  { id: 'mount-silver', name: 'Mount Silver', order: 59 },
  // Kanto post-game
  { id: 'route-25-kanto', name: 'Route 25 (Kanto)', order: 60 },
  { id: 'cerulean-city-kanto', name: 'Cerulean City (Kanto)', order: 61 },
  { id: 'route-24-kanto', name: 'Route 24 (Kanto)', order: 62 },
  { id: 'route-5-kanto', name: 'Route 5 (Kanto)', order: 63 },
  { id: 'route-13-kanto', name: 'Route 13 (Kanto)', order: 64 },
  { id: 'route-12-kanto', name: 'Route 12 (Kanto)', order: 65 },
  { id: 'route-15-kanto', name: 'Route 15 (Kanto)', order: 66 },
  { id: 'fuchsia-city-kanto', name: 'Fuchsia City (Kanto)', order: 67 },
  { id: 'route-17-kanto', name: 'Route 17 (Kanto)', order: 68 },
  { id: 'route-7-kanto', name: 'Route 7 (Kanto)', order: 69 },
  { id: 'route-18-kanto', name: 'Route 18 (Kanto)', order: 70 },
  { id: 'route-16-kanto', name: 'Route 16 (Kanto)', order: 71 },
  { id: 'route-14-kanto', name: 'Route 14 (Kanto)', order: 72 },
  { id: 'route-10-kanto', name: 'Route 10 (Kanto)', order: 73 },
  { id: 'route-4-kanto', name: 'Route 4 (Kanto)', order: 74 },
  { id: 'mt-moon-kanto', name: 'Mt. Moon (Kanto)', order: 75 },
  { id: 'pewter-city-kanto', name: 'Pewter City (Kanto)', order: 76 },
  { id: 'rock-tunnel-kanto', name: 'Rock Tunnel (Kanto)', order: 77 },
  { id: 'diglett-cave-kanto', name: "Diglett's Cave (Kanto)", order: 78 },
  { id: 'vermilion-city-kanto', name: 'Vermilion City (Kanto)', order: 79 },
  { id: 'route-8-kanto', name: 'Route 8 (Kanto)', order: 80 },
  { id: 'route-9-kanto', name: 'Route 9 (Kanto)', order: 81 },
  { id: 'route-6-kanto', name: 'Route 6 (Kanto)', order: 82 },
  { id: 'route-3-kanto', name: 'Route 3 (Kanto)', order: 83 },
  { id: 'route-2-kanto', name: 'Route 2 (Kanto)', order: 84 },
  { id: 'viridian-forest-kanto', name: 'Viridian Forest (Kanto)', order: 85 },
  { id: 'viridian-city-kanto', name: 'Viridian City (Kanto)', order: 86 },
  { id: 'route-1-kanto', name: 'Route 1 (Kanto)', order: 87 },
  { id: 'pallet-town-kanto', name: 'Pallet Town (Kanto)', order: 88 },
  { id: 'gift-kanto-starter-pallet', name: 'Kanto Starter (Gift — Prof. Oak, Pallet Town)', order: 89 },
  { id: 'route-19-kanto', name: 'Route 19 (Kanto)', order: 90 },
  { id: 'route-22-kanto', name: 'Route 22 (Kanto)', order: 91 },
  { id: 'route-21-kanto', name: 'Route 21 (Kanto)', order: 92 },
  { id: 'cinnabar-island-kanto', name: 'Cinnabar Island (Kanto)', order: 93 },
  { id: 'route-20-kanto', name: 'Route 20 (Kanto)', order: 94 },
  { id: 'route-11-kanto', name: 'Route 11 (Kanto)', order: 95 },
  { id: 'saffron-city-kanto', name: 'Saffron City (Kanto)', order: 96 },
  { id: 'celadon-city-kanto', name: 'Celadon City (Kanto)', order: 97 },
]

const gen2GSGyms: GymLeader[] = [
  { name: 'Silver', city: 'Cherrygrove City', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Falkner', city: 'Violet City', badge: 'Zephyr Badge', levelCap: 9, types: ['flying'] },
  { name: 'Exec. Proton', city: 'Slowpoke Well', badge: 'Team Rocket', levelCap: 12, types: [], kind: 'boss' },
  { name: 'Bugsy', city: 'Azalea Town', badge: 'Hive Badge', levelCap: 16, types: ['bug'] },
  { name: 'Silver', city: 'Ilex Forest', badge: 'Rival', levelCap: 16, types: [], kind: 'rival' },
  { name: 'Whitney', city: 'Goldenrod City', badge: 'Plain Badge', levelCap: 20, types: ['normal'] },
  { name: 'Exec. Petrel', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 24, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 25, types: [], kind: 'boss' },
  { name: 'Morty', city: 'Ecruteak City', badge: 'Fog Badge', levelCap: 25, types: ['ghost'] },
  { name: 'Eusine', city: 'Cianwood City', badge: 'Other', levelCap: 27, types: ['water'], kind: 'other' },
  { name: 'Chuck', city: 'Cianwood City', badge: 'Storm Badge', levelCap: 30, types: ['fighting'] },
  { name: 'Silver', city: 'Burned Tower', badge: 'Rival', levelCap: 22, types: [], kind: 'rival' },
  { name: 'Jasmine', city: 'Olivine City', badge: 'Mineral Badge', levelCap: 35, types: ['steel'] },
  { name: 'Exec. Petrel', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 32, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 32, types: [], kind: 'boss' },
  { name: 'Exec. Archer', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 35, types: [], kind: 'boss' },
  { name: 'Exec. Proton', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 36, types: [], kind: 'boss' },
  { name: 'Silver', city: 'Goldenrod Tunnel', badge: 'Rival', levelCap: 32, types: [], kind: 'rival' },
  { name: 'Pryce', city: 'Mahogany Town', badge: 'Glacier Badge', levelCap: 31, types: ['ice'] },
  { name: 'Clair', city: 'Blackthorn City', badge: 'Rising Badge', levelCap: 40, types: ['dragon'] },
  { name: 'Silver', city: 'Victory Road', badge: 'Rival', levelCap: 38, types: [], kind: 'rival' },
  { name: 'Will', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 42, types: ['psychic'], kind: 'elite4' },
  { name: 'Koga', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 44, types: ['poison'], kind: 'elite4' },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 46, types: ['fighting'], kind: 'elite4' },
  { name: 'Karen', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 47, types: ['dark'], kind: 'elite4' },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Champion', levelCap: 50, types: ['dragon'], kind: 'champion' },
  { name: 'Janine', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 39, types: ['poison'] },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 44, types: ['rock', 'ground'] },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 46, types: ['electric'] },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 46, types: ['grass'] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 47, types: ['water'] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 48, types: ['psychic'] },
  { name: 'Blaine', city: 'Seafoam Islands', badge: 'Volcano Badge', levelCap: 50, types: ['fire'] },
  { name: 'Silver', city: 'Mt. Moon', badge: 'Rival', levelCap: 45, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Viridian City', badge: 'Earth Badge', levelCap: 58, types: ['normal'] },
  { name: 'Red', city: 'Mt. Silver', badge: 'Final Boss', levelCap: 81, types: [], kind: 'champion' },
]

const gen2CrystalGyms: GymLeader[] = [
  { name: 'Silver', city: 'Cherrygrove City', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Falkner', city: 'Violet City', badge: 'Zephyr Badge', levelCap: 9, types: ['flying'] },
  { name: 'Bugsy', city: 'Azalea Town', badge: 'Hive Badge', levelCap: 16, types: ['bug'] },
  { name: 'Silver', city: 'Ilex Forest', badge: 'Rival', levelCap: 16, types: [], kind: 'rival' },
  { name: 'Whitney', city: 'Goldenrod City', badge: 'Plain Badge', levelCap: 20, types: ['normal'] },
  { name: 'Exec. Petrel', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 24, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 25, types: [], kind: 'boss' },
  { name: 'Morty', city: 'Ecruteak City', badge: 'Fog Badge', levelCap: 25, types: ['ghost'] },
  { name: 'Eusine', city: 'Cianwood City', badge: 'Other', levelCap: 27, types: ['water'], kind: 'other' },
  { name: 'Chuck', city: 'Cianwood City', badge: 'Storm Badge', levelCap: 30, types: ['fighting'] },
  { name: 'Silver', city: 'Burned Tower', badge: 'Rival', levelCap: 22, types: [], kind: 'rival' },
  { name: 'Jasmine', city: 'Olivine City', badge: 'Mineral Badge', levelCap: 35, types: ['steel'] },
  { name: 'Exec. Petrel', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 33, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 32, types: [], kind: 'boss' },
  { name: 'Exec. Archer', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 35, types: [], kind: 'boss' },
  { name: 'Exec. Proton', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 33, types: [], kind: 'boss' },
  { name: 'Silver', city: 'Goldenrod Tunnel', badge: 'Rival', levelCap: 32, types: [], kind: 'rival' },
  { name: 'Pryce', city: 'Mahogany Town', badge: 'Glacier Badge', levelCap: 31, types: ['ice'] },
  { name: 'Clair', city: 'Blackthorn City', badge: 'Rising Badge', levelCap: 40, types: ['dragon'] },
  { name: 'Silver', city: 'Victory Road', badge: 'Rival', levelCap: 38, types: [], kind: 'rival' },
  { name: 'Will', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 42, types: ['psychic'], kind: 'elite4' },
  { name: 'Koga', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 44, types: ['poison'], kind: 'elite4' },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 46, types: ['fighting'], kind: 'elite4' },
  { name: 'Karen', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 47, types: ['dark'], kind: 'elite4' },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Champion', levelCap: 50, types: ['dragon'], kind: 'champion' },
  { name: 'Janine', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 39, types: ['poison'] },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 44, types: ['rock', 'ground'] },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 46, types: ['electric'] },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 46, types: ['grass'] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 47, types: ['water'] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 48, types: ['psychic'] },
  { name: 'Blaine', city: 'Seafoam Islands', badge: 'Volcano Badge', levelCap: 50, types: ['fire'] },
  { name: 'Silver', city: 'Mt. Moon', badge: 'Rival', levelCap: 45, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Viridian City', badge: 'Earth Badge', levelCap: 58, types: ['normal'] },
  { name: 'Red', city: 'Mt. Silver', badge: 'Final Boss', levelCap: 81, types: [], kind: 'champion' },
]

const gen4HGSSGyms: GymLeader[] = [
  { name: 'Silver', city: 'New Bark Town', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Elder Li', city: 'Sprout Tower', badge: 'Other', levelCap: 10, types: [], kind: 'other' },
  { name: 'Exec. Proton', city: 'Slowpoke Well', badge: 'Team Rocket', levelCap: 12, types: [], kind: 'boss' },
  { name: 'Falkner', city: 'Violet City', badge: 'Zephyr Badge', levelCap: 13, types: ['flying'] },
  { name: 'Bugsy', city: 'Azalea Town', badge: 'Hive Badge', levelCap: 17, types: ['bug'] },
  { name: 'Silver', city: 'Azalea Town', badge: 'Rival', levelCap: 18, types: [], kind: 'rival' },
  { name: 'Whitney', city: 'Goldenrod City', badge: 'Plain Badge', levelCap: 19, types: ['normal'] },
  { name: 'Exec. Petrel', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 24, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Rocket Hideout', badge: 'Team Rocket', levelCap: 25, types: [], kind: 'boss' },
  { name: 'Morty', city: 'Ecruteak City', badge: 'Fog Badge', levelCap: 25, types: ['ghost'] },
  { name: 'Eusine', city: 'Cianwood City', badge: 'Other', levelCap: 27, types: ['water'], kind: 'other' },
  { name: 'Chuck', city: 'Cianwood City', badge: 'Storm Badge', levelCap: 31, types: ['fighting'] },
  { name: 'Silver', city: 'Burned Tower', badge: 'Rival', levelCap: 22, types: [], kind: 'rival' },
  { name: 'Jasmine', city: 'Olivine City', badge: 'Mineral Badge', levelCap: 35, types: ['steel'] },
  { name: 'Kimono Girls', city: 'Ecruteak / Goldenrod', badge: 'Other', levelCap: 38, types: [], kind: 'other' },
  { name: 'Exec. Archer', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 38, types: [], kind: 'boss' },
  { name: 'Exec. Proton', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 33, types: [], kind: 'boss' },
  { name: 'Exec. Petrel', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 33, types: [], kind: 'boss' },
  { name: 'Exec. Ariana', city: 'Radio Tower', badge: 'Team Rocket', levelCap: 32, types: [], kind: 'boss' },
  { name: 'Silver', city: 'Goldenrod Tunnel', badge: 'Rival', levelCap: 34, types: [], kind: 'rival' },
  { name: 'Pryce', city: 'Mahogany Town', badge: 'Glacier Badge', levelCap: 34, types: ['ice'] },
  { name: 'Clair', city: 'Blackthorn City', badge: 'Rising Badge', levelCap: 41, types: ['dragon'] },
  { name: 'Silver', city: 'Victory Road', badge: 'Rival', levelCap: 40, types: [], kind: 'rival' },
  { name: 'Will', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 42, types: ['psychic'], kind: 'elite4' },
  { name: 'Koga', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 44, types: ['poison'], kind: 'elite4' },
  { name: 'Bruno', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 46, types: ['fighting'], kind: 'elite4' },
  { name: 'Karen', city: 'Indigo Plateau', badge: 'Elite Four', levelCap: 47, types: ['dark'], kind: 'elite4' },
  { name: 'Lance', city: 'Indigo Plateau', badge: 'Champion', levelCap: 50, types: ['dragon'], kind: 'champion' },
  { name: 'Janine', city: 'Fuchsia City', badge: 'Soul Badge', levelCap: 50, types: ['poison'] },
  { name: 'Brock', city: 'Pewter City', badge: 'Boulder Badge', levelCap: 54, types: ['rock', 'ground'] },
  { name: 'Lt. Surge', city: 'Vermilion City', badge: 'Thunder Badge', levelCap: 53, types: ['electric'] },
  { name: 'Erika', city: 'Celadon City', badge: 'Rainbow Badge', levelCap: 56, types: ['grass'] },
  { name: 'Misty', city: 'Cerulean City', badge: 'Cascade Badge', levelCap: 54, types: ['water'] },
  { name: 'Sabrina', city: 'Saffron City', badge: 'Marsh Badge', levelCap: 55, types: ['psychic'] },
  { name: 'Blaine', city: 'Cinnabar Island', badge: 'Volcano Badge', levelCap: 59, types: ['fire'] },
  { name: 'Silver', city: 'Mt. Moon', badge: 'Rival', levelCap: 50, types: [], kind: 'rival' },
  { name: 'Blue', city: 'Viridian City', badge: 'Earth Badge', levelCap: 60, types: ['normal'] },
  { name: 'Red', city: 'Mt. Silver', badge: 'Final Boss', levelCap: 81, types: [], kind: 'champion' },
]

// ── Gen 3 (RSE) ───────────────────────────────────────────────────────────────

const gen3RSERoutes: RouteInfo[] = [
  { id: 'gift-starter-birch', name: 'Starter (Gift — Prof. Birch)', order: 0 },
  { id: 'route-101', name: 'Route 101', order: 1 },
  { id: 'route-103', name: 'Route 103', order: 2 },
  { id: 'route-102', name: 'Route 102', order: 3 },
  { id: 'petalburg-city', name: 'Petalburg City', order: 4 },
  { id: 'route-104', name: 'Route 104', order: 5 },
  { id: 'petalburg-woods', name: 'Petalburg Woods', order: 6 },
  { id: 'rustboro-city', name: 'Rustboro City', order: 7 },
  { id: 'route-116', name: 'Route 116', order: 8 },
  { id: 'rusturf-tunnel', name: 'Rusturf Tunnel', order: 9 },
  { id: 'route-105', name: 'Route 105', order: 10 },
  { id: 'dewford-town', name: 'Dewford Town', order: 11 },
  { id: 'route-106', name: 'Route 106', order: 12 },
  { id: 'granite-cave', name: 'Granite Cave', order: 13 },
  { id: 'route-107', name: 'Route 107', order: 14 },
  { id: 'route-109', name: 'Route 109', order: 15 },
  { id: 'slateport-city', name: 'Slateport City', order: 16 },
  { id: 'route-110', name: 'Route 110', order: 17 },
  { id: 'altering-cave', name: 'Altering Cave', order: 18 },
  { id: 'new-mauville', name: 'New Mauville', order: 19 },
  { id: 'route-117', name: 'Route 117', order: 20 },
  { id: 'route-112', name: 'Route 112', order: 21 },
  { id: 'route-113', name: 'Route 113', order: 22 },
  { id: 'route-114', name: 'Route 114', order: 23 },
  { id: 'desert-underpass', name: 'Desert Underpass', order: 24 },
  { id: 'meteor-falls', name: 'Meteor Falls', order: 25 },
  { id: 'route-115', name: 'Route 115', order: 26 },
  { id: 'jagged-pass', name: 'Jagged Pass', order: 27 },
  { id: 'lavaridge-town', name: 'Lavaridge Town', order: 28 },
  { id: 'gift-wynaut-lavaridge', name: 'Wynaut Egg (Gift — Old Lady, Lavaridge Town)', order: 29 },
  { id: 'fiery-path', name: 'Fiery Path', order: 30 },
  { id: 'route-111', name: 'Route 111 (Desert)', order: 31 },
  { id: 'mirage-tower', name: 'Mirage Tower', order: 32 },
  { id: 'route-118', name: 'Route 118', order: 33 },
  { id: 'route-119', name: 'Route 119', order: 34 },
  { id: 'gift-castform-route119', name: 'Castform (Gift — Weather Institute, Route 119)', order: 35 },
  { id: 'fortree-city', name: 'Fortree City', order: 36 },
  { id: 'route-120', name: 'Route 120', order: 37 },
  { id: 'route-121', name: 'Route 121', order: 38 },
  { id: 'safari-zone-hoenn', name: 'Safari Zone (Hoenn)', order: 39 },
  { id: 'route-122', name: 'Route 122', order: 40 },
  { id: 'mt-pyre', name: 'Mt. Pyre', order: 41 },
  { id: 'route-123', name: 'Route 123', order: 42 },
  { id: 'lilycove-city', name: 'Lilycove City', order: 43 },
  { id: 'route-124', name: 'Route 124', order: 44 },
  { id: 'mossdeep-city', name: 'Mossdeep City', order: 45 },
  { id: 'gift-beldum-mossdeep', name: 'Beldum (Gift — Steven, Mossdeep City)', order: 46 },
  { id: 'route-125', name: 'Route 125', order: 47 },
  { id: 'shoal-cave', name: 'Shoal Cave', order: 48 },
  { id: 'route-127', name: 'Route 127', order: 49 },
  { id: 'route-128', name: 'Route 128', order: 50 },
  { id: 'seafloor-cavern', name: 'Seafloor Cavern', order: 51 },
  { id: 'route-126', name: 'Route 126', order: 52 },
  { id: 'sootopolis-city', name: 'Sootopolis City', order: 53 },
  { id: 'cave-of-origin', name: 'Cave of Origin', order: 54 },
  { id: 'route-108', name: 'Route 108', order: 55 },
  { id: 'abandoned-ship', name: 'Abandoned Ship', order: 56 },
  { id: 'route-129', name: 'Route 129', order: 57 },
  { id: 'route-130', name: 'Route 130', order: 58 },
  { id: 'mirage-island', name: 'Mirage Island', order: 59 },
  { id: 'route-131', name: 'Route 131', order: 60 },
  { id: 'pacifidlog-town', name: 'Pacifidlog Town', order: 61 },
  { id: 'route-132', name: 'Route 132', order: 62 },
  { id: 'route-133', name: 'Route 133', order: 63 },
  { id: 'route-134', name: 'Route 134', order: 64 },
  { id: 'ever-grande-city', name: 'Ever Grande City', order: 65 },
  { id: 'victory-road-hoenn', name: 'Victory Road (Hoenn)', order: 66 },
  { id: 'pokemon-league-hoenn', name: 'Pokémon League (Hoenn)', order: 67 },
  { id: 'sky-pillar', name: 'Sky Pillar', order: 68 },
  { id: 'artisan-cave', name: 'Artisan Cave', order: 69 },
]

const gen3EmeraldRoutes: RouteInfo[] = [
  ...gen3RSERoutes,
  { id: 'team-magma-hideout', name: 'Team Magma Hideout', order: 43.5 },
  { id: 'gift-johto-starter-emerald', name: 'Johto Starter (Gift — Prof. Birch, post-game)', order: 70 },
].sort((a, b) => a.order - b.order)

const gen3RSGyms: GymLeader[] = [
  { name: 'May/Brendan', city: 'Route 103', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Roxanne', city: 'Rustboro City', badge: 'Stone Badge', levelCap: 15, types: ['rock'] },
  { name: 'Brawly', city: 'Dewford Town', badge: 'Knuckle Badge', levelCap: 18, types: ['fighting'] },
  { name: 'Wally', city: 'Mauville City', badge: 'Rival (optional)', levelCap: 17, types: [], kind: 'rival' },
  { name: 'May/Brendan', city: 'Route 110', badge: 'Rival', levelCap: 20, types: [], kind: 'rival' },
  { name: 'Admin Tabitha/Matt', city: 'Mt. Chimney', badge: 'Evil Team', levelCap: 20, types: [], kind: 'boss' },
  { name: 'Maxie/Archie', city: 'Mt. Chimney', badge: 'Evil Team', levelCap: 25, types: [], kind: 'boss' },
  { name: 'Wattson', city: 'Mauville City', badge: 'Dynamo Badge', levelCap: 23, types: ['electric'] },
  { name: 'Flannery', city: 'Lavaridge Town', badge: 'Heat Badge', levelCap: 28, types: ['fire'] },
  { name: 'Admin Courtney/Shelly', city: 'Weather Institute', badge: 'Evil Team', levelCap: 28, types: [], kind: 'boss' },
  { name: 'Norman', city: 'Petalburg City', badge: 'Balance Badge', levelCap: 31, types: ['normal'] },
  { name: 'May/Brendan', city: 'Weather Institute', badge: 'Rival', levelCap: 31, types: [], kind: 'rival' },
  { name: 'Winona', city: 'Fortree City', badge: 'Feather Badge', levelCap: 33, types: ['flying'] },
  { name: 'May/Brendan', city: 'Lilycove City', badge: 'Rival', levelCap: 34, types: [], kind: 'rival' },
  { name: 'Admin Tabitha/Matt', city: 'Team Hideout', badge: 'Evil Team', levelCap: 32, types: [], kind: 'boss' },
  { name: 'Admin Courtney/Shelly', city: 'Seafloor Cavern', badge: 'Evil Team', levelCap: 38, types: [], kind: 'boss' },
  { name: 'Maxie/Archie', city: 'Seafloor Cavern', badge: 'Evil Team', levelCap: 43, types: [], kind: 'boss' },
  { name: 'Tate & Liza', city: 'Mossdeep City', badge: 'Mind Badge', levelCap: 42, types: ['psychic'] },
  { name: 'Wallace', city: 'Sootopolis City', badge: 'Rain Badge', levelCap: 43, types: ['water'] },
  { name: 'Wally', city: 'Victory Road', badge: 'Rival', levelCap: 45, types: [], kind: 'rival' },
  { name: 'Sidney', city: 'Pokémon League', badge: 'Elite Four', levelCap: 49, types: ['dark'], kind: 'elite4' },
  { name: 'Phoebe', city: 'Pokémon League', badge: 'Elite Four', levelCap: 51, types: ['ghost'], kind: 'elite4' },
  { name: 'Glacia', city: 'Pokémon League', badge: 'Elite Four', levelCap: 53, types: ['ice'], kind: 'elite4' },
  { name: 'Drake', city: 'Pokémon League', badge: 'Elite Four', levelCap: 54, types: ['dragon'], kind: 'elite4' },
  { name: 'Steven', city: 'Pokémon League', badge: 'Champion', levelCap: 58, types: ['steel'], kind: 'champion' },
]

const gen3EmeraldGyms: GymLeader[] = [
  { name: 'May/Brendan', city: 'Route 103', badge: 'Rival', levelCap: 5, types: [], kind: 'rival' },
  { name: 'Roxanne', city: 'Rustboro City', badge: 'Stone Badge', levelCap: 15, types: ['rock'] },
  { name: 'May/Brendan', city: 'Rustboro City', badge: 'Rival', levelCap: 15, types: [], kind: 'rival' },
  { name: 'Brawly', city: 'Dewford Town', badge: 'Knuckle Badge', levelCap: 19, types: ['fighting'] },
  { name: 'Wally', city: 'Mauville City', badge: 'Rival (optional)', levelCap: 16, types: [], kind: 'rival' },
  { name: 'May/Brendan', city: 'Route 110', badge: 'Rival', levelCap: 20, types: [], kind: 'rival' },
  { name: 'Admin Tabitha', city: 'Mt. Chimney', badge: 'Team Magma', levelCap: 22, types: [], kind: 'boss' },
  { name: 'Wattson', city: 'Mauville City', badge: 'Dynamo Badge', levelCap: 24, types: ['electric'] },
  { name: 'Flannery', city: 'Lavaridge Town', badge: 'Heat Badge', levelCap: 29, types: ['fire'] },
  { name: 'Admin Shelly', city: 'Weather Institute', badge: 'Team Aqua', levelCap: 28, types: [], kind: 'boss' },
  { name: 'Norman', city: 'Petalburg City', badge: 'Balance Badge', levelCap: 31, types: ['normal'] },
  { name: 'May/Brendan', city: 'Weather Institute', badge: 'Rival', levelCap: 31, types: [], kind: 'rival' },
  { name: 'Winona', city: 'Fortree City', badge: 'Feather Badge', levelCap: 33, types: ['flying'] },
  { name: 'May/Brendan', city: 'Lilycove City', badge: 'Rival', levelCap: 34, types: [], kind: 'rival' },
  { name: 'Admin Tabitha', city: 'Magma Hideout', badge: 'Team Magma', levelCap: 33, types: [], kind: 'boss' },
  { name: 'Maxie', city: 'Magma Hideout', badge: 'Team Magma', levelCap: 39, types: [], kind: 'boss' },
  { name: 'Admin Matt', city: 'Aqua Hideout', badge: 'Team Aqua', levelCap: 37, types: [], kind: 'boss' },
  { name: 'Maxie & Tabitha', city: 'Mossdeep Space Center', badge: 'Team Magma', levelCap: 44, types: [], kind: 'boss' },
  { name: 'Admin Shelly', city: 'Seafloor Cavern', badge: 'Team Aqua', levelCap: 37, types: [], kind: 'boss' },
  { name: 'Archie', city: 'Seafloor Cavern', badge: 'Team Aqua', levelCap: 43, types: [], kind: 'boss' },
  { name: 'Tate & Liza', city: 'Mossdeep City', badge: 'Mind Badge', levelCap: 42, types: ['psychic'] },
  { name: 'Juan', city: 'Sootopolis City', badge: 'Rain Badge', levelCap: 46, types: ['water'] },
  { name: 'Wally', city: 'Victory Road', badge: 'Rival', levelCap: 45, types: [], kind: 'rival' },
  { name: 'Sidney', city: 'Pokémon League', badge: 'Elite Four', levelCap: 49, types: ['dark'], kind: 'elite4' },
  { name: 'Phoebe', city: 'Pokémon League', badge: 'Elite Four', levelCap: 51, types: ['ghost'], kind: 'elite4' },
  { name: 'Glacia', city: 'Pokémon League', badge: 'Elite Four', levelCap: 53, types: ['ice'], kind: 'elite4' },
  { name: 'Drake', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['dragon'], kind: 'elite4' },
  { name: 'Wallace', city: 'Pokémon League', badge: 'Champion', levelCap: 58, types: ['water'], kind: 'champion' },
  { name: 'Steven', city: 'Meteor Falls', badge: 'Post-Game', levelCap: 78, types: ['steel'], kind: 'other' },
]

// ── Gen 4 (DPPt) ──────────────────────────────────────────────────────────────

const gen4DPRoutes: RouteInfo[] = [
  { id: 'gift-starter-rowan', name: 'Starter (Gift — Prof. Rowan)', order: 0 },
  { id: 'twinleaf-town', name: 'Twinleaf Town', order: 1 },
  { id: 'route-201', name: 'Route 201', order: 2 },
  { id: 'lake-verity', name: 'Lake Verity', order: 3 },
  { id: 'route-202', name: 'Route 202', order: 4 },
  { id: 'route-203', name: 'Route 203', order: 5 },
  { id: 'oreburgh-gate', name: 'Oreburgh Gate', order: 6 },
  { id: 'oreburgh-city', name: 'Oreburgh City', order: 7 },
  { id: 'oreburgh-mine', name: 'Oreburgh Mine', order: 8 },
  { id: 'route-207', name: 'Route 207', order: 9 },
  { id: 'route-204', name: 'Route 204', order: 10 },
  { id: 'ravaged-path', name: 'Ravaged Path', order: 11 },
  { id: 'floaroma-town', name: 'Floaroma Town', order: 12 },
  { id: 'floaroma-meadow', name: 'Floaroma Meadow', order: 13 },
  { id: 'route-205', name: 'Route 205', order: 14 },
  { id: 'valley-windworks', name: 'Valley Windworks', order: 15 },
  { id: 'eterna-forest', name: 'Eterna Forest', order: 16 },
  { id: 'old-chateau', name: 'The Old Chateau', order: 17 },
  { id: 'eterna-city', name: 'Eterna City', order: 18 },
  { id: 'route-206', name: 'Route 206 (Wayward Cave)', order: 19 },
  { id: 'wayward-cave', name: 'Wayward Cave', order: 20 },
  { id: 'mt-coronet-1', name: 'Mt. Coronet', order: 21 },
  { id: 'route-208', name: 'Route 208', order: 22 },
  { id: 'hearthome-city', name: 'Hearthome City', order: 23 },
  { id: 'gift-eevee-hearthome', name: 'Eevee (Gift — Bebe, Hearthome City)', order: 24 },
  { id: 'route-209', name: 'Route 209', order: 25 },
  { id: 'gift-happiny-route209', name: 'Happiny Egg (Gift — Hiker, Route 209)', order: 26 },
  { id: 'lost-tower', name: 'The Lost Tower', order: 27 },
  { id: 'solaceon-town', name: 'Solaceon Town', order: 28 },
  { id: 'solaceon-ruins', name: 'Solaceon Ruins', order: 29 },
  { id: 'route-210', name: 'Route 210', order: 30 },
  { id: 'route-215', name: 'Route 215', order: 31 },
  { id: 'veilstone-city', name: 'Veilstone City', order: 32 },
  { id: 'gift-porygon-veilstone', name: 'Porygon (Gift — Researcher, Veilstone City)', order: 33 },
  { id: 'trophy-garden', name: 'Trophy Garden', order: 34 },
  { id: 'pastoria-city', name: 'Pastoria City', order: 35 },
  { id: 'great-marsh', name: 'Great Marsh', order: 36 },
  { id: 'route-212', name: 'Route 212', order: 37 },
  { id: 'route-213', name: 'Route 213', order: 38 },
  { id: 'valor-lakefront', name: 'Valor Lakefront', order: 39 },
  { id: 'lake-valor', name: 'Lake Valor', order: 40 },
  { id: 'route-214', name: 'Route 214', order: 41 },
  { id: 'ruin-maniac-tunnel', name: "Ruin Maniac's Tunnel", order: 42 },
  { id: 'celestic-town', name: 'Celestic Town', order: 43 },
  { id: 'fuego-ironworks', name: 'Fuego Ironworks', order: 44 },
  { id: 'route-218', name: 'Route 218', order: 45 },
  { id: 'canalave-city', name: 'Canalave City', order: 46 },
  { id: 'iron-island', name: 'Iron Island', order: 47 },
  { id: 'gift-riolu-iron-island', name: 'Riolu Egg (Gift — Riley, Iron Island)', order: 48 },
  { id: 'route-211', name: 'Route 211', order: 49 },
  { id: 'route-216', name: 'Route 216', order: 50 },
  { id: 'route-217', name: 'Route 217', order: 51 },
  { id: 'acuity-lakefront', name: 'Acuity Lakefront', order: 52 },
  { id: 'lake-acuity', name: 'Lake Acuity', order: 53 },
  { id: 'snowpoint-city', name: 'Snowpoint City', order: 54 },
  { id: 'snowpoint-temple', name: 'Snowpoint Temple', order: 55 },
  { id: 'route-222', name: 'Route 222', order: 56 },
  { id: 'sunyshore-city', name: 'Sunyshore City', order: 57 },
  { id: 'route-219', name: 'Route 219', order: 58 },
  { id: 'route-220', name: 'Route 220', order: 59 },
  { id: 'route-221', name: 'Route 221', order: 60 },
  { id: 'route-223', name: 'Route 223', order: 61 },
  { id: 'victory-road-sinnoh', name: 'Victory Road (Sinnoh)', order: 62 },
  { id: 'pokemon-league-sinnoh', name: 'Pokémon League (Sinnoh)', order: 63 },
  { id: 'route-224', name: 'Route 224', order: 64 },
  { id: 'route-225', name: 'Route 225', order: 65 },
  { id: 'route-226', name: 'Route 226', order: 66 },
  { id: 'route-227', name: 'Route 227', order: 67 },
  { id: 'stark-mountain', name: 'Stark Mountain', order: 68 },
  { id: 'route-228', name: 'Route 228', order: 69 },
  { id: 'route-229', name: 'Route 229', order: 70 },
  { id: 'route-230', name: 'Route 230', order: 71 },
]

// Platinum checkpoints with locations gated by each fight.
// locations[] = routes accessible BEFORE this checkpoint (i.e. opened by the previous checkpoint).
const gen4PlatinumCheckpoints: GymLeader[] = [
  {
    name: 'Barry', city: 'Route 201', badge: 'Rival', levelCap: 5, types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-rowan', name: 'Starter (Gift — Prof. Rowan)', order: 0 },
    ],
  },
  {
    name: 'Barry', city: 'Route 203', badge: 'Rival', levelCap: 9, types: [], kind: 'rival',
    locations: [
      { id: 'route-201', name: 'Route 201', order: 1 },
      { id: 'route-202', name: 'Route 202', order: 2 },
      { id: 'verity-lakefront', name: 'Verity Lakefront', order: 3 },
      { id: 'route-204', name: 'Route 204', order: 4 },
      { id: 'ravaged-path', name: 'Ravaged Path', order: 5 },
      { id: 'route-218-old-rod', name: 'Route 218 (Old Rod)', order: 6 },
      { id: 'route-219-old-rod', name: 'Route 219 (Old Rod)', order: 7 },
      { id: 'twinleaf-town-old-rod', name: 'Twinleaf Town (Old Rod)', order: 8 },
    ],
  },
  {
    name: 'Roark', city: 'Oreburgh City', badge: 'Coal Badge', levelCap: 14, types: ['rock'],
    locations: [
      { id: 'route-203', name: 'Route 203', order: 9 },
      { id: 'oreburgh-gate', name: 'Oreburgh Gate', order: 10 },
      { id: 'route-207', name: 'Route 207', order: 11 },
      { id: 'oreburgh-mine', name: 'Oreburgh Mine', order: 12 },
      { id: 'fossil-oreburgh-mine', name: 'Fossil (Oreburgh Mine)', order: 13 },
    ],
  },
  {
    name: 'Mars', city: 'Valley Windworks', badge: 'Team Galactic', levelCap: 17, types: ['fire'], kind: 'boss',
    locations: [
      { id: 'valley-windworks', name: 'Valley Windworks', order: 14 },
    ],
  },
  {
    name: 'Gardenia', city: 'Eterna City', badge: 'Forest Badge', levelCap: 22, types: ['grass'],
    locations: [
      { id: 'route-205', name: 'Route 205', order: 15 },
      { id: 'eterna-forest', name: 'Eterna Forest', order: 16 },
      { id: 'eterna-city-old-rod', name: 'Eterna City (Old Rod)', order: 17 },
      { id: 'route-211', name: 'Route 211', order: 18 },
      { id: 'mt-coronet', name: 'Mt. Coronet', order: 19 },
    ],
  },
  {
    name: 'Jupiter', city: 'Eterna Building', badge: 'Team Galactic', levelCap: 23, types: ['poison'], kind: 'boss',
    locations: [],
  },
  {
    name: 'Fantina', city: 'Hearthome City', badge: 'Relic Badge', levelCap: 26, types: ['ghost'],
    locations: [
      { id: 'old-chateau', name: 'Old Chateau', order: 20 },
      { id: 'old-chateau-rotom', name: 'Old Chateau (TV — Rotom)', order: 21 },
      { id: 'route-206', name: 'Route 206', order: 22 },
      { id: 'wayward-cave', name: 'Wayward Cave', order: 23 },
      { id: 'route-208', name: 'Route 208', order: 24 },
      { id: 'gift-eevee-hearthome', name: 'Hearthome City (Eevee)', order: 25 },
    ],
  },
  {
    name: 'Barry', city: 'Hearthome City', badge: 'Rival', levelCap: 27, types: [], kind: 'rival',
    locations: [],
  },
  {
    name: 'Maylene', city: 'Veilstone City', badge: 'Cobble Badge', levelCap: 32, types: ['fighting'],
    locations: [
      { id: 'route-209', name: 'Route 209', order: 26 },
      { id: 'solaceon-ruins', name: 'Solaceon Ruins', order: 27 },
      { id: 'lost-tower', name: 'Lost Tower', order: 28 },
      { id: 'route-210', name: 'Route 210', order: 29 },
      { id: 'route-215', name: 'Route 215', order: 30 },
      { id: 'gift-porygon-veilstone', name: 'Veilstone City (Porygon)', order: 31 },
    ],
  },
  {
    name: 'Barry', city: 'Pastoria City', badge: 'Rival', levelCap: 36, types: [], kind: 'rival',
    locations: [
      { id: 'route-214', name: 'Route 214', order: 32 },
      { id: 'ruin-maniac-tunnel', name: 'Ruin Maniac Tunnel', order: 33 },
      { id: 'valor-lakefront', name: 'Valor Lakefront', order: 34 },
      { id: 'route-213', name: 'Route 213', order: 35 },
      { id: 'pastoria-city-old-rod', name: 'Pastoria City (Old Rod)', order: 36 },
      { id: 'great-marsh', name: 'Great Marsh', order: 37 },
    ],
  },
  {
    name: 'Crasher Wake', city: 'Pastoria City', badge: 'Fen Badge', levelCap: 37, types: ['water'],
    locations: [],
  },
  {
    name: 'Cyrus', city: 'Celestic Town', badge: 'Team Galactic', levelCap: 37, types: [], kind: 'boss',
    locations: [
      { id: 'route-212', name: 'Route 212', order: 38 },
      { id: 'celestic-town-old-rod', name: 'Celestic Town (Old Rod)', order: 39 },
    ],
  },
  {
    name: 'Barry', city: 'Canalave City', badge: 'Rival', levelCap: 38, types: [], kind: 'rival',
    locations: [
      { id: 'fuego-ironworks', name: 'Fuego Ironworks', order: 40 },
      { id: 'route-220', name: 'Route 220', order: 41 },
      { id: 'route-221', name: 'Route 221', order: 42 },
    ],
  },
  {
    name: 'Byron', city: 'Canalave City', badge: 'Mine Badge', levelCap: 41, types: ['steel'],
    locations: [
      { id: 'canalave-city-old-rod', name: 'Canalave City (Old Rod)', order: 43 },
      { id: 'iron-island', name: 'Iron Island', order: 44 },
    ],
  },
  {
    name: 'Saturn', city: 'Valor Lakefront', badge: 'Team Galactic', levelCap: 41, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Mars', city: 'Lake Verity', badge: 'Team Galactic', levelCap: 41, types: [], kind: 'boss',
    locations: [
      { id: 'lake-verity', name: 'Lake Verity', order: 45 },
    ],
  },
  {
    name: 'Candice', city: 'Snowpoint City', badge: 'Icicle Badge', levelCap: 44, types: ['ice'],
    locations: [
      { id: 'route-216', name: 'Route 216', order: 46 },
      { id: 'route-217', name: 'Route 217', order: 47 },
      { id: 'acuity-lakefront', name: 'Acuity Lakefront', order: 48 },
    ],
  },
  {
    name: 'Cyrus & Saturn', city: 'Spear Pillar', badge: 'Team Galactic', levelCap: 46, types: [], kind: 'boss',
    locations: [
      { id: 'lake-acuity', name: 'Lake Acuity', order: 49 },
    ],
  },
  {
    name: 'Mars & Jupiter', city: 'Spear Pillar', badge: 'Team Galactic', levelCap: 46, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Cyrus', city: 'Distortion World', badge: 'Team Galactic', levelCap: 48, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Volkner', city: 'Sunyshore City', badge: 'Beacon Badge', levelCap: 50, types: ['electric'],
    locations: [
      { id: 'distortion-world', name: 'Distortion World', order: 50 },
      { id: 'sendoff-spring', name: 'Sendoff Spring', order: 51 },
      { id: 'lake-valor', name: 'Lake Valor', order: 52 },
      { id: 'lake-verity-mesprit', name: 'Lake Verity (Mesprit)', order: 53 },
      { id: 'lake-valor-azelf', name: 'Lake Valor (Azelf)', order: 54 },
      { id: 'lake-acuity-uxie', name: 'Lake Acuity (Uxie)', order: 55 },
      { id: 'route-222', name: 'Route 222', order: 56 },
      { id: 'sunyshore-city-old-rod', name: 'Sunyshore City (Old Rod)', order: 57 },
    ],
  },
  {
    name: 'Barry', city: 'Pokémon League', badge: 'Rival', levelCap: 51, types: [], kind: 'rival',
    locations: [
      { id: 'route-223', name: 'Route 223', order: 58 },
      { id: 'pokemon-league-old-rod', name: 'Pokémon League (Old Rod)', order: 59 },
      { id: 'victory-road', name: 'Victory Road', order: 60 },
    ],
  },
  { name: 'Aaron', city: 'Pokémon League', badge: 'Elite Four', levelCap: 53, types: ['bug'], kind: 'elite4', locations: [] },
  { name: 'Bertha', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['ground'], kind: 'elite4', locations: [] },
  { name: 'Flint', city: 'Pokémon League', badge: 'Elite Four', levelCap: 57, types: ['fire'], kind: 'elite4', locations: [] },
  { name: 'Lucian', city: 'Pokémon League', badge: 'Elite Four', levelCap: 59, types: ['psychic'], kind: 'elite4', locations: [] },
  { name: 'Cynthia', city: 'Pokémon League', badge: 'Champion', levelCap: 62, types: [], kind: 'champion', locations: [] },
]

// Flat route list derived from checkpoints (used by RouteTracker, ManageEncountersModal, etc.)
const gen4PlatinumRoutes: RouteInfo[] = gen4PlatinumCheckpoints.flatMap((cp) => cp.locations ?? [])

const gen4DPGyms: GymLeader[] = [
  { name: 'Barry', city: 'Route 203', badge: 'Rival', levelCap: 9, types: [], kind: 'rival' },
  { name: 'Mars', city: 'Valley Windworks', badge: 'Team Galactic', levelCap: 16, types: ['fire'], kind: 'boss' },
  { name: 'Roark', city: 'Oreburgh City', badge: 'Coal Badge', levelCap: 14, types: ['rock'] },
  { name: 'Jupiter', city: 'Eterna Building', badge: 'Team Galactic', levelCap: 20, types: ['poison'], kind: 'boss' },
  { name: 'Gardenia', city: 'Eterna City', badge: 'Forest Badge', levelCap: 22, types: ['grass'] },
  { name: 'Barry', city: 'Hearthome City', badge: 'Rival', levelCap: 21, types: [], kind: 'rival' },
  { name: 'Maylene', city: 'Veilstone City', badge: 'Cobble Badge', levelCap: 30, types: ['fighting'] },
  { name: 'Crasher Wake', city: 'Pastoria City', badge: 'Fen Badge', levelCap: 30, types: ['water'] },
  { name: 'Barry', city: 'Pastoria City', badge: 'Rival', levelCap: 28, types: [], kind: 'rival' },
  { name: 'Fantina', city: 'Hearthome City', badge: 'Relic Badge', levelCap: 36, types: ['ghost'] },
  { name: 'Saturn', city: 'Valor Lakefront', badge: 'Team Galactic', levelCap: 37, types: ['poison'], kind: 'boss' },
  { name: 'Mars', city: 'Lake Verity', badge: 'Team Galactic', levelCap: 39, types: ['fire'], kind: 'boss' },
  { name: 'Byron', city: 'Canalave City', badge: 'Mine Badge', levelCap: 39, types: ['steel'] },
  { name: 'Barry', city: 'Route 218', badge: 'Rival', levelCap: 35, types: [], kind: 'rival' },
  { name: 'Cyrus', city: 'Galactic HQ', badge: 'Team Galactic', levelCap: 43, types: ['dark'], kind: 'boss' },
  { name: 'Saturn', city: 'Galactic HQ', badge: 'Team Galactic', levelCap: 40, types: ['poison'], kind: 'boss' },
  { name: 'Candice', city: 'Snowpoint City', badge: 'Icicle Badge', levelCap: 42, types: ['ice'] },
  { name: 'Mars & Jupiter', city: 'Spear Pillar', badge: 'Team Galactic', levelCap: 46, types: [], kind: 'boss' },
  { name: 'Cyrus', city: 'Spear Pillar', badge: 'Team Galactic', levelCap: 48, types: ['dark'], kind: 'boss' },
  { name: 'Volkner', city: 'Sunyshore City', badge: 'Beacon Badge', levelCap: 49, types: ['electric'] },
  { name: 'Barry', city: 'Victory Road', badge: 'Rival', levelCap: 53, types: [], kind: 'rival' },
  { name: 'Aaron', city: 'Pokémon League', badge: 'Elite Four', levelCap: 57, types: ['bug'], kind: 'elite4' },
  { name: 'Bertha', city: 'Pokémon League', badge: 'Elite Four', levelCap: 59, types: ['ground'], kind: 'elite4' },
  { name: 'Flint', city: 'Pokémon League', badge: 'Elite Four', levelCap: 61, types: ['fire'], kind: 'elite4' },
  { name: 'Lucian', city: 'Pokémon League', badge: 'Elite Four', levelCap: 63, types: ['psychic'], kind: 'elite4' },
  { name: 'Cynthia', city: 'Pokémon League', badge: 'Champion', levelCap: 66, types: [], kind: 'champion' },
]


// ── Gen 5 (BW) ────────────────────────────────────────────────────────────────
// Checkpoints with gated locations. locations[] = routes accessible BEFORE this checkpoint.

// Fights, levels and places checked against Pokémon Black's own data (squiddonaut/pokeblack):
// trainer teams, story scripts and wild encounter tables. The battle list the app shows comes from
// leagueData.json ('bw', in story order); these checkpoints supply the route list and its order.
const gen5BWCheckpoints: GymLeader[] = [
  {
    name: 'Bianca', city: 'Nuvema Town', levelCap: 5, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-juniper', name: 'Starter (Gift — Prof. Juniper)', order: 0 },
    ],
  },
  {
    name: 'Cheren', city: 'Nuvema Town', levelCap: 5, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'route-1-unova', name: 'Route 1', order: 1 },
      { id: 'accumula-town', name: 'Accumula Town', order: 2 },
      { id: 'route-2-unova', name: 'Route 2', order: 3 },
    ],
  },
  {
    name: 'N', city: 'Accumula Town', badge: 'Team Plasma', levelCap: 7, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Bianca', city: 'Route 2', levelCap: 7, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'striaton-city', name: 'Striaton City', order: 4 },
      { id: 'dreamyard', name: 'Dreamyard', order: 5 },
    ],
  },
  {
    name: 'Cheren', city: 'Striaton City', levelCap: 8, badge: 'Rival', types: [], kind: 'rival',
    locations: [],
  },
  {
    name: 'Cilan / Cress / Chili', city: 'Striaton City', badge: 'Trio Badge', levelCap: 14, types: ['grass', 'fire', 'water'], kind: 'gym',
    locations: [
      { id: 'route-3-unova', name: 'Route 3', order: 6 },
    ],
  },
  {
    name: 'Cheren', city: 'Route 3', levelCap: 14, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'wellspring-cave', name: 'Wellspring Cave', order: 7 },
      { id: 'nacrene-city', name: 'Nacrene City', order: 8 },
    ],
  },
  {
    name: 'N', city: 'Nacrene City', badge: 'Team Plasma', levelCap: 13, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Lenora', city: 'Nacrene City', badge: 'Basic Badge', levelCap: 20, types: ['normal'], kind: 'gym',
    locations: [
      { id: 'pinwheel-forest', name: 'Pinwheel Forest', order: 9 },
      { id: 'castelia-city', name: 'Castelia City', order: 10 },
    ],
  },
  {
    name: 'Burgh', city: 'Castelia City', badge: 'Insect Badge', levelCap: 23, types: ['bug'], kind: 'gym',
    locations: [],
  },
  {
    name: 'Bianca', city: 'Castelia Gate', levelCap: 20, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'route-4-unova', name: 'Route 4', order: 11 },
      { id: 'desert-resort', name: 'Desert Resort', order: 12 },
      { id: 'relic-castle', name: 'Relic Castle', order: 13 },
    ],
  },
  {
    name: 'Cheren', city: 'Route 4', levelCap: 22, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'nimbasa-city', name: 'Nimbasa City', order: 14 },
      { id: 'route-16-unova', name: 'Route 16', order: 15 },
      { id: 'lostlorn-forest', name: 'Lostlorn Forest', order: 16 },
    ],
  },
  {
    name: 'N', city: 'Nimbasa City', badge: 'Team Plasma', levelCap: 22, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Elesa', city: 'Nimbasa City', badge: 'Bolt Badge', levelCap: 27, types: ['electric'], kind: 'gym',
    locations: [
      { id: 'route-5-unova', name: 'Route 5', order: 17 },
    ],
  },
  {
    name: 'Cheren', city: 'Route 5', levelCap: 26, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'driftveil-drawbridge', name: 'Driftveil Drawbridge', order: 18 },
      { id: 'driftveil-city', name: 'Driftveil City', order: 19 },
      { id: 'cold-storage', name: 'Cold Storage', order: 20 },
    ],
  },
  {
    name: 'Bianca', city: 'Driftveil City', levelCap: 28, badge: 'Rival', types: [], kind: 'rival',
    locations: [],
  },
  {
    name: 'Clay', city: 'Driftveil City', badge: 'Quake Badge', levelCap: 31, types: ['ground'], kind: 'gym',
    locations: [
      { id: 'route-6-unova', name: 'Route 6', order: 21 },
      { id: 'chargestone-cave', name: 'Chargestone Cave', order: 22 },
    ],
  },
  {
    name: 'N', city: 'Chargestone Cave', badge: 'Team Plasma', levelCap: 28, types: [], kind: 'boss',
    locations: [
      { id: 'mistralton-city', name: 'Mistralton City', order: 23 },
      { id: 'mistralton-cave', name: 'Mistralton Cave', order: 24 },
    ],
  },
  {
    name: 'Skyla', city: 'Mistralton City', badge: 'Jet Badge', levelCap: 35, types: ['flying'], kind: 'gym',
    locations: [
      { id: 'route-7-unova', name: 'Route 7', order: 25 },
      { id: 'celestial-tower', name: 'Celestial Tower', order: 26 },
      { id: 'twist-mountain', name: 'Twist Mountain', order: 27 },
    ],
  },
  {
    name: 'Cheren', city: 'Twist Mountain', levelCap: 35, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'icirrus-city', name: 'Icirrus City', order: 28 },
    ],
  },
  {
    name: 'Brycen', city: 'Icirrus City', badge: 'Freeze Badge', levelCap: 39, types: ['ice'], kind: 'gym',
    locations: [
      { id: 'dragonspiral-tower', name: 'Dragonspiral Tower', order: 29 },
      { id: 'route-8-unova', name: 'Route 8', order: 30 },
      { id: 'moor-of-icirrus', name: 'Moor of Icirrus', order: 31 },
    ],
  },
  {
    name: 'Bianca', city: 'Route 8', levelCap: 40, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'route-9-unova', name: 'Route 9', order: 32 },
      { id: 'challengers-cave', name: "Challenger's Cave (Black only)", order: 33 },
      { id: 'opelucid-city', name: 'Opelucid City', order: 34 },
    ],
  },
  {
    name: 'Drayden / Iris', city: 'Opelucid City', badge: 'Legend Badge', levelCap: 43, types: ['dragon'], kind: 'gym',
    locations: [
      { id: 'route-10-unova', name: 'Route 10', order: 35 },
    ],
  },
  {
    name: 'Cheren', city: 'Route 10', levelCap: 45, badge: 'Rival', types: [], kind: 'rival',
    locations: [
      { id: 'victory-road-unova', name: 'Victory Road (Unova)', order: 36 },
      { id: 'trial-chamber', name: 'Trial Chamber', order: 37 },
      { id: 'pokemon-league-unova', name: 'Pokémon League (Unova)', order: 38 },
    ],
  },
  { name: 'Shauntal', city: 'Pokémon League', badge: 'Elite Four', levelCap: 50, types: ['ghost'], kind: 'elite4', locations: [] },
  { name: 'Grimsley', city: 'Pokémon League', badge: 'Elite Four', levelCap: 50, types: ['dark'], kind: 'elite4', locations: [] },
  { name: 'Caitlin', city: 'Pokémon League', badge: 'Elite Four', levelCap: 50, types: ['psychic'], kind: 'elite4', locations: [] },
  { name: 'Marshal', city: 'Pokémon League', badge: 'Elite Four', levelCap: 50, types: ['fighting'], kind: 'elite4', locations: [] },
  {
    name: 'N', city: "N's Castle", badge: 'Final Boss', levelCap: 52, types: [], kind: 'boss',
    locations: [],
  },
  {
    name: 'Ghetsis', city: "N's Castle", badge: 'Final Boss', levelCap: 54, types: [], kind: 'boss',
    locations: [
      { id: 'route-11-unova', name: 'Route 11', order: 39 },
      { id: 'route-12-unova', name: 'Route 12', order: 40 },
      { id: 'village-bridge', name: 'Village Bridge', order: 41 },
      { id: 'route-13-unova', name: 'Route 13', order: 42 },
      { id: 'undella-town', name: 'Undella Town', order: 43 },
      { id: 'undella-bay', name: 'Undella Bay', order: 44 },
      { id: 'route-14-unova', name: 'Route 14', order: 45 },
      { id: 'abundant-shrine', name: 'Abundant Shrine', order: 46 },
      { id: 'route-15-unova', name: 'Route 15', order: 47 },
      { id: 'white-forest', name: 'White Forest (White only)', order: 48 },
      { id: 'marvelous-bridge', name: 'Marvelous Bridge', order: 49 },
      { id: 'route-17-unova', name: 'Route 17', order: 50 },
      { id: 'route-18-unova', name: 'Route 18', order: 51 },
      { id: 'gift-larvesta-route18', name: 'Larvesta Egg (Gift — NPC House, Route 18)', order: 52 },
      { id: 'p2-laboratory', name: 'P2 Laboratory', order: 53 },
      { id: 'liberty-garden', name: 'Liberty Garden', order: 54 },
      { id: 'giant-chasm', name: 'Giant Chasm', order: 55 },
      { id: 'guidance-chamber-bw', name: 'Guidance Chamber', order: 56 },
    ],
  },
  { name: 'Alder', city: 'Pokémon League', badge: 'Champion (Post-Game)', levelCap: 77, types: [], kind: 'champion', locations: [] },
]

const gen5BWRoutes: RouteInfo[] = gen5BWCheckpoints.flatMap((cp) => cp.locations ?? [])

// ── Gen 5 (B2W2) ──────────────────────────────────────────────────────────────
// locations[] = what opens once that fight is won (the first fight's are open from the start).

// Fights and levels checked against the Black 2/White 2 decompilation (Normal Mode).
// The battle list the app shows comes from leagueData.json ('b2w2', in story order);
// these checkpoints supply the encounter list and what opens it. When each place opens
// was researched from the story, not from wild levels, and checked by a player:
// Surf comes after Clay and the Plasma Frigate, Waterfall at Victory Road, and the
// Super Rod only after the Champion, so water-only places are listed from Surf on.
// "A|B" in a name is Black 2's version|White 2's.

type Extra = Pick<RouteInfo, 'only' | 'place'>
const enc = (id: string, name: string, extra: Extra = {}): RouteInfo => ({ id, name, order: 0, ...extra })
const OPTIONAL: Extra = { only: 'optional' }
const RETIRED: Extra = { only: 'retired' }
const fight = (name: string, city: string, badge: string, levelCap: number, kind: GymLeader['kind'], types: string[], locations: RouteInfo[] = []): GymLeader =>
  ({ name, city, badge, levelCap, types, kind, locations })

const gen5B2W2Checkpoints: GymLeader[] = [
  fight('Hugh', 'Aspertia City', 'Rival', 5, 'rival', [], [
    enc('gift-starter-juniper-b2w2', 'Starter (Gift — Aspertia City)', { place: 'Aspertia City' }),
    enc('route-19-unova', 'Route 19'),
    enc('route-20-unova', 'Route 20'),
    enc('floccesy-ranch', 'Floccesy Ranch'),
    enc('floccesy-town', 'Floccesy Town', RETIRED),
    enc('gift-riolu-floccesy', 'Riolu Egg (Gift — Floccesy Ranch)', RETIRED),
  ]),
  fight('Hugh', 'Floccesy Ranch', 'Rival', 8, 'rival', []),
  fight('Cheren', 'Aspertia City', 'Basic Badge', 13, 'gym', ['normal'], [
    enc('virbank-complex', 'Virbank Complex'),
  ]),
  fight('Roxie', 'Virbank City', 'Toxic Badge', 18, 'gym', ['poison'], [
    enc('route-4-b2w2', 'Route 4'),
    enc('castelia-sewers', 'Castelia Sewers'),
    enc('castelia-city-b2w2', 'Castelia City'),
    enc('relic-passage', 'Relic Passage'),
  ]),
  fight('Burgh', 'Castelia City', 'Insect Badge', 24, 'gym', ['bug']),
  fight('Colress', 'Route 4', 'Team Plasma', 23, 'boss', [], [
    enc('desert-resort-b2w2', 'Desert Resort'),
    enc('relic-castle-b2w2', 'Relic Castle'),
    enc('static-route-4-b2w2', 'Mandibuzz|Braviary (Static — Route 4)', { ...OPTIONAL, place: 'Route 4' }),
    enc('route-16-b2w2', 'Route 16'),
    enc('lostlorn-forest-b2w2', 'Lostlorn Forest'),
    enc('route-5-b2w2', 'Route 5'),
    enc('hidden-grotto-b2w2', 'Hidden Grotto'),
    enc('nimbasa-city', 'Nimbasa City', RETIRED),
  ]),
  fight('Elesa', 'Nimbasa City', 'Bolt Badge', 30, 'gym', ['electric']),
  fight('Charles', 'Route 5', 'Heartbreaker', 26, 'other', [], [
    enc('driftveil-drawbridge', 'Driftveil Drawbridge'),
    enc('route-6-b2w2', 'Route 6'),
    enc('gift-deerling-b2w2', 'Deerling (Gift — Route 6)', { place: 'Route 6' }),
    enc('chargestone-cave-b2w2', 'Chargestone Cave'),
  ]),
  fight('Rood', 'Driftveil City', 'Former Team Plasma', 27, 'other', [], [
    // The id of the old "Driftveil City" entry: the Zorua is all there is to get there
    enc('driftveil-city-b2w2', "N's Zorua (Gift — Driftveil City)", { place: 'Driftveil City' }),
  ]),
  fight('Clay', 'Driftveil City', 'Quake Badge', 33, 'gym', ['ground'], [
    enc('static-volcarona-b2w2', 'Volcarona (Static — Relic Castle)', { ...OPTIONAL, place: 'Relic Castle' }),
    enc('aspertia-city', 'Aspertia City'),
    enc('virbank-city', 'Virbank City'),
    enc('mistralton-cave-b2w2', 'Mistralton Cave'),
    enc('guidance-chamber', 'Guidance Chamber'),
    enc('route-7-b2w2', 'Route 7'),
    enc('celestial-tower', 'Celestial Tower'),
    enc('mistralton-city-b2w2', 'Mistralton City', RETIRED),
  ]),
  fight('Skyla', 'Mistralton City', 'Jet Badge', 39, 'gym', ['flying'], [
    enc('strange-house', 'Strange House'),
    enc('reversal-mountain', 'Reversal Mountain'),
    enc('undella-town-b2w2', 'Undella Town'),
    enc('undella-bay-b2w2', 'Undella Bay'),
    enc('static-jellicent-b2w2', 'Jellicent (Static — Undella Bay)', { ...OPTIONAL, place: 'Undella Bay' }),
    enc('seaside-cave', 'Seaside Cave'),
    enc('route-14-b2w2', 'Route 14'),
  ]),
  fight('Hugh', 'Undella Town', 'Rival', 41, 'rival', [], [
    enc('route-13-b2w2', 'Route 13'),
    enc('static-cobalion-b2w2', 'Cobalion (Static — Route 13)', { place: 'Route 13' }),
  ]),
  fight('Zinzolin', 'Lacunosa Town', 'Team Plasma', 44, 'boss', [], [
    enc('route-12-b2w2', 'Route 12'),
    enc('village-bridge-b2w2', 'Village Bridge'),
    enc('route-11-b2w2', 'Route 11'),
    enc('static-virizion-b2w2', 'Virizion (Static — Route 11)', { place: 'Route 11' }),
    enc('route-9-b2w2', 'Route 9'),
    enc('opelucid-city-b2w2', 'Opelucid City', RETIRED),
  ]),
  fight('Drayden', 'Opelucid City', 'Legend Badge', 48, 'gym', ['dragon']),
  fight('Zinzolin', 'Opelucid City', 'Team Plasma', 48, 'boss', []),
  fight('Shadow Triad', 'Opelucid City', 'Team Plasma', 48, 'boss', [], [
    enc('humilau-city', 'Humilau City'),
    enc('route-21-unova', 'Route 21'),
    enc('route-22-b2w2', 'Route 22'),
    enc('giant-chasm-b2w2', 'Giant Chasm'),
    enc('route-22-b2w2-2', 'Route 22 (sea)', RETIRED),
  ]),
  fight('Marlon', 'Humilau City', 'Wave Badge', 51, 'gym', ['water'], [
    enc('static-terrakion-b2w2', 'Terrakion (Static — Route 22)', { place: 'Route 22' }),
    enc('static-crustle-b2w2', 'Crustle (Static — Seaside Cave)', { ...OPTIONAL, place: 'Seaside Cave' }),
  ]),
  fight('Zinzolin', 'Plasma Frigate', 'Team Plasma', 50, 'boss', []),
  fight('Shadow Triad', 'Plasma Frigate', 'Team Plasma', 51, 'boss', []),
  fight('Zinzolin', 'Plasma Frigate', 'Team Plasma', 51, 'boss', []),
  fight('Colress', 'Plasma Frigate', 'Team Plasma', 52, 'boss', []),
  fight('Ghetsis', 'Giant Chasm', 'Team Plasma', 52, 'boss', [], [
    enc('route-23-b2w2', 'Route 23'),
    enc('victory-road-b2w2', 'Victory Road'),
    enc('abundant-shrine-b2w2', 'Abundant Shrine'),
    enc('pokemon-league-b2w2', 'Pokémon League', RETIRED),
  ]),
  fight('Hugh', 'Victory Road', 'Rival', 57, 'rival', []),
  fight('Shauntal', 'Pokémon League', 'Elite Four', 58, 'elite4', ['ghost']),
  fight('Grimsley', 'Pokémon League', 'Elite Four', 58, 'elite4', ['dark']),
  fight('Caitlin', 'Pokémon League', 'Elite Four', 58, 'elite4', ['psychic']),
  fight('Marshal', 'Pokémon League', 'Elite Four', 58, 'elite4', ['fighting']),
  fight('Iris', 'Pokémon League', 'Champion', 59, 'champion', ['dragon'], ([
    ['gift-eevee-castelia-b2w2', 'Eevee (Gift — Castelia City)', 'Castelia City'],
    ['gift-floccesy-b2w2', 'Gible|Dratini (Gift — Floccesy Town)', 'Floccesy Town'],
    ['pinwheel-forest-b2w2', 'Pinwheel Forest'],
    ['nacrene-city-b2w2', 'Happiny Egg (Gift — Nacrene City)', 'Nacrene City'],
    ['gift-fossil-b2w2', 'Fossil (Gift — Nacrene City)', 'Nacrene City'],
    ['route-3-b2w2', 'Route 3'],
    ['wellspring-cave-b2w2', 'Wellspring Cave'],
    ['striaton-city-b2w2', 'Striaton City'],
    ['dreamyard-b2w2', 'Dreamyard'],
    ['static-lati-b2w2', 'Latios|Latias (Static — Dreamyard)', 'Dreamyard'],
    ['route-2-b2w2', 'Route 2'],
    ['route-1-b2w2', 'Route 1'],
    ['route-17-b2w2', 'Route 17'],
    ['route-18-b2w2', 'Route 18'],
    ['p2-laboratory-b2w2', 'P2 Laboratory'],
    ['marvelous-bridge-b2w2', 'Marvelous Bridge'],
    ['gift-magikarp-marvelous', 'Magikarp (Bought — Marvelous Bridge)', 'Marvelous Bridge'],
    ['static-cresselia-b2w2', 'Cresselia (Static — Marvelous Bridge)', 'Marvelous Bridge'],
    ['route-15-b2w2', 'Route 15'],
    ['static-heatran-b2w2', 'Heatran (Static — Reversal Mountain)', 'Reversal Mountain'],
    ['clay-tunnel', 'Clay Tunnel'],
    ['underground-ruins', 'Underground Ruins'],
    ['rock-peak-chamber', 'Rock Peak Chamber'],
    ['iceberg-chamber', 'Iceberg Chamber'],
    ['iron-chamber', 'Iron Chamber'],
    ['static-regirock-b2w2', 'Regirock (Static — Underground Ruins)', 'Underground Ruins'],
    ['static-regice-b2w2', 'Regice (Static — Underground Ruins)', 'Underground Ruins'],
    ['static-registeel-b2w2', 'Registeel (Static — Underground Ruins)', 'Underground Ruins'],
    ['twist-mountain-b2w2', 'Twist Mountain'],
    ['static-regigigas-b2w2', 'Regigigas (Static — Twist Mountain)', 'Twist Mountain'],
    ['icirrus-city-b2w2', 'Icirrus City'],
    ['dragonspiral-tower-b2w2', 'Dragonspiral Tower'],
    ['static-dragon-b2w2', 'Zekrom|Reshiram (Static — Dragonspiral Tower)', 'Dragonspiral Tower'],
    ['route-8-b2w2', 'Route 8'],
    ['moor-of-icirrus-b2w2', 'Moor of Icirrus'],
    ['static-uxie-b2w2', 'Uxie (Static — Nacrene City)', 'Nacrene City'],
    ['static-mesprit-b2w2', 'Mesprit (Static — Celestial Tower)', 'Celestial Tower'],
    ['static-azelf-b2w2', 'Azelf (Static — Route 23)', 'Route 23'],
    ['static-kyurem-b2w2', 'Kyurem (Static — Giant Chasm)', 'Giant Chasm'],
    ['nature-preserve', 'Nature Preserve'],
    ['static-haxorus-b2w2', 'Haxorus (Static — Nature Preserve)', 'Nature Preserve'],
  ] as [string, string, string?][]).map(([id, name, place]) => enc(id, name, { only: 'postgame', ...(place ? { place } : {}) }))),
]

/** The encounter list in story order, with version-specific names for Black 2 (0) or White 2 (1) */
const gen5B2W2Routes = (version: 0 | 1): RouteInfo[] => gen5B2W2Checkpoints
  .flatMap((cp) => cp.locations ?? [])
  .map((r, order) => ({ ...r, order, name: r.name.replace(/(\w+)\|(\w+)/, `$${version + 1}`) }))

// ── Gen 6 ─────────────────────────────────────────────────────────────────────

const gen6XYCheckpoints: GymLeader[] = [
  {
    name: 'Shauna', city: 'Aquacorde Town', badge: 'Rival', levelCap: 5, types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-sycamore', name: 'Starter (Gift — Prof. Sycamore)', order: 0 },
      { id: 'route-2-kalos', name: 'Route 2', order: 1 },
      { id: 'santalune-forest', name: 'Santalune Forest', order: 2 },
      { id: 'route-3-kalos', name: 'Route 3', order: 3 },
    ],
  },
  {
    name: 'Viola', city: 'Santalune City', badge: 'Bug Badge', levelCap: 12, types: ['bug'],
    locations: [
      { id: 'route-22-kalos', name: 'Route 22', order: 4 },
      { id: 'route-4-kalos', name: 'Route 4', order: 5 },
      { id: 'route-5-kalos', name: 'Route 5', order: 6 },
      { id: 'camphrier-town', name: 'Camphrier Town', order: 7 },
      { id: 'route-6-kalos', name: 'Route 6', order: 8 },
      { id: 'connecting-cave', name: 'Connecting Cave', order: 9 },
      { id: 'route-7-kalos', name: 'Route 7', order: 10 },
      { id: 'rivière-walk', name: 'Rivière Walk', order: 11 },
      { id: 'route-8-kalos', name: 'Route 8', order: 12 },
      { id: 'ambrette-town', name: 'Ambrette Town', order: 13 },
      { id: 'glittering-cave', name: 'Glittering Cave', order: 14 },
      { id: 'route-9-kalos', name: 'Route 9', order: 15 },
    ],
  },
  {
    name: 'Grant', city: 'Cyllage City', badge: 'Cliff Badge', levelCap: 25, types: ['rock'],
    locations: [
      { id: 'route-10-kalos', name: 'Route 10', order: 16 },
      { id: 'route-11-kalos', name: 'Route 11', order: 17 },
      { id: 'reflection-cave', name: 'Reflection Cave', order: 18 },
      { id: 'route-12-kalos', name: 'Route 12', order: 19 },
      { id: 'azure-bay', name: 'Azure Bay', order: 20 },
    ],
  },
  {
    name: 'Korrina', city: 'Shalour City', badge: 'Rumble Badge', levelCap: 32, types: ['fighting'],
    locations: [
      { id: 'route-13-kalos', name: 'Route 13', order: 21 },
      { id: 'route-14-kalos', name: 'Route 14', order: 22 },
      { id: 'route-15-kalos', name: 'Route 15', order: 23 },
      { id: 'route-16-kalos', name: 'Route 16', order: 24 },
      { id: 'lost-hotel', name: 'Lost Hotel', order: 25 },
      { id: 'frost-cavern', name: 'Frost Cavern', order: 26 },
      { id: 'route-17-kalos', name: 'Route 17', order: 27 },
    ],
  },
  {
    name: 'Ramos', city: 'Coumarine City', badge: 'Plant Badge', levelCap: 34, types: ['grass'],
    locations: [
      { id: 'route-18-kalos', name: 'Route 18', order: 28 },
      { id: 'sea-spirit-den', name: 'Sea Spirit\'s Den', order: 29 },
    ],
  },
  {
    name: 'Clemont', city: 'Lumiose City', badge: 'Voltage Badge', levelCap: 37, types: ['electric'],
    locations: [
      { id: 'pokemon-village', name: 'Pokémon Village', order: 30 },
      { id: 'route-19-kalos', name: 'Route 19', order: 31 },
      { id: 'route-20-kalos', name: 'Route 20', order: 32 },
    ],
  },
  {
    name: 'Valerie', city: 'Laverre City', badge: 'Fairy Badge', levelCap: 42, types: ['fairy'],
    locations: [
      { id: 'route-21-kalos', name: 'Route 21', order: 33 },
    ],
  },
  {
    name: 'Olympia', city: 'Anistar City', badge: 'Psychic Badge', levelCap: 48, types: ['psychic'],
    locations: [
      { id: 'route-16-kalos-upper', name: 'Route 16 (upper area)', order: 34 },
    ],
  },
  {
    name: 'Wulfric', city: 'Snowbelle City', badge: 'Iceberg Badge', levelCap: 59, types: ['ice'],
    locations: [
      { id: 'victory-road-kalos', name: 'Victory Road', order: 35 },
    ],
  },
  {
    name: 'Malva', city: 'Pokémon League', badge: 'Elite Four', levelCap: 65, types: ['fire'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Siebold', city: 'Pokémon League', badge: 'Elite Four', levelCap: 65, types: ['water'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Wikstrom', city: 'Pokémon League', badge: 'Elite Four', levelCap: 65, types: ['steel'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Drasna', city: 'Pokémon League', badge: 'Elite Four', levelCap: 65, types: ['dragon'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Diantha', city: 'Pokémon League', badge: 'Champion', levelCap: 68, types: ['normal', 'psychic', 'fighting', 'fairy', 'steel', 'ghost'], kind: 'champion',
    locations: [],
  },
]

const gen6XYRoutes: RouteInfo[] = gen6XYCheckpoints.flatMap((cp) => cp.locations ?? [])

const gen6OrasCheckpoints: GymLeader[] = [
  {
    name: 'May / Brendan', city: 'Route 103', badge: 'Rival', levelCap: 5, types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-birch-oras', name: 'Starter (Gift — Prof. Birch)', order: 0 },
      { id: 'route-101-oras', name: 'Route 101', order: 1 },
      { id: 'route-102-oras', name: 'Route 102', order: 2 },
      { id: 'route-103-oras', name: 'Route 103', order: 3 },
      { id: 'route-104-oras', name: 'Route 104', order: 4 },
      { id: 'petalburg-woods-oras', name: 'Petalburg Woods', order: 5 },
    ],
  },
  {
    name: 'Roxanne', city: 'Rustboro City', badge: 'Stone Badge', levelCap: 15, types: ['rock'],
    locations: [
      { id: 'route-116-oras', name: 'Route 116', order: 6 },
      { id: 'rusturf-tunnel-oras', name: 'Rusturf Tunnel', order: 7 },
      { id: 'route-105-oras', name: 'Route 105', order: 8 },
      { id: 'route-106-oras', name: 'Route 106', order: 9 },
      { id: 'dewford-town-oras', name: 'Dewford Town', order: 10 },
      { id: 'granite-cave-oras', name: 'Granite Cave', order: 11 },
    ],
  },
  {
    name: 'Brawly', city: 'Dewford Town', badge: 'Knuckle Badge', levelCap: 18, types: ['fighting'],
    locations: [
      { id: 'route-107-oras', name: 'Route 107', order: 12 },
      { id: 'route-108-oras', name: 'Route 108', order: 13 },
      { id: 'route-109-oras', name: 'Route 109', order: 14 },
      { id: 'slateport-city-oras', name: 'Slateport City', order: 15 },
      { id: 'route-110-oras', name: 'Route 110', order: 16 },
      { id: 'route-103-upper-oras', name: 'Route 103 (upper)', order: 17 },
      { id: 'route-111-oras', name: 'Route 111', order: 18 },
      { id: 'route-112-oras', name: 'Route 112', order: 19 },
      { id: 'fiery-path-oras', name: 'Fiery Path', order: 20 },
    ],
  },
  {
    name: 'Wattson', city: 'Mauville City', badge: 'Dynamo Badge', levelCap: 22, types: ['electric'],
    locations: [
      { id: 'route-117-oras', name: 'Route 117', order: 21 },
      { id: 'route-113-oras', name: 'Route 113', order: 22 },
      { id: 'route-114-oras', name: 'Route 114', order: 23 },
      { id: 'meteor-falls-oras', name: 'Meteor Falls', order: 24 },
      { id: 'route-115-oras', name: 'Route 115', order: 25 },
    ],
  },
  {
    name: 'Flannery', city: 'Lavaridge Town', badge: 'Heat Badge', levelCap: 30, types: ['fire'],
    locations: [
      { id: 'route-111-desert-oras', name: 'Route 111 (Desert)', order: 26 },
      { id: 'route-118-oras', name: 'Route 118', order: 27 },
      { id: 'route-119-oras', name: 'Route 119', order: 28 },
      { id: 'fortree-city-oras', name: 'Fortree City', order: 29 },
      { id: 'route-120-oras', name: 'Route 120', order: 30 },
      { id: 'route-121-oras', name: 'Route 121', order: 31 },
      { id: 'safari-zone-oras', name: 'Safari Zone', order: 32 },
      { id: 'route-122-oras', name: 'Route 122', order: 33 },
      { id: 'mt-pyre-oras', name: 'Mt. Pyre', order: 34 },
    ],
  },
  {
    name: 'Norman', city: 'Petalburg City', badge: 'Balance Badge', levelCap: 32, types: ['normal'],
    locations: [
      { id: 'route-123-oras', name: 'Route 123', order: 35 },
      { id: 'route-124-oras', name: 'Route 124', order: 36 },
      { id: 'mossdeep-city-oras', name: 'Mossdeep City', order: 37 },
      { id: 'route-125-oras', name: 'Route 125', order: 38 },
      { id: 'shoal-cave-oras', name: 'Shoal Cave', order: 39 },
    ],
  },
  {
    name: 'Tate & Liza', city: 'Mossdeep City', badge: 'Mind Badge', levelCap: 40, types: ['psychic'],
    locations: [
      { id: 'route-126-oras', name: 'Route 126', order: 40 },
      { id: 'seafloor-cavern-oras', name: 'Seafloor Cavern', order: 41 },
      { id: 'route-127-oras', name: 'Route 127', order: 42 },
      { id: 'route-128-oras', name: 'Route 128', order: 43 },
      { id: 'sootopolis-city-oras', name: 'Sootopolis City', order: 44 },
    ],
  },
  {
    name: 'Wallace', city: 'Sootopolis City', badge: 'Rain Badge', levelCap: 46, types: ['water'],
    locations: [
      { id: 'route-129-oras', name: 'Route 129', order: 45 },
      { id: 'route-130-oras', name: 'Route 130', order: 46 },
      { id: 'route-131-oras', name: 'Route 131', order: 47 },
      { id: 'ever-grande-city-oras', name: 'Ever Grande City', order: 48 },
      { id: 'victory-road-oras', name: 'Victory Road', order: 49 },
    ],
  },
  {
    name: 'Sidney', city: 'Pokémon League', badge: 'Elite Four', levelCap: 48, types: ['dark'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Phoebe', city: 'Pokémon League', badge: 'Elite Four', levelCap: 51, types: ['ghost'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Glacia', city: 'Pokémon League', badge: 'Elite Four', levelCap: 53, types: ['ice'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Drake', city: 'Pokémon League', badge: 'Elite Four', levelCap: 53, types: ['dragon'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Steven', city: 'Pokémon League', badge: 'Champion', levelCap: 58, types: ['steel', 'rock', 'ground'], kind: 'champion',
    locations: [],
  },
]

const gen6OrasRoutes: RouteInfo[] = gen6OrasCheckpoints.flatMap((cp) => cp.locations ?? [])

// ── Gen 7 ─────────────────────────────────────────────────────────────────────

const gen7SMCheckpoints: GymLeader[] = [
  {
    name: 'Hau', city: 'Route 1', badge: 'Rival', levelCap: 5, types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-kukui', name: 'Starter (Gift — Prof. Kukui)', order: 0 },
      { id: 'route-1-alola', name: 'Route 1', order: 1 },
      { id: 'iki-town', name: 'Iki Town', order: 2 },
      { id: 'route-2-alola', name: 'Route 2', order: 3 },
      { id: 'hau-oli-city', name: 'Hau\'oli City', order: 4 },
      { id: 'hau-oli-outskirts', name: 'Hau\'oli Outskirts', order: 5 },
      { id: 'route-3-alola', name: 'Route 3', order: 6 },
      { id: 'melemele-meadow', name: 'Melemele Meadow', order: 7 },
      { id: 'kala-e-bay', name: 'Kala\'e Bay', order: 8 },
      { id: 'seaward-cave', name: 'Seaward Cave', order: 9 },
    ],
  },
  {
    name: 'Ilima', city: 'Verdant Cavern', badge: 'Normal Trial', levelCap: 14, types: ['normal'], kind: 'other',
    locations: [
      { id: 'route-4-alola', name: 'Route 4', order: 10 },
      { id: 'paniola-town', name: 'Paniola Town', order: 11 },
      { id: 'route-5-alola', name: 'Route 5', order: 12 },
      { id: 'paniola-ranch', name: 'Paniola Ranch', order: 13 },
      { id: 'route-6-alola', name: 'Route 6', order: 14 },
      { id: 'royal-avenue', name: 'Royal Avenue', order: 15 },
      { id: 'route-7-alola', name: 'Route 7', order: 16 },
      { id: 'wela-volcano-park', name: 'Wela Volcano Park', order: 17 },
      { id: 'route-8-alola', name: 'Route 8', order: 18 },
      { id: 'lush-jungle', name: 'Lush Jungle', order: 19 },
    ],
  },
  {
    name: 'Lana', city: 'Brooklet Hill', badge: 'Water Trial', levelCap: 23, types: ['water'], kind: 'other',
    locations: [],
  },
  {
    name: 'Kiawe', city: 'Wela Volcano Park', badge: 'Fire Trial', levelCap: 23, types: ['fire'], kind: 'other',
    locations: [],
  },
  {
    name: 'Mallow', city: 'Lush Jungle', badge: 'Grass Trial', levelCap: 25, types: ['grass'], kind: 'other',
    locations: [
      { id: 'route-9-alola', name: 'Route 9', order: 20 },
      { id: 'konikoni-city', name: 'Konikoni City', order: 21 },
      { id: 'akala-outskirts', name: 'Akala Outskirts', order: 22 },
      { id: 'diglett-tunnel', name: 'Diglett\'s Tunnel', order: 23 },
      { id: 'route-11-alola', name: 'Route 11', order: 24 },
      { id: 'route-12-alola', name: 'Route 12', order: 25 },
      { id: 'blush-mountain', name: 'Blush Mountain', order: 26 },
      { id: 'route-13-alola', name: 'Route 13', order: 27 },
      { id: 'route-14-alola', name: 'Route 14', order: 28 },
      { id: 'tapu-village', name: 'Tapu Village', order: 29 },
      { id: 'route-15-alola', name: 'Route 15', order: 30 },
      { id: 'route-16-alola', name: 'Route 16', order: 31 },
      { id: 'ula-ula-meadow', name: 'Ula\'ula Meadow', order: 32 },
      { id: 'po-town', name: 'Po Town', order: 33 },
    ],
  },
  {
    name: 'Sophocles', city: 'Hokulani Observatory', badge: 'Electric Trial', levelCap: 33, types: ['electric'], kind: 'other',
    locations: [],
  },
  {
    name: 'Acerola', city: 'Thrifty Megamart', badge: 'Ghost Trial', levelCap: 33, types: ['ghost'], kind: 'other',
    locations: [
      { id: 'route-17-alola', name: 'Route 17', order: 34 },
      { id: 'route-10-alola', name: 'Route 10', order: 35 },
      { id: 'mount-hokulani', name: 'Mount Hokulani', order: 36 },
      { id: 'mount-lanakila', name: 'Mount Lanakila', order: 37 },
      { id: 'ruins-of-conflict', name: 'Ruins of Conflict', order: 38 },
      { id: 'aether-paradise', name: 'Aether Paradise', order: 39 },
      { id: 'poni-wilds', name: 'Poni Wilds', order: 40 },
      { id: 'ancient-poni-path', name: 'Ancient Poni Path', order: 41 },
      { id: 'poni-meadow', name: 'Poni Meadow', order: 42 },
      { id: 'resolution-cave', name: 'Resolution Cave', order: 43 },
      { id: 'poni-coast', name: 'Poni Coast', order: 44 },
      { id: 'poni-gauntlet', name: 'Poni Gauntlet', order: 45 },
    ],
  },
  {
    name: 'Mina', city: 'Seafolk Village', badge: 'Fairy Trial', levelCap: 51, types: ['fairy'], kind: 'other',
    locations: [],
  },
  {
    name: 'Hapu', city: 'Exeggutor Island', badge: 'Grand Trial', levelCap: 51, types: ['ground'], kind: 'other',
    locations: [],
  },
  {
    name: 'Molayne', city: 'Pokémon League', badge: 'Elite Four', levelCap: 54, types: ['steel'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Olivia', city: 'Pokémon League', badge: 'Elite Four', levelCap: 54, types: ['rock'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Acerola', city: 'Pokémon League', badge: 'Elite Four', levelCap: 54, types: ['ghost'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Kahili', city: 'Pokémon League', badge: 'Elite Four', levelCap: 54, types: ['flying'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Hau', city: 'Pokémon League', badge: 'Champion', levelCap: 57, types: [], kind: 'champion',
    locations: [],
  },
]

const gen7SMRoutes: RouteInfo[] = gen7SMCheckpoints.flatMap((cp) => cp.locations ?? [])

const gen7USUMCheckpoints: GymLeader[] = [
  {
    name: 'Hau', city: 'Route 1', badge: 'Rival', levelCap: 5, types: [], kind: 'rival',
    locations: [
      { id: 'gift-starter-kukui-usum', name: 'Starter (Gift — Prof. Kukui)', order: 0 },
      { id: 'route-1-alola-usum', name: 'Route 1', order: 1 },
      { id: 'iki-town-usum', name: 'Iki Town', order: 2 },
      { id: 'route-2-alola-usum', name: 'Route 2', order: 3 },
      { id: 'hau-oli-city-usum', name: 'Hau\'oli City', order: 4 },
      { id: 'hau-oli-outskirts-usum', name: 'Hau\'oli Outskirts', order: 5 },
      { id: 'route-3-alola-usum', name: 'Route 3', order: 6 },
      { id: 'melemele-meadow-usum', name: 'Melemele Meadow', order: 7 },
    ],
  },
  {
    name: 'Ilima', city: 'Verdant Cavern', badge: 'Normal Trial', levelCap: 14, types: ['normal'], kind: 'other',
    locations: [
      { id: 'route-4-alola-usum', name: 'Route 4', order: 8 },
      { id: 'paniola-town-usum', name: 'Paniola Town', order: 9 },
      { id: 'route-5-alola-usum', name: 'Route 5', order: 10 },
      { id: 'paniola-ranch-usum', name: 'Paniola Ranch', order: 11 },
      { id: 'route-6-alola-usum', name: 'Route 6', order: 12 },
      { id: 'royal-avenue-usum', name: 'Royal Avenue', order: 13 },
      { id: 'route-7-alola-usum', name: 'Route 7', order: 14 },
      { id: 'wela-volcano-park-usum', name: 'Wela Volcano Park', order: 15 },
      { id: 'route-8-alola-usum', name: 'Route 8', order: 16 },
      { id: 'lush-jungle-usum', name: 'Lush Jungle', order: 17 },
    ],
  },
  {
    name: 'Lana', city: 'Brooklet Hill', badge: 'Water Trial', levelCap: 23, types: ['water'], kind: 'other',
    locations: [],
  },
  {
    name: 'Kiawe', city: 'Wela Volcano Park', badge: 'Fire Trial', levelCap: 23, types: ['fire'], kind: 'other',
    locations: [],
  },
  {
    name: 'Mallow', city: 'Lush Jungle', badge: 'Grass Trial', levelCap: 25, types: ['grass'], kind: 'other',
    locations: [
      { id: 'route-9-alola-usum', name: 'Route 9', order: 18 },
      { id: 'konikoni-city-usum', name: 'Konikoni City', order: 19 },
      { id: 'akala-outskirts-usum', name: 'Akala Outskirts', order: 20 },
      { id: 'diglett-tunnel-usum', name: 'Diglett\'s Tunnel', order: 21 },
      { id: 'route-11-alola-usum', name: 'Route 11', order: 22 },
      { id: 'route-12-alola-usum', name: 'Route 12', order: 23 },
      { id: 'blush-mountain-usum', name: 'Blush Mountain', order: 24 },
      { id: 'route-13-alola-usum', name: 'Route 13', order: 25 },
      { id: 'route-14-alola-usum', name: 'Route 14', order: 26 },
      { id: 'tapu-village-usum', name: 'Tapu Village', order: 27 },
      { id: 'route-15-alola-usum', name: 'Route 15', order: 28 },
      { id: 'route-16-alola-usum', name: 'Route 16', order: 29 },
      { id: 'ula-ula-meadow-usum', name: 'Ula\'ula Meadow', order: 30 },
      { id: 'po-town-usum', name: 'Po Town', order: 31 },
    ],
  },
  {
    name: 'Sophocles', city: 'Hokulani Observatory', badge: 'Electric Trial', levelCap: 33, types: ['electric'], kind: 'other',
    locations: [],
  },
  {
    name: 'Acerola', city: 'Thrifty Megamart', badge: 'Ghost Trial', levelCap: 33, types: ['ghost'], kind: 'other',
    locations: [
      { id: 'route-17-alola-usum', name: 'Route 17', order: 32 },
      { id: 'route-10-alola-usum', name: 'Route 10', order: 33 },
      { id: 'mount-hokulani-usum', name: 'Mount Hokulani', order: 34 },
      { id: 'mount-lanakila-usum', name: 'Mount Lanakila', order: 35 },
      { id: 'aether-paradise-usum', name: 'Aether Paradise', order: 36 },
      { id: 'poni-wilds-usum', name: 'Poni Wilds', order: 37 },
      { id: 'ancient-poni-path-usum', name: 'Ancient Poni Path', order: 38 },
      { id: 'poni-meadow-usum', name: 'Poni Meadow', order: 39 },
      { id: 'resolution-cave-usum', name: 'Resolution Cave', order: 40 },
      { id: 'poni-coast-usum', name: 'Poni Coast', order: 41 },
      { id: 'poni-gauntlet-usum', name: 'Poni Gauntlet', order: 42 },
    ],
  },
  {
    name: 'Mina', city: 'Seafolk Village', badge: 'Fairy Trial', levelCap: 51, types: ['fairy'], kind: 'other',
    locations: [],
  },
  {
    name: 'Hapu', city: 'Exeggutor Island', badge: 'Grand Trial', levelCap: 51, types: ['ground'], kind: 'other',
    locations: [],
  },
  {
    name: 'Molayne', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['steel'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Olivia', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['rock'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Acerola', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['ghost'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Kahili', city: 'Pokémon League', badge: 'Elite Four', levelCap: 55, types: ['flying'], kind: 'elite4',
    locations: [],
  },
  {
    name: 'Hau', city: 'Pokémon League', badge: 'Champion', levelCap: 60, types: [], kind: 'champion',
    locations: [],
  },
]

const gen7USUMRoutes: RouteInfo[] = gen7USUMCheckpoints.flatMap((cp) => cp.locations ?? [])

// ── nuzlocke.data integration ─────────────────────────────────────────────────

const GAME_TO_LEAGUE_KEY: Record<string, string> = {
  red: 'rb', blue: 'rb', yellow: 'yel',
  firered: 'frlg', leafgreen: 'frlg',
  gold: 'gsc', silver: 'gsc', crystal: 'gsc',
  ruby: 'rs', sapphire: 'rs', emerald: 'em',
  diamond: 'dp', pearl: 'dp', platinum: 'plat',
  heartgold: 'hgss', soulsilver: 'hgss',
  black: 'bw', white: 'bw', black2: 'b2w2', white2: 'b2w2',
  x: 'xy', y: 'xy', 'omega-ruby': 'oras', 'alpha-sapphire': 'oras',
  sun: 'sm', moon: 'sm', 'ultra-sun': 'usum', 'ultra-moon': 'usum',
  sword: 'swsh', shield: 'swsh',
  'brilliant-diamond': 'bdsp', 'shining-pearl': 'bdsp',
  scarlet: 'sv', violet: 'sv',
}

function generateFromLeagueData(battles: LeagueBattle[], gameId: string, storyOrder: boolean): GymLeader[] {
  const leaders = battles
    .filter((b) => !b.versions || b.versions.includes(gameId))
    .map((b) => ({
      name: b.name,
      city: '',
      badge: '',
      levelCap: b.team.length > 0 ? Math.max(...b.team.map((p) => p.level)) : 0,
      types: b.specialty ? [b.specialty] : [],
      kind: b.kind,
      team: b.team,
      ...(b.imageUrl ? { imageUrl: b.imageUrl } : {}),
      ...(b.mode ? { mode: b.mode } : {}),
    }))
  if (storyOrder) return leaders
  return leaders
    .sort((a, b) => {
      // Battles with no team data go last
      if (a.levelCap === 0 && b.levelCap === 0) return 0
      if (a.levelCap === 0) return 1
      if (b.levelCap === 0) return -1
      return a.levelCap - b.levelCap
    })
}

export const GAMES: GameInfo[] = [
  // Gen 1
  { id: 'red', name: 'Pokémon Red', generation: 1, region: 'Kanto', routes: gen1Routes, gymLeaders: gen1RBGyms },
  { id: 'blue', name: 'Pokémon Blue', generation: 1, region: 'Kanto', routes: gen1Routes, gymLeaders: gen1RBGyms },
  { id: 'yellow', name: 'Pokémon Yellow', generation: 1, region: 'Kanto', routes: gen1Routes, gymLeaders: gen1YellowGyms },
  // Gen 2
  { id: 'gold', name: 'Pokémon Gold', generation: 2, region: 'Johto', routes: gen2Routes, gymLeaders: gen2GSGyms },
  { id: 'silver', name: 'Pokémon Silver', generation: 2, region: 'Johto', routes: gen2Routes, gymLeaders: gen2GSGyms },
  { id: 'crystal', name: 'Pokémon Crystal', generation: 2, region: 'Johto', routes: gen2Routes, gymLeaders: gen2CrystalGyms },
  // Gen 3 RSE
  { id: 'ruby', name: 'Pokémon Ruby', generation: 3, region: 'Hoenn', routes: gen3RSERoutes, gymLeaders: gen3RSGyms },
  { id: 'sapphire', name: 'Pokémon Sapphire', generation: 3, region: 'Hoenn', routes: gen3RSERoutes, gymLeaders: gen3RSGyms },
  { id: 'emerald', name: 'Pokémon Emerald', generation: 3, region: 'Hoenn', routes: gen3EmeraldRoutes, gymLeaders: gen3EmeraldGyms },
  // Gen 3 FRLG
  { id: 'firered', name: 'Pokémon FireRed', generation: 3, region: 'Kanto', routes: gen1FRLGRoutes, gymLeaders: gen3FRLGGyms },
  { id: 'leafgreen', name: 'Pokémon LeafGreen', generation: 3, region: 'Kanto', routes: gen1FRLGRoutes, gymLeaders: gen3FRLGGyms },
  // Gen 4 DPPt
  { id: 'diamond', name: 'Pokémon Diamond', generation: 4, region: 'Sinnoh', routes: gen4DPRoutes, gymLeaders: gen4DPGyms },
  { id: 'pearl', name: 'Pokémon Pearl', generation: 4, region: 'Sinnoh', routes: gen4DPRoutes, gymLeaders: gen4DPGyms },
  { id: 'platinum', name: 'Pokémon Platinum', generation: 4, region: 'Sinnoh', routes: gen4PlatinumRoutes, gymLeaders: gen4PlatinumCheckpoints, gating: 'before' },
  // Gen 4 HGSS
  { id: 'heartgold', name: 'Pokémon HeartGold', generation: 4, region: 'Johto', routes: gen4HGSSRoutes, gymLeaders: gen4HGSSGyms },
  { id: 'soulsilver', name: 'Pokémon SoulSilver', generation: 4, region: 'Johto', routes: gen4HGSSRoutes, gymLeaders: gen4HGSSGyms },
  // Gen 5 BW
  { id: 'black', name: 'Pokémon Black', generation: 5, region: 'Unova', routes: gen5BWRoutes, gymLeaders: gen5BWCheckpoints, storyOrder: true },
  { id: 'white', name: 'Pokémon White', generation: 5, region: 'Unova', routes: gen5BWRoutes, gymLeaders: gen5BWCheckpoints, storyOrder: true },
  // Gen 5 B2W2
  { id: 'black2', name: 'Pokémon Black 2', generation: 5, region: 'Unova', routes: gen5B2W2Routes(0), gymLeaders: gen5B2W2Checkpoints, storyOrder: true, hasDifficulty: true },
  { id: 'white2', name: 'Pokémon White 2', generation: 5, region: 'Unova', routes: gen5B2W2Routes(1), gymLeaders: gen5B2W2Checkpoints, storyOrder: true, hasDifficulty: true },
  // Gen 6 XY
  { id: 'x', name: 'Pokémon X', generation: 6, region: 'Kalos', routes: gen6XYRoutes, gymLeaders: gen6XYCheckpoints },
  { id: 'y', name: 'Pokémon Y', generation: 6, region: 'Kalos', routes: gen6XYRoutes, gymLeaders: gen6XYCheckpoints },
  // Gen 6 ORAS
  { id: 'omega-ruby', name: 'Pokémon Omega Ruby', generation: 6, region: 'Hoenn', routes: gen6OrasRoutes, gymLeaders: gen6OrasCheckpoints },
  { id: 'alpha-sapphire', name: 'Pokémon Alpha Sapphire', generation: 6, region: 'Hoenn', routes: gen6OrasRoutes, gymLeaders: gen6OrasCheckpoints },
  // Gen 7 SM
  { id: 'sun', name: 'Pokémon Sun', generation: 7, region: 'Alola', routes: gen7SMRoutes, gymLeaders: gen7SMCheckpoints },
  { id: 'moon', name: 'Pokémon Moon', generation: 7, region: 'Alola', routes: gen7SMRoutes, gymLeaders: gen7SMCheckpoints },
  // Gen 7 USUM
  { id: 'ultra-sun', name: 'Pokémon Ultra Sun', generation: 7, region: 'Alola', routes: gen7USUMRoutes, gymLeaders: gen7USUMCheckpoints },
  { id: 'ultra-moon', name: 'Pokémon Ultra Moon', generation: 7, region: 'Alola', routes: gen7USUMRoutes, gymLeaders: gen7USUMCheckpoints },
  // Gen 8 SwSh
  { id: 'sword', name: 'Pokémon Sword', generation: 8, region: 'Galar', routes: [], gymLeaders: [] },
  { id: 'shield', name: 'Pokémon Shield', generation: 8, region: 'Galar', routes: [], gymLeaders: [] },
  // Gen 8 BDSP
  { id: 'brilliant-diamond', name: 'Pokémon Brilliant Diamond', generation: 8, region: 'Sinnoh', routes: [], gymLeaders: [] },
  { id: 'shining-pearl', name: 'Pokémon Shining Pearl', generation: 8, region: 'Sinnoh', routes: [], gymLeaders: [] },
  // Gen 9 SV
  { id: 'scarlet', name: 'Pokémon Scarlet', generation: 9, region: 'Paldea', routes: [], gymLeaders: [] },
  { id: 'violet', name: 'Pokémon Violet', generation: 9, region: 'Paldea', routes: [], gymLeaders: [] },
]

// Build all gym leader / battle lists from nuzlocke.data at import time.
// The hand-written checkpoints stay on `checkpoints` for route gating (see routeUnlocks).
const MERGED_GAMES: GameInfo[] = GAMES.map((game) => {
  const key = GAME_TO_LEAGUE_KEY[game.id]
  if (!key) return game
  const battles = ((leagueData as Record<string, LeagueBattle[]>)[key] ?? []) as LeagueBattle[]
  return { ...game, checkpoints: game.gymLeaders, gymLeaders: generateFromLeagueData(battles, game.id, !!game.storyOrder) }
})

/**
 * The run's battles in the order they're fought: the difficulty's teams only,
 * by level cap unless the game's list is already in story order.
 */
const NAME_STOP = new Set(['or', 'and', 'the', 'team', 'grunt', 'grunts', 'with', 's', 'trial', 'optional'])
const nameTokens = (n: string) => new Set(n.toLowerCase().split(/[^a-z]+/).filter((t) => t && !NAME_STOP.has(t)))

/** Gyms, Elite Four and Champion: what's left when the run hides non-important battles */
export const isImportantBattle = (b: { kind?: string }) => !b.kind || ['gym', 'elite4', 'champion'].includes(b.kind)

/**
 * How far a run has got through `battles` (in order), from which battles it
 * logged as won, not how many: each win counts for the first battle of that
 * name not yet counted (several share a name, like "Rival"). `next` is the
 * first battle not won after the last one won, so a fight that was never
 * logged doesn't hold the run back; null once none is left. `passed` is how
 * many battles come before it (all of them once none is left).
 */
export function battleProgress(
  battles: GymLeader[],
  records: { gym_leader_name: string; outcome: string }[],
): { won: Set<number>; next: number | null; passed: number } {
  const won = new Set<number>()
  for (const r of records) {
    if (r.outcome !== 'victory') continue
    const i = battles.findIndex((b, k) => b.name === r.gym_leader_name && !won.has(k))
    if (i >= 0) won.add(i)
  }
  const last = won.size ? Math.max(...won) : -1
  let next: number | null = null
  for (let i = last + 1; i < battles.length; i++) if (!won.has(i)) { next = i; break }
  return { won, next, passed: next ?? battles.length }
}

/**
 * Which fight opens each route: route id → index in `battles` (the run's list from battlesForRun) of the
 * fight that must be won first, or -1 when the route is open from the start. Empty when the game has no
 * route gating. Checkpoints are matched to battles by name, then the nearest level cap. With
 * `importantOnly` (the run hides other battles, so they can't be logged), a route opened by a hidden
 * fight opens with the important one before it.
 */
export function routeUnlocks(game: GameInfo | undefined, battles: GymLeader[], importantOnly = false): Map<string, number> {
  const unlocks = new Map<string, number>()
  const cps = game?.checkpoints ?? game?.gymLeaders ?? []
  if (!cps.some((c) => c.locations?.length)) return unlocks
  const used = new Set<number>()
  const matched = cps.map((c) => {
    const ct = nameTokens(c.name)
    let best = -1
    let bestScore = Infinity
    battles.forEach((b, i) => {
      const named = [...nameTokens(b.name)].some((t) => ct.has(t)) || (c.kind === 'rival' && b.kind === 'rival')
      const score = Math.abs(b.levelCap - c.levelCap) + (named ? 0 : 100) + (used.has(i) ? 50 : 0)
      if (score < bestScore) { bestScore = score; best = i }
    })
    if (best >= 0) used.add(best)
    return best
  })
  cps.forEach((c, k) => {
    let unlock = k === 0 ? -1 : game?.gating === 'before' ? matched[k - 1] : matched[k]
    while (importantOnly && unlock >= 0 && !isImportantBattle(battles[unlock])) unlock--
    for (const l of c.locations ?? []) if (!unlocks.has(l.id)) unlocks.set(l.id, unlock)
  })
  return unlocks
}

/** A fight's name for "After …": with where it is when the run has several of that name (Hugh, Zinzolin) */
export function battleLabel(game: GameInfo | undefined, battles: GymLeader[], index: number): string {
  const b = battles[index]
  if (!b) return ''
  const [first] = nameTokens(b.name)
  if (battles.filter((o) => nameTokens(o.name).has(first)).length < 2) return b.name
  const gap = (c: GymLeader) => Math.abs(c.levelCap - b.levelCap)
  const at = (game?.checkpoints ?? []).filter((c) => c.city && nameTokens(c.name).has(first)).sort((x, y) => gap(x) - gap(y))[0]
  return at ? `${b.name} (${at.city})` : b.name
}

export function battlesForRun(game: GameInfo | undefined, difficulty?: Difficulty | null): GymLeader[] {
  if (!game) return []
  const mode = difficulty ?? 'normal'
  const leaders = game.gymLeaders.filter((g) => !g.mode || !game.hasDifficulty || g.mode === mode)
  return game.storyOrder ? leaders : [...leaders].sort((a, b) => a.levelCap - b.levelCap)
}

export const GAMES_BY_GEN: Record<number, GameInfo[]> = {
  1: MERGED_GAMES.filter((g) => g.generation === 1),
  2: MERGED_GAMES.filter((g) => g.generation === 2),
  3: MERGED_GAMES.filter((g) => g.generation === 3),
  4: MERGED_GAMES.filter((g) => g.generation === 4),
  5: MERGED_GAMES.filter((g) => g.generation === 5),
  6: MERGED_GAMES.filter((g) => g.generation === 6),
  7: MERGED_GAMES.filter((g) => g.generation === 7),
  8: MERGED_GAMES.filter((g) => g.generation === 8),
  9: MERGED_GAMES.filter((g) => g.generation === 9),
}

/** Whether Live Game can read a run's game: the DS games, and X/Y to Alpha Sapphire on 3DS */
export function liveSupported(run: { generation: number } | null | undefined): boolean {
  return !!run && run.generation >= 4 && run.generation <= 6
}

export function getGameById(id: string): GameInfo | undefined {
  return MERGED_GAMES.find((g) => g.id === id)
}
