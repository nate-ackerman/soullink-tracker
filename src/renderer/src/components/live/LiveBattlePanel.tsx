import { useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Swords } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { ProgressBar } from '../ui/ProgressBar'
import { PokemonSprite } from '../pokemon/PokemonSprite'
import { TypeBadge } from '../pokemon/TypeBadge'
import { MoveLink } from '../pokemon/MoveDetailModal'
import { fetchPokemon, getPokemonTypes, getPokemonAbilities, getVersionGroups, useMoveDetailsBatch, type MoveData, type PokemonData } from '../../api/pokeapi'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../store/appStore'
import { isDamagingMove, moveMultiplier, formatMultiplier } from '../../utils/moveUtils'
import type { LiveBattle, LiveBattleMon, LiveMon, LiveState } from '../../types/live'
import { useLivePlayer } from '../../hooks/useLive'
import { useLineCaught } from '../../hooks/useLineCaught'
import { runRoutes, routesForLocation, gen4LocationName } from '../../data/gen4Locations'
import { MapPin, Target } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { CatchCalculator } from '../pokemon/CatchCalculator'
import { AbilityLink, abilityLabel, useAbility } from '../pokemon/AbilityDetailModal'

const GEN = 4
const STAGE_LABELS = ['Atk', 'Def', 'Spe', 'SpA', 'SpD', 'Acc', 'Eva']
const formatName = (n: string) => n.replace(/-/g, ' ')
const VERSION_GROUPS = getVersionGroups('platinum', GEN)

const BASE_STAT_ROWS: [string, string][] = [
  ['hp', 'HP'], ['attack', 'Atk'], ['defense', 'Def'], ['special-attack', 'SpA'], ['special-defense', 'SpD'], ['speed', 'Spe'],
]
const baseStatColor = (v: number) => v < 50 ? 'bg-red-400/80' : v < 80 ? 'bg-orange-400/80' : v < 100 ? 'bg-yellow-400/80' : v < 120 ? 'bg-green-400/80' : 'bg-teal-400/80'

/** The species' base stats: what anyone can look up, unlike the opponent's actual stats */
function BaseStats({ data }: { data: PokemonData }) {
  const value = (k: string) => data.stats.find((s) => s.stat.name === k)?.base_stat ?? 0
  const total = BASE_STAT_ROWS.reduce((sum, [k]) => sum + value(k), 0)
  return (
    <div className="space-y-0.5">
      <p className="text-[10px] uppercase tracking-wide text-text-muted">Base stats <span className="normal-case tracking-normal">· total {total}</span></p>
      {BASE_STAT_ROWS.map(([k, label]) => (
        <div key={k} className="flex items-center gap-2 text-[11px]">
          <span className="w-8 shrink-0 text-text-secondary">{label}</span>
          <div className="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden">
            <div className={`h-full rounded-full ${baseStatColor(value(k))}`} style={{ width: `${Math.min(100, (value(k) / 180) * 100)}%` }} />
          </div>
          <span className="w-7 shrink-0 text-right tabular-nums text-text-primary">{value(k)}</span>
        </div>
      ))}
    </div>
  )
}

function AbilityName({ name }: { name: string }) {
  const { data } = useAbility(name)
  return (
    <AbilityLink data={data} versionGroups={VERSION_GROUPS} generation={GEN} className="px-1 -mx-0.5 font-semibold text-text-primary underline decoration-dotted decoration-text-muted underline-offset-2">
      {abilityLabel(name)}
    </AbilityLink>
  )
}

/** The abilities its species could have in Gen 4: which one it has isn't shown in the game */
function PossibleAbilities({ data }: { data: PokemonData }) {
  const list = getPokemonAbilities(data, GEN)
  if (list.length === 0) return null
  return (
    <p className="text-[11px] text-text-secondary flex items-center gap-1 flex-wrap">
      {list.length === 1 ? 'Ability' : 'Possible abilities'}
      {list.map((a, i) => <span key={a.ability.name} className="flex items-center gap-1">{i > 0 && <span className="text-text-muted">/</span>}<AbilityName name={a.ability.name} /></span>)}
    </p>
  )
}

