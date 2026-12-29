import { useMemo } from 'react'
import { useQuery, useQueries, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import { getTypeMatchups } from '../data/typeColors'
import { resolveCatchEvolution, evolutionHeldBack } from '../utils/evolutionUtils'
import { useMoveGeneration, useUpdatedTypeChart, LATEST_MOVE_GENERATION } from '../hooks/useMoveGeneration'

const BASE_URL = 'https://pokeapi.co/api/v2'

export function getSpriteUrl(pokemonId: number): string {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokemonId}.png`
}

export function getShinyUrl(pokemonId: number): string {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/shiny/${pokemonId}.png`
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`PokéAPI error: ${res.status} ${url}`)
  return res.json()
}

// ── Payload slimming ──────────────────────────────────────────────────────────
// PokéAPI responses are large (every sprite variant, every language, every game
// up to Gen 9, and for moves the full learned_by_pokemon list). They are kept in
// memory and persisted to localStorage, so storing them whole fills the storage
// quota after a few dozen entries and makes startup parse megabytes of JSON.
// These functions keep only the fields this app reads.

// Version groups the app can ever look at (Gen 1–7)
const SUPPORTED_VERSION_GROUPS = new Set([
  'red-blue', 'yellow', 'gold-silver', 'crystal', 'ruby-sapphire', 'emerald', 'firered-leafgreen',
  'diamond-pearl', 'platinum', 'heartgold-soulsilver', 'black-white', 'black-2-white-2',
  'x-y', 'omega-ruby-alpha-sapphire', 'sun-moon', 'ultra-sun-ultra-moon',
])

const isEn = (e: { language: { name: string } }) => e.language.name === 'en'
// Keep English entries; if a resource has none, keep everything so fallbacks still work
function enOnly<T extends { language: { name: string } }>(entries: T[] | undefined): T[] {
  if (!entries) return []
  const en = entries.filter(isEn)
  return en.length > 0 ? en : entries
}

export function slimPokemon(raw: any): PokemonData {
  if (!raw || raw.__slim) return raw
  return {
    __slim: true,
    id: raw.id,
    name: raw.name,
    types: raw.types,
    past_types: raw.past_types ?? [],
    sprites: { front_default: raw.sprites?.front_default ?? null, front_shiny: raw.sprites?.front_shiny ?? null },
    stats: (raw.stats ?? []).map((s: any) => ({ base_stat: s.base_stat, stat: { name: s.stat.name } })),
    moves: (raw.moves ?? [])
      .map((m: any) => ({
        move: { name: m.move.name, url: m.move.url },
        version_group_details: m.version_group_details
          .filter((d: any) => SUPPORTED_VERSION_GROUPS.has(d.version_group.name))
          .map((d: any) => ({
            level_learned_at: d.level_learned_at,
            move_learn_method: { name: d.move_learn_method.name },
            version_group: { name: d.version_group.name },
          })),
      }))
      .filter((m: any) => m.version_group_details.length > 0),
    height: raw.height,
    weight: raw.weight,
    base_experience: raw.base_experience,
    species: raw.species,
    abilities: raw.abilities,
    past_abilities: raw.past_abilities ?? [],
  } as PokemonData
}

function slimSpecies(raw: any): PokemonSpeciesData {
  if (!raw || raw.__slim) return raw
  return {
    __slim: true,
    id: raw.id,
    name: raw.name,
    capture_rate: raw.capture_rate,
    base_happiness: raw.base_happiness,
    is_legendary: raw.is_legendary,
    is_mythical: raw.is_mythical,
    generation: raw.generation,
    flavor_text_entries: enOnly(raw.flavor_text_entries),
    genera: enOnly(raw.genera),
    evolution_chain: raw.evolution_chain,
  } as PokemonSpeciesData
}

function slimMove(raw: any): MoveData {
  if (!raw || raw.__slim) return raw
  return {
    __slim: true,
    id: raw.id,
    name: raw.name,
    type: raw.type,
    damage_class: raw.damage_class,
    power: raw.power,
    accuracy: raw.accuracy,
    pp: raw.pp,
    effect_chance: raw.effect_chance,
    effect_entries: enOnly(raw.effect_entries),
    effect_changes: (raw.effect_changes ?? []).map((c: any) => ({ version_group: c.version_group, effect_entries: enOnly(c.effect_entries) })),
    past_values: (raw.past_values ?? []).map((p: any) => ({
      version_group: { name: p.version_group.name },
      type: p.type ? { name: p.type.name } : null,
      power: p.power, accuracy: p.accuracy, pp: p.pp, effect_chance: p.effect_chance,
    })),
    machines: (raw.machines ?? []).filter((m: any) => SUPPORTED_VERSION_GROUPS.has(m.version_group.name)),
  } as MoveData
}

