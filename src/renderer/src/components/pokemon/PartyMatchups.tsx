import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Swords, ShieldAlert } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../store/appStore'
import { liveSupported } from '../../data/games'
import { useUpdatedTypeChart } from '../../hooks/useMoveGeneration'
import { gameSpeciesOf } from '../../hooks/useCatchEvolution'
import { useResolvedPokemon, useMoveDetailsBatch, type MoveData, type ResolvedPokemon } from '../../api/pokeapi'
import { recentLevelUpMovesFor, isDamagingMove, moveMultiplier, formatMultiplier } from '../../utils/moveUtils'
import { PokemonSprite } from './PokemonSprite'
import { TypeBadge } from './TypeBadge'
import type { Catch, Player } from '../../types'

const formatName = (n: string) => n.replace(/-/g, ' ')

interface Member {
  c: Catch
  player: Player | undefined
  r: ResolvedPokemon | undefined
  levelMoves: string[]
  addedMoves: string[]
  /** The moves were read from the game: they're its whole moveset */
  fromGame: boolean
}

function MultBadge({ mult }: { mult: number }) {
  return (
    <span className={`text-[10px] font-bold px-1 rounded border ${
      mult >= 4 ? 'text-red-400 bg-red-500/10 border-red-500/30' : 'text-orange-400 bg-orange-500/10 border-orange-500/30'
    }`}>
      {formatMultiplier(mult)}
    </span>
  )
}

function MemberLabel({ m, size = 32 }: { m: Member; size?: number }) {
  const navigate = useNavigate()
  const name = m.r?.display.name ?? m.c.pokemon_name ?? '?'
  return (
    <button
      onClick={() => navigate('/learnset', { state: { pokemon: name } })}
      className="flex items-center gap-1.5 min-w-0 hover:opacity-75 transition-opacity"
      title={`Open ${formatName(name)}`}
    >
      <PokemonSprite pokemonId={m.r?.display.id ?? m.c.pokemon_id} pokemonName={name} size={size} />
      <span className="min-w-0 text-left">
        <span className="block text-xs font-medium capitalize text-text-primary truncate">{m.c.nickname || formatName(name)}</span>
        {m.player && <span className="block text-[10px] leading-tight" style={{ color: m.player.color }}>{m.player.name}</span>}
      </span>
    </button>
  )
}

/**
 * Matchups between the viewed Pokémon and the current party:
 *  - party Pokémon with a super-effective move against it
 *  - which of its recent level-up moves are super-effective against party Pokémon
 */