export function statusLabel(status: number | undefined): string | null {
  if (!status) return null
  if (status & 0x7) return 'Asleep'
  if (status & 0x80) return 'Badly poisoned'
  if (status & 0x8) return 'Poisoned'
  if (status & 0x10) return 'Burned'
  if (status & 0x20) return 'Frozen'
  if (status & 0x40) return 'Paralyzed'
  return null
}

/** The catch calculator's status key for a Gen 4 status value */
function catchStatus(status: number | undefined): string {
  if (!status) return 'none'
  if (status & 0x7) return 'sleep'
  if (status & 0x80) return 'toxic'
  if (status & 0x8) return 'poison'
  if (status & 0x10) return 'burn'
  if (status & 0x20) return 'freeze'
  if (status & 0x40) return 'paralysis'
  return 'none'
}

export function hpColor(hp: number, max: number): string {
  const pct = max ? hp / max : 0
  return pct > 0.5 ? '#22c55e' : pct > 0.2 ? '#f59e0b' : '#ef4444'
}

function useSpecies(ids: number[]): Map<number, PokemonData> {
  const results = useQueries({
    queries: ids.map((id) => ({ queryKey: ['pokemon', id], queryFn: () => fetchPokemon(id), staleTime: Infinity, enabled: id > 0 })),
  })
  return useMemo(() => {
    const m = new Map<number, PokemonData>()
    results.forEach((r, i) => { if (r.data) m.set(ids[i], r.data as PokemonData) })
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(','), ...results.map((r) => r.dataUpdatedAt)])
}

function MultBadge({ mult }: { mult: number }) {
  if (mult === 1) return null
  const cls = mult === 0 ? 'text-text-muted border-border'
    : mult >= 4 ? 'text-red-400 bg-red-500/10 border-red-500/30'
    : mult > 1 ? 'text-orange-400 bg-orange-500/10 border-orange-500/30'
    : 'text-sky-400 bg-sky-500/10 border-sky-500/30'
  return <span className={`text-[10px] font-bold px-1 rounded border ${cls}`}>{mult === 0 ? '0×' : formatMultiplier(mult)}</span>
}