function slimAbility(raw: any): AbilityData {
  if (!raw || raw.__slim) return raw
  return {
    __slim: true,
    id: raw.id,
    name: raw.name,
    effect_entries: enOnly(raw.effect_entries),
    effect_changes: (raw.effect_changes ?? []).map((c: any) => ({ version_group: c.version_group, effect_entries: enOnly(c.effect_entries) })),
    flavor_text_entries: enOnly(raw.flavor_text_entries),
  } as AbilityData
}

/** Slims a cached entry restored from localStorage that was saved before slimming existed. */
export function slimCachedQueryData(root: string, data: any): any {
  switch (root) {
    case 'pokemon': return slimPokemon(data)
    case 'pokemon-species':
    case 'pokemon-species-name': return slimSpecies(data)
    case 'move': return slimMove(data)
    case 'ability': return slimAbility(data)
    default: return data
  }
}

export const fetchPokemon = (idOrName: number | string) =>
  fetchJson<any>(`${BASE_URL}/pokemon/${String(idOrName).toLowerCase()}`).then(slimPokemon)
export const fetchSpecies = (idOrName: number | string) =>
  fetchJson<any>(`${BASE_URL}/pokemon-species/${idOrName}`).then(slimSpecies)
export const fetchMove = (name: string) => fetchJson<any>(`${BASE_URL}/move/${name}`).then(slimMove)
export const fetchAbility = (name: string) => fetchJson<any>(`${BASE_URL}/ability/${name}`).then(slimAbility)
export const fetchEvolutionChain = (url: string) => fetchJson<EvolutionChainData>(url)

// useQueries() returns a brand-new array on every render, so using it as a
// useMemo dependency recomputes on every render. This returns the data array
// with a stable identity that only changes when some query's data changes.
export function useStableQueryData<T>(results: UseQueryResult<T>[]): (T | undefined)[] {
  const signature = results.map((r) => `${r.dataUpdatedAt}`).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => results.map((r) => r.data), [signature])
}

export const GEN_NAME_TO_NUM: Record<string, number> = {
  'generation-i': 1, 'generation-ii': 2, 'generation-iii': 3,
  'generation-iv': 4, 'generation-v': 5, 'generation-vi': 6,
  'generation-vii': 7, 'generation-viii': 8, 'generation-ix': 9
}

export interface PokemonData {
  id: number
  name: string
  types: { slot: number; type: { name: string } }[]
  past_types: {
    generation: { name: string }
    types: { slot: number; type: { name: string } }[]
  }[]
  sprites: {
    front_default: string | null
    front_shiny: string | null
    other?: {
      'official-artwork'?: { front_default: string | null }
    }
  }
  stats: { base_stat: number; stat: { name: string } }[]
  moves: {
    move: { name: string; url: string }
    version_group_details: {
      level_learned_at: number
      move_learn_method: { name: string }
      version_group: { name: string }
    }[]
  }[]
  height: number
  weight: number
  base_experience: number
  species: { name: string; url: string }
  abilities: PokemonAbilityEntry[]
  /** Abilities a species had up to and including a generation, by slot (missing from data cached by older versions) */
  past_abilities?: { generation: { name: string }; abilities: { ability: { name: string; url: string } | null; is_hidden: boolean; slot: number }[] }[]
}

export interface PokemonAbilityEntry { ability: { name: string; url: string }; is_hidden: boolean; slot: number }

/**
 * The abilities a Pokémon could have in a generation: none before Gen 3, no
 * hidden abilities before Gen 5, and the old ability where one was changed later.
 */