export function PartyMatchups({ targetName, targetTypes, targetMoves, targetLevel, generation, gameId }: {
  targetName: string
  targetTypes: string[]
  /** The viewed Pokémon's 4 most recent level-up moves at `targetLevel` */
  targetMoves: string[]
  targetLevel: number
  generation: number
  gameId: string
}) {
  const { partySlots, catches, players, levelCap, activeRun } = useAppStore(useShallow((s) => ({
    partySlots: s.partySlots, catches: s.catches, players: s.players, levelCap: s.levelCap, activeRun: s.activeRun,
  })))
  const catchMeta = activeRun?.ruleset.catchMeta
  const randomized = activeRun?.ruleset.randomized ?? false
  const guaranteedLevel = activeRun?.ruleset.guaranteedEvolutionLevel ?? null

  // Party in player order, then slot order
  const partyCatches = useMemo(() => {
    const byId = new Map(catches.map((c) => [c.id, c]))
    const pos = new Map(players.map((p) => [p.id, p.position]))
    return [...partySlots]
      .sort((a, b) => (pos.get(a.player_id) ?? 0) - (pos.get(b.player_id) ?? 0) || a.slot - b.slot)
      .map((ps) => byId.get(ps.catch_id))
      .filter((c): c is Catch => !!c && c.status === 'alive' && !!c.pokemon_id)
  }, [partySlots, catches, players])

  const entries = useMemo(
    () => partyCatches.map((c) => ({ key: c.id, id: c.pokemon_id, name: c.pokemon_name, evoStop: catchMeta?.[c.id]?.evoStop, gameSpecies: gameSpeciesOf(catchMeta?.[c.id]) })),
    [partyCatches, catchMeta],
  )
  const { map: resolved } = useResolvedPokemon(entries, { levelCap, guaranteedLevel, generation })

  const members = useMemo<Member[]>(() => partyCatches.map((c) => {
    const r = resolved.get(c.id)
    const meta = catchMeta?.[c.id]
    const added = meta?.moves ?? []
    const fromGame = !!meta?.syncedAt
    const levelMoves = r && !fromGame ? recentLevelUpMovesFor(r.display, gameId, generation, levelCap ?? c.level) : []
    return {
      c,
      player: players.find((p) => p.id === c.player_id),
      r,
      levelMoves: levelMoves.filter((m) => !added.includes(m)),
      addedMoves: added,
      fromGame,
    }
  }), [partyCatches, resolved, catchMeta, gameId, generation, levelCap, players])

  const allMoveNames = useMemo(
    () => [...new Set([...targetMoves, ...members.flatMap((m) => [...m.addedMoves, ...m.levelMoves])])],
    [targetMoves, members],
  )
  const moveData = useMoveDetailsBatch(allMoveNames)
  const updatedChart = useUpdatedTypeChart()

  if (partyCatches.length === 0) {
    return (
      <p className="px-4 pb-4 text-xs text-text-muted">
        Add Pokémon to your party on the Party page to see how they match up against {formatName(targetName)}.
      </p>
    )
  }

  // ── Party → target ──
  const attackers = members.map((m) => {
    const hits: { name: string; data: MoveData; mult: number; added: boolean }[] = []
    for (const [names, added] of [[m.addedMoves, true], [m.levelMoves, false]] as const) {
      for (const name of names) {
        const data = moveData.get(name)
        if (!isDamagingMove(data)) continue
        const mult = moveMultiplier(data!.type.name, targetTypes, generation, updatedChart)
        if (mult > 1) hits.push({ name, data: data!, mult, added })
      }
    }
    hits.sort((a, b) => b.mult - a.mult)
    return { m, hits }
  }).filter((a) => a.hits.length > 0)

  // ── Target → party ──
  const threats = targetMoves.map((name) => {
    const data = moveData.get(name)
    const victims = isDamagingMove(data)
      ? members
          .map((m) => ({ m, mult: m.r ? moveMultiplier(data!.type.name, m.r.displayTypes, generation, updatedChart) : 1 }))
          .filter((v) => v.mult > 1)
          .sort((a, b) => b.mult - a.mult)
      : []
    return { name, data, victims }
  })

  const lvLabel = levelCap !== null ? `Lv. ${levelCap} (level cap)` : 'their caught level'

  return (
    <div className="px-4 pb-4 space-y-5">
      {/* Party → target */}
      <section className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
            <Swords className="w-4 h-4 text-accent-teal" />
            <span>Your party's super-effective moves vs <span className="capitalize">{formatName(targetName)}</span></span>
          </h3>
          <p className="text-[11px] text-text-muted">
            Uses {liveSupported(activeRun) ? 'the moves read from the game on the Live Game page; for other Pokémon, their' : 'each Pokémon\'s'} 4 most recent level-up moves at {lvLabel}
            {randomized ? ', plus moves you added on the Soul Links page' : ''}.
          </p>
        </div>
        {attackers.length === 0 ? (
          <p className="text-xs text-text-muted py-1">No one in your party has a super-effective move against it.</p>
        ) : (
          <div className="space-y-1.5">
            {attackers.map(({ m, hits }) => (
              <div key={m.c.id} className="flex items-center gap-3 px-2 py-1.5 rounded-lg bg-elevated/60 border border-border">
                <div className="w-36 shrink-0"><MemberLabel m={m} /></div>
                <div className="flex flex-wrap gap-1.5">
                  {hits.map((h) => (
                    <span key={h.name} className="inline-flex items-center gap-1 text-xs capitalize text-text-primary">
                      <TypeBadge type={h.data.type.name} size="sm" />
                      {formatName(h.name)}
                      <MultBadge mult={h.mult} />
                      {h.added && !m.fromGame && <span className="text-[9px] uppercase text-text-muted" title="A move you added">added</span>}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Target → party */}
      <section className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-orange-400" />
            <span><span className="capitalize">{formatName(targetName)}</span>'s moves at Lv. {targetLevel} vs your party</span>
          </h3>
          <p className="text-[11px] text-text-muted">
            Its 4 most recent level-up moves (highlighted on the Level Up tab). Change the level beside the search box.
          </p>
        </div>
        {threats.length === 0 ? (
          <p className="text-xs text-text-muted py-1">It knows no level-up moves at Lv. {targetLevel}.</p>
        ) : (
          <div className="space-y-1.5">
            {threats.map(({ name, data, victims }) => (
              <div key={name} className="flex items-center gap-3 px-2 py-1.5 rounded-lg bg-elevated/60 border border-border">
                <div className="w-40 shrink-0 flex items-center gap-1.5 text-xs capitalize text-text-primary">
                  {data ? <TypeBadge type={data.type.name} size="sm" /> : <span className="w-12 h-4 rounded bg-elevated animate-pulse" />}
                  {formatName(name)}
                </div>
                {!data ? null : !isDamagingMove(data) ? (
                  <span className="text-[11px] text-text-muted">Status move</span>
                ) : victims.length === 0 ? (
                  <span className="text-[11px] text-text-muted">Not super-effective against anyone</span>
                ) : (
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {victims.map(({ m, mult }) => (
                      <span key={m.c.id} className="inline-flex items-center gap-1">
                        <MemberLabel m={m} size={24} />
                        <MultBadge mult={mult} />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