function BattlerCard({ b, data, nickname, targets, extra }: {
  b: LiveBattleMon
  /** Shown under the HP bar */
  extra?: React.ReactNode
  data: PokemonData | undefined
  nickname: string | null
  /** The other side's active Pokémon, for move effectiveness */
  targets: { name: string; types: string[] }[]
}) {
  const moves = useMoveDetailsBatch(b.moves.map(String))
  const speciesName = data?.name ?? `#${b.species}`
  const types = data ? getPokemonTypes(data, GEN) : []
  const cond = statusLabel(b.status)
  const fainted = b.hp === 0
  // The opponent's exact HP and actual stats aren't shown in the game (remaining PP can be counted)
  const mine = b.side === 'player'
  const stages = (b.statStages ?? []).map((v, i) => ({ v, label: STAGE_LABELS[i] })).filter((s) => s.v !== 0)

  return (
    <div className={`rounded-lg border p-3 space-y-2 ${b.side === 'player' ? 'border-accent-teal/40 bg-accent-teal/5' : 'border-red-500/30 bg-red-500/5'}`}>
      <div className="flex items-center gap-3">
        <PokemonSprite pokemonId={b.species} pokemonName={speciesName} size={64} grayscale={fainted} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-semibold text-text-primary capitalize truncate">{nickname || formatName(speciesName)}</p>
          {nickname && <p className="text-[11px] text-text-muted capitalize -mt-0.5">{formatName(speciesName)}</p>}
          <p className="text-xs text-text-secondary">
            Lv. {b.level}
            {cond && <span className="ml-1.5 text-amber-400">{cond}</span>}
            {fainted && <span className="ml-1.5 text-red-400">Fainted</span>}
          </p>
          <div className="flex gap-1">{types.map((t) => <TypeBadge key={t} type={t} size="sm" />)}</div>
        </div>
      </div>
      <div>
        <ProgressBar value={b.hp} max={b.maxHp || 1} color={hpColor(b.hp, b.maxHp)} showPercent={false} />
        {mine && <p className="text-[10px] text-text-muted text-right mt-0.5">{b.hp} / {b.maxHp} HP</p>}
      </div>
      {extra}
      {!mine && data && <PossibleAbilities data={data} />}
      {stages.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {stages.map((s) => (
            <span key={s.label} className={`text-[10px] font-semibold px-1.5 rounded border ${s.v > 0 ? 'text-green-400 border-green-500/30 bg-green-500/10' : 'text-red-400 border-red-500/30 bg-red-500/10'}`}>
              {s.label} {s.v > 0 ? '+' : ''}{s.v}
            </span>
          ))}
        </div>
      )}
      {!mine && data && <BaseStats data={data} />}
      <div className="space-y-1">
        {b.moves.map((id, i) => {
          const m = moves.get(String(id))
          return (
            <MoveLink key={i} data={m} generation={GEN} className="w-full flex items-center gap-1.5 text-[11px] text-text-primary min-w-0 px-1 -mx-1 py-0.5">
              {m ? <TypeBadge type={m.type.name} size="sm" /> : <span className="w-10 h-3.5 rounded bg-elevated animate-pulse shrink-0" />}
              <span className="capitalize truncate">{m ? formatName(m.name) : `move ${id}`}</span>
              {m && isDamagingMove(m) && targets.map((t) => (
                <span key={t.name} title={`vs ${formatName(t.name)}`}><MultBadge mult={moveMultiplier(m.type.name, t.types, GEN)} /></span>
              ))}
              <span className="ml-auto text-text-muted tabular-nums">{b.pp[i]}{m?.pp ? `/${m.pp}` : ''} PP</span>
            </MoveLink>
          )
        })}
      </div>
    </div>
  )
}

function OpponentParty({ party, activePids, species }: { party: LiveMon[]; activePids: Set<number>; species: Map<number, PokemonData> }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] text-text-muted mr-1">{party.length === 1 ? 'Opponent has 1 Pokémon' : `Opponent's team (${party.filter((m) => m.hp !== 0).length}/${party.length} left)`}</span>
      {party.map((m) => {
        const name = species.get(m.species)?.name ?? `#${m.species}`
        return (
          <div
            key={m.pid}
            title={`${formatName(name)} Lv. ${m.level ?? '?'}${m.hp === 0 ? ' · fainted' : ''}`}
            className={`rounded-md border p-0.5 ${activePids.has(m.pid) ? 'border-red-500/60 bg-red-500/10' : 'border-border'}`}
          >
            <PokemonSprite pokemonId={m.species} pokemonName={name} size={32} grayscale={m.hp === 0} />
          </div>
        )
      })}
    </div>
  )
}