export function getPokemonAbilities(data: PokemonData, generation: number): PokemonAbilityEntry[] {
  if (generation <= 2) return []
  const bySlot = new Map(data.abilities.map((a) => [a.slot, a]))
  // Each past entry gives the slots as they were up to its generation: apply
  // the ones at or after this generation, latest first, so the earliest wins
  const past = (data.past_abilities ?? [])
    .map((p) => ({ gen: GEN_NAME_TO_NUM[p.generation.name] ?? 99, abilities: p.abilities }))
    .filter((p) => p.gen >= generation)
    .sort((a, b) => b.gen - a.gen)
  for (const p of past) {
    for (const a of p.abilities) {
      if (a.ability) bySlot.set(a.slot, { ability: a.ability, is_hidden: a.is_hidden, slot: a.slot })
      else bySlot.delete(a.slot)
    }
  }
  const all = [...bySlot.values()].sort((a, b) => a.slot - b.slot)
  return generation <= 4 ? all.filter((a) => !a.is_hidden) : all
}

export interface AbilityData {
  id: number
  name: string
  effect_entries: { effect: string; short_effect: string; language: { name: string } }[]
  effect_changes: {
    version_group: { name: string }
    effect_entries: { effect: string; language: { name: string } }[]
  }[]
  flavor_text_entries: { flavor_text: string; language: { name: string }; version_group: { name: string } }[]
}

// Returns the types a Pokémon had in a given generation, using past_types when applicable.
export function getPokemonTypes(data: PokemonData, generation: number): string[] {
  if (data.past_types && data.past_types.length > 0) {
    const relevant = data.past_types
      .map((pt) => ({ genNum: GEN_NAME_TO_NUM[pt.generation.name] ?? 99, types: pt.types }))
      .filter((pt) => pt.genNum >= generation)
      .sort((a, b) => a.genNum - b.genNum)
    if (relevant.length > 0) return relevant[0].types.map((t) => t.type.name)
  }
  return data.types.map((t) => t.type.name)
}

export interface PokemonSpeciesData {
  id: number
  name: string
  capture_rate: number
  base_happiness: number
  is_legendary: boolean
  is_mythical: boolean
  generation: { name: string }
  flavor_text_entries: { flavor_text: string; language: { name: string } }[]
  genera: { genus: string; language: { name: string } }[]
  evolution_chain: { url: string }
}

export interface ChainLink {
  species: { name: string; url: string }
  evolves_to: ChainLink[]
  evolution_details: {
    trigger: { name: string }
    min_level: number | null
    item: { name: string } | null
  }[]
}

export interface EvolutionChainData {
  id: number
  chain: ChainLink
}

export interface PokemonListItem {
  name: string
  url: string
}

export interface PokemonListResponse {
  count: number
  results: PokemonListItem[]
}

export interface MoveData {
  id: number
  name: string
  type: { name: string }
  damage_class: { name: string }
  power: number | null
  accuracy: number | null
  pp: number | null
  effect_chance: number | null
  effect_entries: { effect: string; short_effect: string; language: { name: string } }[]
  effect_changes: {
    version_group: { name: string }
    effect_entries: { effect: string; language: { name: string } }[]
  }[]
  machines: { machine: { url: string }; version_group: { name: string } }[]
  /**
   * What the move was before each version group changed it (PokéAPI's
   * past_values: each entry holds the values in effect until that version
   * group, null where it didn't change). Missing on data cached before it was kept.
   */
  past_values?: {
    version_group: { name: string }
    type: { name: string } | null
    power: number | null
    accuracy: number | null
    pp: number | null
    effect_chance: number | null
  }[]
  /** Set by moveAsOf: the generation whose behaviour this data shows (for its effect text) */
  generation?: number
}

// Before Gen 4 a damaging move's category came from its type
const SPECIAL_TYPES_GEN3 = new Set(['fire', 'water', 'grass', 'electric', 'psychic', 'ice', 'dragon', 'dark'])

/**
 * A move as it behaved in generation `moveGen` (type, power, accuracy, PP,
 * effect chance), in a game of generation `gameGen`: the game decides what it
 * can do with it, so before Gen 4 the category comes from the type, and before
 * Gen 6 there is no Fairy type (randomizers that update moves make those
 * moves Normal).
 */
