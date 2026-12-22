// Mirrors src/main/live (main-process types aren't shared across the TS projects)

export interface LiveMon {
  pid: number
  species: number
  heldItem: number
  otId: number
  otSecretId: number
  exp: number
  friendship: number
  ability: number
  moves: number[]
  pp: number[]
  isEgg: boolean
  isNicknamed: boolean
  nickname: string
  gender: 'male' | 'female' | 'genderless'
  form: number
  metLocation: number
  metLevel: number
  ball: number
  ivs: LiveStatSpread
  evs: LiveStatSpread
  /** 0–24, Hardy … Quirky */
  nature: number
  /** Gen 5 and 6: has its hidden ability */
  hiddenAbility?: boolean
  /** Gen 6: shiny, as the reader worked it out */
  shiny?: boolean
  /** Gen 6: the game it was caught in (24 X, 25 Y, 26 Alpha Sapphire, 27 Omega Ruby) */
  version?: number
  level?: number
  hp?: number
  maxHp?: number
  status?: number
  /** Party only */
  stats?: Omit<LiveStatSpread, 'hp'>
}

export interface LiveStatSpread {
  hp: number
  attack: number
  defense: number
  speed: number
  spAttack: number
  spDefense: number
}

export interface LivePartyCandidate {
  address: number
  count: number
  species: number[]
  pids: number[]
}

export type LiveStatus = 'off' | 'connecting' | 'scanning' | 'choose' | 'tracking'

export interface LiveState {
  status: LiveStatus
  message: string | null
  host: string
  port: number
  version: string | null
  partyAddress: number | null
  candidates: LivePartyCandidate[]
  party: LiveMon[]
  updatedAt: number | null
  battle: LiveBattle | null
  faints: LiveFaint[]
  wildEnds: LiveWildEnd[]
  locationLearning: { catches: number; fields: number; mapTable: boolean | null }
  /** The game running, from its cartridge header (null if not recognised; absent from older main processes) */
  game?: LiveGameInfo | null
}

export interface LiveGameInfo {
  code: string
  /** The tracker's game id, e.g. black2 */
  id: string
  name: string
  generation: 4 | 5 | 6
}

export interface LiveFaint {
  pid: number
  species: number
  at: number
  opponentSpecies: number | null
}

export interface LiveBattleMon {
  battler: number
  side: 'player' | 'opponent'
  pid: number
  species: number
  level: number
  hp: number
  maxHp: number
  status: number
  heldItem: number
  moves: number[]
  pp: number[]
  /** Atk, Def, Spe, SpA, SpD, Acc, Eva stage changes (−6…+6) */
  statStages: number[] | null
}

export interface LiveBattle {
  arrayAddress: number
  battlers: LiveBattleMon[]
  opponentParty: LiveMon[] | null
  kind: 'wild' | 'trainer' | null
  /** Gen 4 location ID of the battle, once the reader has learned where the game keeps it */
  location: number | null
}

export interface LiveWildEnd {
  key: string
  at: number
  species: number
  level: number
  location: number | null
  /** 'pending': it ended, and its Pokémon could still turn up (the player may be on the nickname screen) */
  outcome: 'caught' | 'caught-pc' | 'not-caught' | 'pending'
  /** The Pokémon as stored in the PC (no level or HP), for 'caught-pc' */
  mon: LiveMon | null
}