/** A party Pokémon that isn't out: how its moves would hit the opponent, and how the opponent's would hit it */
function BenchCard({ m, data, targets, threats }: {
  m: LiveMon
  data: PokemonData | undefined
  /** The opponent's active Pokémon */
  targets: { name: string; types: string[] }[]
  /** The opponent's active Pokémon's damaging moves */
  threats: { move: MoveData; user: string }[]
}) {
  const moves = useMoveDetailsBatch(m.moves.map(String))
  const speciesName = data?.name ?? `#${m.species}`
  const types = data ? getPokemonTypes(data, GEN) : []
  const nickname = m.isNicknamed && m.nickname ? m.nickname : null
  const fainted = m.hp === 0
  const cond = statusLabel(m.status)
  const taken = types.length
    ? threats.map((t) => ({ ...t, mult: moveMultiplier(t.move.type.name, types, GEN) })).filter((t) => t.mult !== 1)
      .sort((a, b) => b.mult - a.mult)
    : []
  const showUser = new Set(threats.map((t) => t.user)).size > 1

  return (
    <div className={`rounded-lg border border-border p-2 space-y-1.5 ${fainted ? 'opacity-50' : ''}`}>
      <div className="flex items-center gap-2">
        <PokemonSprite pokemonId={m.species} pokemonName={speciesName} size={36} grayscale={fainted} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-text-primary capitalize truncate">
            {nickname || formatName(speciesName)} <span className="font-normal text-text-muted">Lv. {m.level ?? '?'}</span>
          </p>
          <div className="flex items-center gap-1 flex-wrap">
            {types.map((t) => <TypeBadge key={t} type={t} size="sm" />)}
            {fainted
              ? <span className="text-[10px] text-red-400">Fainted</span>
              : m.hp != null && m.maxHp
                ? <span className="text-[10px] tabular-nums" style={{ color: hpColor(m.hp, m.maxHp) }}>{m.hp}/{m.maxHp} HP</span>
                : null}
            {cond && !fainted && <span className="text-[10px] text-amber-400">{cond}</span>}
          </div>
        </div>
      </div>
      {!fainted && (
        <>
          <div className="grid grid-cols-2 gap-x-2">
            {m.moves.map((id, i) => {
              const mv = moves.get(String(id))
              return (
                <MoveLink key={i} data={mv} generation={GEN} className="flex items-center gap-1 text-[11px] text-text-primary min-w-0 px-1 -mx-1 py-0.5">
                  {mv ? <TypeBadge type={mv.type.name} size="sm" /> : <span className="w-10 h-3.5 rounded bg-elevated animate-pulse shrink-0" />}
                  <span className="capitalize truncate">{mv ? formatName(mv.name) : `move ${id}`}</span>
                  {mv && isDamagingMove(mv) && targets.map((t) => (
                    <span key={t.name} title={`vs ${formatName(t.name)}`}><MultBadge mult={moveMultiplier(mv.type.name, t.types, GEN)} /></span>
                  ))}
                </MoveLink>
              )
            })}
          </div>
          {threats.length > 0 && types.length > 0 && (
            <p className="text-[10px] text-text-muted flex items-center gap-1 flex-wrap">
              <span>Their moves:</span>
              {taken.length === 0
                ? <span>all neutral</span>
                : taken.map((t, i) => (
                  <span key={i} className="inline-flex items-center gap-0.5 capitalize" title={`${formatName(t.user)}'s ${formatName(t.move.name)}`}>
                    {formatName(t.move.name)}{showUser && <span className="normal-case">({formatName(t.user)})</span>} <MultBadge mult={t.mult} />
                  </span>
                ))}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** The rest of the player's party, for deciding who to switch in */
function Bench({ mons, species, targets, opponents }: {
  mons: LiveMon[]
  species: Map<number, PokemonData>
  targets: { name: string; types: string[] }[]
  opponents: { name: string; moves: number[] }[]
}) {
  const moveData = useMoveDetailsBatch([...new Set(opponents.flatMap((o) => o.moves))].map(String))
  const threats = opponents.flatMap((o) => o.moves.map((id) => moveData.get(String(id)))
    .filter((mv): mv is MoveData => !!mv && isDamagingMove(mv))
    .map((move) => ({ move, user: o.name })))
  if (mons.length === 0) return null
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] uppercase tracking-wide text-text-muted">Switch options</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {mons.map((m) => <BenchCard key={m.pid} m={m} data={species.get(m.species)} targets={targets} threats={threats} />)}
      </div>
    </div>
  )
}

/** For a wild Pokémon: has anyone in the run already caught one of its evolution line? */
function WildDupeInfo({ species, name }: { species: number; name: string }) {
  const players = useAppStore((s) => s.players)
  const { ready, caught } = useLineCaught(species)
  if (!ready) return null
  return (
    <p className="text-xs">
      {caught.length === 0 ? (
        <span className="text-green-400">No <span className="capitalize">{formatName(name)}</span> line caught in this run yet.</span>
      ) : (
        <span className="text-amber-400">
          Already caught in this run:{' '}
          {caught.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ', '}
              <span className="capitalize">{c.nickname || formatName(c.pokemon_name ?? '?')}</span>
              {players.length > 1 && ` (${players.find((p) => p.id === c.player_id)?.name ?? '?'})`}
              {c.status === 'dead' && ' †'}
            </span>
          ))}
        </span>
      )}
    </p>
  )
}

/** The run route a battle location belongs to, and this player's encounter there */
function useWildRoute(location: number | null) {
  const { activeRun, players, catches } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, players: s.players, catches: s.catches })))
  const [me] = useLivePlayer(activeRun?.id ?? null, players)
  const routes = useMemo(() => (activeRun ? runRoutes(activeRun) : []), [activeRun])
  const route = location === null ? undefined : routesForLocation(location, routes)[0]
  const here = route ? catches.filter((c) => c.route_id === route.id) : []
  const mine = me ? here.find((c) => c.player_id === me.id) : undefined
  return { players, catches, me, route, here, mine, firstEncounter: !!route && !!me && !mine }
}