export function moveAsOf(move: MoveData, moveGen: number, gameGen: number): MoveData {
  const out: MoveData = { ...move, generation: moveGen }
  // Newest change first, so the oldest change after moveGen has the last word
  const changes = (move.past_values ?? [])
    // (a version group we don't know is taken to be from the newest generation)
    .map((p) => ({ gen: VERSION_GROUP_TO_GEN[p.version_group.name] ?? LATEST_MOVE_GENERATION, p }))
    .filter(({ gen }) => gen > moveGen)
    .sort((a, b) => b.gen - a.gen)
  for (const { p } of changes) {
    if (p.type) out.type = p.type
    if (p.power !== null) out.power = p.power
    if (p.accuracy !== null) out.accuracy = p.accuracy
    if (p.pp !== null) out.pp = p.pp
    if (p.effect_chance !== null) out.effect_chance = p.effect_chance
  }
  if (gameGen < 6 && out.type.name === 'fairy') out.type = { name: 'normal' }
  if (gameGen <= 3 && out.damage_class.name !== 'status') {
    out.damage_class = { name: SPECIAL_TYPES_GEN3.has(out.type.name) ? 'special' : 'physical' }
  }
  return out
}

// One converted copy per cached move and generation pair, so the objects stay
// the same from render to render
const asOfCache = new WeakMap<MoveData, Map<string, MoveData>>()
function moveAsOfCached(move: MoveData, moveGen: number, gameGen: number): MoveData {
  let byGen = asOfCache.get(move)
  if (!byGen) asOfCache.set(move, (byGen = new Map()))
  const key = `${moveGen}:${gameGen}`
  let out = byGen.get(key)
  if (!out) byGen.set(key, (out = moveAsOf(move, moveGen, gameGen)))
  return out
}

/** Converts moves to the active run's move generation (see useMoveGeneration) */
export function useMoveAsOf(): (move: MoveData) => MoveData {
  const { moveGen, gameGen } = useMoveGeneration()
  return useMemo(() => (move: MoveData) => moveAsOfCached(move, moveGen, gameGen), [moveGen, gameGen])
}

export interface MachineData {
  id: number
  item: { name: string }   // e.g. "tm01", "hm06"
  move: { name: string }
  version_group: { name: string }
}

// ── Hooks ─────────────────────────────────────────────────────────────────────

export function usePokemonByName(name: string) {
  return useQuery({
    queryKey: ['pokemon', name.toLowerCase()],
    queryFn: () => fetchPokemon(name),
    enabled: !!name && name.length > 0,
    staleTime: Infinity,
    retry: 1
  })
}

// Prefetch a pokemon by ID into an existing queryClient (for background preloading)
export function prefetchPokemonById(queryClient: QueryClient, id: number): Promise<void> {
  return queryClient.prefetchQuery({
    queryKey: ['pokemon', id],
    queryFn: () => fetchPokemon(id),
    staleTime: Infinity,
  })
}

export function usePokemonById(id: number) {
  return useQuery({
    queryKey: ['pokemon', id],
    queryFn: () => fetchPokemon(id),
    enabled: !!id && id > 0,
    staleTime: Infinity,
    retry: 1
  })
}

export function usePokemonList(limit = 151, offset = 0) {
  return useQuery({
    queryKey: ['pokemon-list', limit, offset],
    queryFn: () => fetchJson<PokemonListResponse>(`${BASE_URL}/pokemon?limit=${limit}&offset=${offset}`),
    staleTime: Infinity
  })
}

export function usePokemonSearch(query: string) {
  return useQuery({
    queryKey: ['pokemon-search-list'],
    queryFn: () => fetchJson<PokemonListResponse>(`${BASE_URL}/pokemon?limit=1010&offset=0`),
    staleTime: Infinity,
    select: (data) => ({
      ...data,
      results: query
        ? data.results.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 20)
        : data.results.slice(0, 20)
    })
  })
}

// Highest national move ID introduced in each generation (PokéAPI move IDs are in
// release order). Used to keep the move picker to moves that exist in the run's game.
const LAST_MOVE_ID_BY_GEN: Record<number, number> = { 1: 165, 2: 251, 3: 354, 4: 467, 5: 559, 6: 621, 7: 742, 8: 826, 9: 919 }

