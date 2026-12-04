import { useMemo } from 'react'
import { useQuery, useQueries, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import { getTypeMatchups } from '../data/typeColors'
import { resolveEvolutionAtLevel, resolveFullEvolution } from '../utils/evolutionUtils'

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
const fetchMove = (name: string) => fetchJson<any>(`${BASE_URL}/move/${name}`).then(slimMove)
const fetchAbility = (name: string) => fetchJson<any>(`${BASE_URL}/ability/${name}`).then(slimAbility)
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
  abilities: { ability: { name: string; url: string }; is_hidden: boolean; slot: number }[]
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
    9: ['scarlet-violet'],
  }
  for (const [gen, groups] of Object.entries(all)) {
    for (const vg of groups) map[vg] = Number(gen)
  }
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
  return useQuery({
    queryKey: ['move', moveName],
    queryFn: () => fetchMove(moveName),
    enabled: !!moveName,
    staleTime: Infinity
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
    if (data) map.set(name, data)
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
  return useQuery({
    queryKey: ['type-matchup', [...types].sort().join(','), generation],
    queryFn: () => Promise.resolve(getTypeMatchups(types, generation)),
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
 * species → evolution chain → evolved form at the level cap. Replaces a set of
 * per-card hooks (3–4 queries per card) with a single batched pipeline whose
 * output has a stable identity between renders.
 *
 * `allLoaded` is true once every entry's base data and evolution (if any) has
 * settled — use it to avoid running expensive calculations twice.
 */
export function useResolvedPokemon(
  entries: { id: number | null | undefined; name: string | null | undefined }[],
  opts: { levelCap: number | null; guaranteedLevel: number | null; generation: number; enabled?: boolean },
): { map: Map<number, ResolvedPokemon>; allLoaded: boolean } {
  const { levelCap, guaranteedLevel, generation, enabled = true } = opts
  const evolveEnabled = levelCap !== null || guaranteedLevel !== null

  // id → caught species name (first one wins; same id ⇒ same species)
  const entryKey = entries.map((e) => `${e.id ?? 0}:${e.name ?? ''}`).join(',')
  const { ids, nameById } = useMemo(() => {
    const nameById = new Map<number, string>()
    for (const e of entries) {
      if (e.id && e.id > 0 && !nameById.has(e.id)) nameById.set(e.id, e.name ?? '')
    }
    return { ids: [...nameById.keys()], nameById }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey])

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

  // id → evolved species name ('' when no evolution applies)
  const evolvedNameById = useMemo(() => {
    const map = new Map<number, string>()
    if (!evolveEnabled) return map
    const chainByUrl = new Map<string, ChainLink>()
    chainUrls.forEach((url, i) => { const d = chainData[i]; if (d) chainByUrl.set(url, d.chain) })
    ids.forEach((id, i) => {
      const name = nameById.get(id)
      const chain = chainByUrl.get(speciesData[i]?.evolution_chain?.url ?? '')
      if (!name || !chain) return
      let evolved = name
      if (guaranteedLevel !== null && levelCap !== null && levelCap >= guaranteedLevel) {
        evolved = resolveFullEvolution(chain, name)
      } else if (levelCap !== null) {
        evolved = resolveEvolutionAtLevel(chain, name, levelCap)
      }
      if (evolved !== name) map.set(id, evolved)
    })
    return map
  }, [ids, nameById, speciesData, chainUrls, chainData, levelCap, guaranteedLevel, evolveEnabled])

  const evolvedNames = useMemo(() => [...new Set(evolvedNameById.values())], [evolvedNameById])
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
    baseResults.every(settled) &&
    (!evolveEnabled || (speciesResults.every(settled) && chainResults.every(settled) && evolvedResults.every(settled)))

  const map = useMemo(() => {
    const evolvedByName = new Map<string, PokemonData>()
    evolvedNames.forEach((n, i) => { const d = evolvedData[i]; if (d) evolvedByName.set(n.toLowerCase(), d) })
    const out = new Map<number, ResolvedPokemon>()
    ids.forEach((id, i) => {
      const base = baseData[i]
      if (!base) return
      const evolvedName = evolvedNameById.get(id)
      const display = (evolvedName && evolvedByName.get(evolvedName.toLowerCase())) || base
      out.set(id, {
        base,
        display,
        bst: bstOf(display),
        displayTypes: getPokemonTypes(display, generation),
        baseTypes: getPokemonTypes(base, generation),
      })
    })
    return out
  }, [ids, baseData, evolvedNameById, evolvedNames, evolvedData, generation])

  return { map, allLoaded }
}