/** Wild battle: which route it's on and whether it's the first encounter there */
function WildRouteInfo({ location, learning }: { location: number | null; learning: LiveState['locationLearning'] }) {
  const { players, catches, me, route, here, mine } = useWildRoute(location)

  if (location === null) {
    return (
      <p className="text-[11px] text-text-muted flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5 shrink-0" />
        {learning.fields === 0
          ? 'Route detection is still learning: after your next catch or two it will know where the game keeps your location, and show the route here as soon as a battle starts.'
          : learning.fields > 1
            ? `Route detection is still learning (${learning.catches} catch${learning.catches === 1 ? '' : 'es'} so far): one more catch on a different route should settle it.`
            : 'Couldn\'t read the route for this battle.'}
      </p>
    )
  }

  const name = gen4LocationName(location) ?? `location #${location}`
  if (!route) {
    return (
      <p className="text-xs text-text-secondary flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5 shrink-0 text-accent-teal" /> {name} <span className="text-text-muted">— not an encounter in this run</span>
      </p>
    )
  }
  const describe = (c: (typeof catches)[number]) => c.status === 'failed' ? 'failed' : `${formatName(c.pokemon_name ?? '?')}${c.status === 'dead' ? ' †' : ''}`

  return (
    <div className="space-y-1">
      <p className="text-xs flex items-center gap-1.5 flex-wrap">
        <MapPin className="w-3.5 h-3.5 shrink-0 text-accent-teal" />
        <span className="font-semibold text-text-primary">{route.name}</span>
        {!me ? (
          <span className="text-text-muted">— choose who you're playing as under Run updates</span>
        ) : mine ? (
          <span className="text-amber-400">— not your first encounter here (<span className="capitalize">{describe(mine)}</span>)</span>
        ) : (
          <span className="text-green-400 font-medium">— first encounter here: this one counts!</span>
        )}
      </p>
      {players.length > 1 && (
        <p className="text-[11px] text-text-muted pl-5">
          {players.filter((p) => p.id !== me?.id).map((p, i) => {
            const c = here.find((x) => x.player_id === p.id)
            return (
              <span key={p.id}>
                {i > 0 && ' · '}
                <span style={{ color: p.color }}>{p.name}</span>: {c ? <span className="capitalize">{describe(c)}</span> : 'nothing yet'}
              </span>
            )
          })}
        </p>
      )}
    </div>
  )
}

/**
 * Catch chances for a wild Pokémon as it is right now. Offered only when it
 * would count: the first encounter on the route, and no Pokémon of its
 * evolution line caught in the run yet.
 */