/** Moves matching `query` that exist in `generation` (top 20). Spaces match hyphens. */
export function useMoveSearch(query: string, generation: number) {
  const maxId = LAST_MOVE_ID_BY_GEN[generation] ?? 9999
  return useQuery({
    queryKey: ['move-search-list'],
    queryFn: () => fetchJson<PokemonListResponse>(`${BASE_URL}/move?limit=2000&offset=0`),
    staleTime: Infinity,
    select: (data) => {
      const q = query.trim().toLowerCase().replace(/\s+/g, '-')
      const results = data.results.filter((m) => {
        const id = parseInt(m.url.split('/').filter(Boolean).pop() ?? '0', 10)
        // '--' marks Z-move variants; IDs past the generation's range don't exist yet
        return id > 0 && id <= maxId && !m.name.includes('--') && (!q || m.name.includes(q))
      })
      // Prefix matches first, then alphabetical
      results.sort((a, b) => Number(b.name.startsWith(q)) - Number(a.name.startsWith(q)) || a.name.localeCompare(b.name))
      return results.slice(0, 20)
    },
  })
}

export function usePokemonSpecies(id: number) {
  return useQuery({
    queryKey: ['pokemon-species', id],
    queryFn: () => fetchSpecies(id),
    enabled: !!id && id > 0,
    staleTime: Infinity,
    retry: 1
  })
}

// Batch-fetch species by name (PokeAPI accepts name or id). Returns a map of name → data.
export function usePokemonSpeciesBatch(names: string[]): Map<string, PokemonSpeciesData> {
  const results = useQueries({
    queries: names.map((name) => ({
      queryKey: ['pokemon-species-name', name],
      queryFn: () => fetchSpecies(name),
      staleTime: Infinity,
      enabled: !!name,
    })),
  })
  const map = new Map<string, PokemonSpeciesData>()
  names.forEach((name, i) => {
    const data = results[i]?.data
    if (data) map.set(name, data)
  })
  return map
}

// Batch-fetch Pokémon by name. Uses the same ['pokemon', name] query key as usePokemonByName,
// so the cache is shared. Returns a map of name (lowercase) → PokemonData.
export function usePokemonByNameBatch(names: string[]): Map<string, PokemonData> {
  const results = useQueries({
    queries: names.map((name) => ({
      queryKey: ['pokemon', name.toLowerCase()],
      queryFn: () => fetchPokemon(name),
      staleTime: Infinity,
      enabled: !!name,
      retry: 1,
    })),
  })
  const map = new Map<string, PokemonData>()
  names.forEach((name, i) => {
    const data = results[i]?.data
    if (data) map.set(name.toLowerCase(), data)
  })
  return map
}

export interface LearnsetMove {
  name: string
  url: string
  learnMethod: string
  levelLearnedAt: number
  type?: string
  damageClass?: string
  power?: number | null
  accuracy?: number | null
  pp?: number | null
}

// Maps game IDs (as stored in Run.game) to their PokeAPI version group name(s).
// A game maps to exactly one version group; the array form is kept for filter consistency.
export const GAME_VERSION_GROUPS: Record<string, string[]> = {
  red:        ['red-blue'],
  blue:       ['red-blue'],
  yellow:     ['yellow'],
  gold:       ['gold-silver'],
  silver:     ['gold-silver'],
  crystal:    ['crystal'],
  ruby:       ['ruby-sapphire'],
  sapphire:   ['ruby-sapphire'],
  emerald:    ['emerald'],
  firered:    ['firered-leafgreen'],
  leafgreen:  ['firered-leafgreen'],
  diamond:    ['diamond-pearl'],
  pearl:      ['diamond-pearl'],
  platinum:   ['platinum'],
  heartgold:  ['heartgold-soulsilver'],
  soulsilver: ['heartgold-soulsilver'],
  black:           ['black-white'],
  white:           ['black-white'],
  black2:          ['black-2-white-2'],
  white2:          ['black-2-white-2'],
  x:               ['x-y'],
  y:               ['x-y'],
  'omega-ruby':    ['omega-ruby-alpha-sapphire'],
  'alpha-sapphire':['omega-ruby-alpha-sapphire'],
  sun:             ['sun-moon'],
  moon:            ['sun-moon'],
  'ultra-sun':     ['ultra-sun-ultra-moon'],
  'ultra-moon':    ['ultra-sun-ultra-moon'],
}