function CatchCalcButton({ b, data, firstEncounter }: { b: LiveBattleMon; data: PokemonData | undefined; firstEncounter: boolean }) {
  const activeRun = useAppStore((s) => s.activeRun)
  const { ready, caught, speciesData } = useLineCaught(b.species)
  const [open, setOpen] = useState(false)
  if (!firstEncounter || !ready || caught.length > 0 || b.hp === 0 || !data) return null
  const name = formatName(data.name)
  return (
    <>
      <Button size="sm" variant="secondary" className="w-full" onClick={() => setOpen(true)}>
        <Target className="w-3.5 h-3.5" /> Catch chances
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={`Catching ${name.replace(/^./, (c) => c.toUpperCase())} · Lv. ${b.level}`} description="Updates live as the battle goes on." size="lg">
        <div className="overflow-y-auto -mx-4 px-4">
        <CatchCalculator
          pokemonData={data}
          speciesData={speciesData}
          generation={activeRun?.generation ?? GEN}
          gameId={activeRun?.game ?? 'platinum'}
          level={b.level}
          storagePrefix="live_"
          live={{ hp: b.hp, maxHp: b.maxHp, status: catchStatus(b.status), types: getPokemonTypes(data, GEN) }}
        />
        </div>
      </Modal>
    </>
  )
}

export function LiveBattlePanel({ battle, party, learning }: { battle: LiveBattle | null; party: LiveMon[]; learning: LiveState['locationLearning'] }) {
  const ids = useMemo(
    () => [...new Set([...(battle?.battlers.map((b) => b.species) ?? []), ...(battle?.opponentParty?.map((m) => m.species) ?? []), ...(battle ? party.map((m) => m.species) : [])])],
    [battle, party],
  )
  const species = useSpecies(ids)
  const { firstEncounter } = useWildRoute(battle?.kind === 'wild' ? battle.location : null)

  if (!battle) {
    return (
      <Card>
        <CardContent className="py-3 flex items-center gap-2 text-xs text-text-muted">
          <Swords className="w-4 h-4" /> Not in a battle. When one starts in the game it shows up here within a few seconds.
        </CardContent>
      </Card>
    )
  }

  const sides = (['player', 'opponent'] as const).map((side) => battle.battlers.filter((b) => b.side === side))
  const typesOf = (b: LiveBattleMon) => {
    const d = species.get(b.species)
    return { name: d?.name ?? `#${b.species}`, types: d ? getPokemonTypes(d, GEN) : [] }
  }
  const nicknameOf = (b: LiveBattleMon) => {
    const m = party.find((p) => p.pid === b.pid)
    return m?.isNicknamed && m.nickname ? m.nickname : null
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Swords className="w-4 h-4 text-red-400" /> Battle <Badge variant="danger">In battle</Badge>
          {battle.kind && (
            <Badge variant={battle.kind === 'wild' ? 'success' : 'warning'}>{battle.kind === 'wild' ? 'Wild' : 'Trainer'}</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {battle.kind === 'wild' && <WildRouteInfo location={battle.location} learning={learning} />}
        {battle.kind === 'wild' && sides[1][0] && (
          <WildDupeInfo species={sides[1][0].species} name={typesOf(sides[1][0]).name} />
        )}
        <div className="grid grid-cols-2 gap-3">
          {sides.map((list, i) => (
            <div key={i} className="space-y-2">
              <p className="text-[11px] uppercase tracking-wide text-text-muted">{i === 0 ? 'You' : 'Opponent'}</p>
              {list.map((b) => (
                <BattlerCard
                  key={b.battler}
                  b={b}
                  data={species.get(b.species)}
                  nickname={b.side === 'player' ? nicknameOf(b) : null}
                  targets={sides[1 - i].filter((t) => t.hp > 0).map(typesOf).filter((t) => t.types.length > 0)}
                  extra={b.side === 'opponent' && battle.kind === 'wild'
                    ? <CatchCalcButton b={b} data={species.get(b.species)} firstEncounter={firstEncounter} />
                    : undefined}
                />
              ))}
            </div>
          ))}
        </div>
        <Bench
          mons={party.filter((m) => !m.isEgg && !sides[0].some((b) => b.pid === m.pid))}
          species={species}
          targets={sides[1].filter((t) => t.hp > 0).map(typesOf).filter((t) => t.types.length > 0)}
          opponents={sides[1].filter((t) => t.hp > 0).map((b) => ({ name: typesOf(b).name, moves: b.moves }))}
        />
        {battle.opponentParty && (
          <OpponentParty party={battle.opponentParty} activePids={new Set(sides[1].map((b) => b.pid))} species={species} />
        )}
      </CardContent>
    </Card>
  )
}