// Fallback: all version groups for a generation (used when game ID is unknown).
const GEN_VERSION_GROUPS: Record<number, string[]> = {
  1: ['red-blue', 'yellow'],
  2: ['gold-silver', 'crystal'],
  3: ['ruby-sapphire', 'emerald', 'firered-leafgreen'],
  4: ['diamond-pearl', 'platinum', 'heartgold-soulsilver'],
  5: ['black-white', 'black-2-white-2'],
  6: ['x-y', 'omega-ruby-alpha-sapphire'],
  7: ['sun-moon', 'ultra-sun-ultra-moon'],
}

// Inverted map: version group name → generation number.
// Covers gen 6–9 too so effect_changes entries from later gens can be correctly ordered.
export const VERSION_GROUP_TO_GEN: Record<string, number> = (() => {
  const map: Record<string, number> = {}
  const all: Record<number, string[]> = {
    ...GEN_VERSION_GROUPS,
    6: ['x-y', 'omega-ruby-alpha-sapphire'],
    7: ['sun-moon', 'ultra-sun-ultra-moon', 'lets-go-pikachu-lets-go-eevee'],
    8: ['sword-shield', 'brilliant-diamond-and-shining-pearl', 'legends-arceus'],
    9: ['scarlet-violet', 'the-teal-mask', 'the-indigo-disk'],
  }
  for (const [gen, groups] of Object.entries(all)) {
    for (const vg of groups) map[vg] = Number(gen)
  }
  map.colosseum = 3
  map.xd = 3
  return map
})()

export function getVersionGroups(gameId: string, generation: number): string[] {
  return GAME_VERSION_GROUPS[gameId] ?? GEN_VERSION_GROUPS[generation] ?? []
}

// Pure extraction — works on already-fetched PokemonData, no extra request needed.
export function extractMovesForGeneration(data: PokemonData, gameId: string, generation: number): LearnsetMove[] {
  const exactGroups = getVersionGroups(gameId, generation)
  const moves: LearnsetMove[] = []
  for (const moveEntry of data.moves) {
    const relevantDetails = moveEntry.version_group_details.filter((d) =>
      exactGroups.includes(d.version_group.name)
    )
    if (relevantDetails.length === 0) continue
    const seen = new Set<string>()
    for (const detail of relevantDetails) {
      const method = detail.move_learn_method.name
      if (!seen.has(method)) {
        seen.add(method)
        moves.push({
          name: moveEntry.move.name,
          url: moveEntry.move.url,
          learnMethod: method,
          levelLearnedAt: detail.level_learned_at
        })
      }
    }
  }
  return moves
}

export function useMoveDetails(moveName: string) {
  const asOf = useMoveAsOf()
  return useQuery({
    queryKey: ['move', moveName],
    queryFn: () => fetchMove(moveName),
    enabled: !!moveName,
    staleTime: Infinity,
    select: asOf,
  })
}

// Fetches machine data for a list of machine URLs in parallel.
// Returns a map of machine URL → MachineData.
export function useMachineBatch(machineUrls: string[]): Map<string, MachineData> {
  const results = useQueries({
    queries: machineUrls.map((url) => ({
      queryKey: ['machine', url],
      queryFn: () => fetchJson<MachineData>(url),
      staleTime: Infinity,
      enabled: !!url,
    })),
  })
  const map = new Map<string, MachineData>()
  machineUrls.forEach((url, i) => {
    const data = results[i]?.data
    if (data) map.set(url, data)
  })
  return map
}

// Fetches details for a list of moves in parallel. Returns a map of name → MoveData.
export function useMoveDetailsBatch(moveNames: string[]): Map<string, MoveData> {
  const asOf = useMoveAsOf()
  const results = useQueries({
    queries: moveNames.map((name) => ({
      queryKey: ['move', name],
      queryFn: () => fetchMove(name),
      staleTime: Infinity,
      enabled: !!name,
    })),
  })
  const map = new Map<string, MoveData>()
  moveNames.forEach((name, i) => {
    const data = results[i]?.data
    if (data) map.set(name, asOf(data))
  })
  return map
}

export function useAbilityBatch(abilityNames: string[]): Map<string, AbilityData> {
  const results = useQueries({
    queries: abilityNames.map((name) => ({
      queryKey: ['ability', name],
      queryFn: () => fetchAbility(name),
      staleTime: Infinity,
      enabled: !!name,
    })),
  })
  const map = new Map<string, AbilityData>()
  abilityNames.forEach((name, i) => {
    const data = results[i]?.data
    if (data) map.set(name, data)
  })
  return map
}

export function useTypeMatchup(types: string[], generation = 6) {
  const updatedChart = useUpdatedTypeChart()
  return useQuery({
    queryKey: ['type-matchup', [...types].sort().join(','), generation, updatedChart],
    queryFn: () => Promise.resolve(getTypeMatchups(types, generation, updatedChart)),
    enabled: types.length > 0,
    staleTime: Infinity
  })
}

export function useEvolutionChain(url: string) {
  return useQuery({
    queryKey: ['evolution-chain', url],
    queryFn: () => fetchEvolutionChain(url),
    enabled: !!url,
    staleTime: Infinity,
    retry: 1,
  })
}

// ── Resolved (evolution-aware) Pokémon data for a list of catches ─────────────

export interface ResolvedPokemon {
  /** Data for the species as caught */
  base: PokemonData
  /** Form the Pokémon will be at the current level cap (or `base` if none / still loading) */
  display: PokemonData
  /** Base stat total of `display` */
  bst: number
  /** Generation-correct types of `display` */
  displayTypes: string[]
  /** Generation-correct types of `base` */
  baseTypes: string[]
}

const bstOf = (d: PokemonData) => d.stats.reduce((sum, s) => sum + s.base_stat, 0)

/**
 * Fetches and resolves every Pokémon in `entries` in one place: base data,
 * species → evolution chain → evolved form at the level cap (never past an
 * entry's `evoStop`). Replaces a set of per-card hooks (3–4 queries per card)
 * with a single batched pipeline whose output has a stable identity between
 * renders. Network requests are shared per species; the result is keyed by
 * each entry's `key` (normally the catch ID), since two catches of the same
 * species can be shown at different stages.
 *
 * `allLoaded` is true once every entry's base data and evolution (if any) has
 * settled — use it to avoid running expensive calculations twice.
 */
export function useResolvedPokemon(
  entries: {
    key: string
    id: number | null | undefined
    name: string | null | undefined
    evoStop?: string | null
    /** The species it is in the game, when read from it: shown as that instead of evolving it to the level cap */
    gameSpecies?: number | null
    /** Its level in the game (with `gameSpecies`), for `projectGame` */
    gameLevel?: number | null
  }[],
  opts: {
    levelCap: number | null; guaranteedLevel: number | null; generation: number; enabled?: boolean
    /**
     * Evolve Pokémon read from the game to the level cap too, from the species
     * they are there, unless the game shows one held back from evolving (at or
     * past its evolution level and still unevolved). For planning a party.
     */
    projectGame?: boolean
  },
): { map: Map<string, ResolvedPokemon>; allLoaded: boolean } {
  const { levelCap, guaranteedLevel, generation, enabled = true, projectGame = false } = opts
  const evolveEnabled = levelCap !== null || guaranteedLevel !== null

  const entryKey = entries.map((e) => `${e.key}:${e.id ?? 0}:${e.name ?? ''}:${e.evoStop ?? ''}:${e.gameSpecies ?? ''}:${e.gameLevel ?? ''}`).join(',')
  const { ids, nameById, valid, gameIds } = useMemo(() => {
    // id → caught species name (first one wins; same id ⇒ same species)
    const nameById = new Map<number, string>()
    const valid = entries.filter((e) => !!e.id && e.id > 0)
    for (const e of valid) if (!nameById.has(e.id!)) nameById.set(e.id!, e.name ?? '')
    const gameIds = [...new Set(valid.map((e) => e.gameSpecies).filter((g): g is number => !!g && g > 0))]
    return { ids: [...nameById.keys()], nameById, valid, gameIds }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey])
  const gameResults = useQueries({
    queries: gameIds.map((id) => ({ queryKey: ['pokemon', id], queryFn: () => fetchPokemon(id), staleTime: Infinity, enabled })),
  })
  const gameData = useStableQueryData(gameResults)

  const baseResults = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['pokemon', id],
      queryFn: () => fetchPokemon(id),
      staleTime: Infinity,
      enabled,
    })),
  })
  const speciesResults = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['pokemon-species', id],
      queryFn: () => fetchSpecies(id),
      staleTime: Infinity,
      enabled: enabled && evolveEnabled,
    })),
  })
  const baseData = useStableQueryData(baseResults)
  const speciesData = useStableQueryData(speciesResults)

  const chainUrls = useMemo(
    () => [...new Set(speciesData.map((d) => d?.evolution_chain?.url).filter((u): u is string => !!u))],
    [speciesData],
  )
  const chainResults = useQueries({
    queries: chainUrls.map((url) => ({
      queryKey: ['evolution-chain', url],
      queryFn: () => fetchEvolutionChain(url),
      staleTime: Infinity,
      enabled,
    })),
  })
  const chainData = useStableQueryData(chainResults)

  // entry key → evolved species name (absent when no evolution applies)
  const evolvedNameByKey = useMemo(() => {
    const map = new Map<string, string>()
    if (!evolveEnabled) return map
    const chainByUrl = new Map<string, ChainLink>()
    chainUrls.forEach((url, i) => { const d = chainData[i]; if (d) chainByUrl.set(url, d.chain) })
    const gameName = new Map<number, string>()
    gameIds.forEach((id, i) => { const d = gameData[i]; if (d) gameName.set(id, d.name) })
    for (const e of valid) {
      const chain = chainByUrl.get(speciesData[ids.indexOf(e.id!)]?.evolution_chain?.url ?? '')
      if (e.gameSpecies) {
        // Shown as its species in the game, or when planning, evolved on from there
        const name = gameName.get(e.gameSpecies)
        if (!projectGame || !name || !chain) continue
        const heldBack = e.gameLevel != null && evolutionHeldBack(chain, name, e.gameLevel)
        const evolved = resolveCatchEvolution(chain, name, { levelCap, guaranteedLevel, evoStop: heldBack ? name : e.evoStop })
        if (evolved !== name) map.set(e.key, evolved)
        continue
      }
      const name = nameById.get(e.id!)
      if (!name || !chain) continue
      const evolved = resolveCatchEvolution(chain, name, { levelCap, guaranteedLevel, evoStop: e.evoStop })
      if (evolved !== name) map.set(e.key, evolved)
    }
    return map
  }, [valid, ids, nameById, speciesData, chainUrls, chainData, levelCap, guaranteedLevel, evolveEnabled, gameIds, gameData, projectGame])

  const evolvedNames = useMemo(() => [...new Set(evolvedNameByKey.values())], [evolvedNameByKey])
  const evolvedResults = useQueries({
    queries: evolvedNames.map((name) => ({
      queryKey: ['pokemon', name.toLowerCase()],
      queryFn: () => fetchPokemon(name),
      staleTime: Infinity,
      enabled,
    })),
  })
  const evolvedData = useStableQueryData(evolvedResults)

  const settled = (r: UseQueryResult<unknown>) => r.data !== undefined || r.isError
  const allLoaded =
    enabled &&
    baseResults.every(settled) && gameResults.every(settled) &&
    (!evolveEnabled || (speciesResults.every(settled) && chainResults.every(settled) && evolvedResults.every(settled)))

  const map = useMemo(() => {
    const evolvedByName = new Map<string, PokemonData>()
    evolvedNames.forEach((n, i) => { const d = evolvedData[i]; if (d) evolvedByName.set(n.toLowerCase(), d) })
    const baseById = new Map<number, PokemonData>()
    ids.forEach((id, i) => { const d = baseData[i]; if (d) baseById.set(id, d) })
    const gameById = new Map<number, PokemonData>()
    gameIds.forEach((id, i) => { const d = gameData[i]; if (d) gameById.set(id, d) })
    const out = new Map<string, ResolvedPokemon>()
    for (const e of valid) {
      const base = baseById.get(e.id!)
      if (!base) continue
      const evolvedName = evolvedNameByKey.get(e.key)
      const display = (evolvedName && evolvedByName.get(evolvedName.toLowerCase())) || (e.gameSpecies && gameById.get(e.gameSpecies)) || base
      out.set(e.key, {
        base,
        display,
        bst: bstOf(display),
        displayTypes: getPokemonTypes(display, generation),
        baseTypes: getPokemonTypes(base, generation),
      })
    }
    return out
  }, [valid, ids, baseData, evolvedNameByKey, evolvedNames, evolvedData, generation, gameIds, gameData])

  return { map, allLoaded }
}
