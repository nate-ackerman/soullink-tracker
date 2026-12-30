import { useMemo } from 'react'
import { Link2, Skull, Radio, Pencil, BookOpen, PauseCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { Modal } from '../ui/Modal'
import { PokemonSprite } from './PokemonSprite'
import { TypeBadge } from './TypeBadge'
import { MoveLink } from './MoveDetailModal'
import { AbilityLink, abilityLabel, useAbility } from './AbilityDetailModal'
import { StatGrid, NatureLine } from './StatBars'
import { useAppStore } from '../../store/appStore'
import { liveSupported } from '../../data/games'
import { useStatGeneration } from '../../hooks/useMoveGeneration'
import { useCatchEvolution, useCatchMeta } from '../../hooks/useCatchEvolution'
import { usePokemonById, useMoveDetailsBatch, getPokemonTypes, getVersionGroups, getPokemonAbilities } from '../../api/pokeapi'
import { runRoutes } from '../../data/gen4Locations'
import { STAT_KEYS, catchStats } from '../../utils/stats'
import type { Catch, CatchMeta, Player, SoulLink } from '../../types'

const formatName = (n: string) => n.replace(/-/g, ' ')

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString()
}

/** One of a soul link's Pokémon with everything known about it, for the Soul Links page and the soul link pop-up */
export function SoulLinkMember({ c, player, statTop, onEdit, onNavigate }: {
  c: Catch
  player: Player | undefined
  /** The value a full stat bar stands for, shared across the link */
  statTop: number
  onEdit?: () => void
  /** Called before going to Pokémon Data (to close a pop-up) */
  onNavigate?: () => void
}) {
  const navigate = useNavigate()
  const { levelCap, activeRun } = useAppStore(useShallow((s) => ({ levelCap: s.levelCap, activeRun: s.activeRun })))
  const generation = activeRun?.generation ?? 4
  const statGen = useStatGeneration()
  const versionGroups = useMemo(() => getVersionGroups(activeRun?.game ?? '', generation), [activeRun?.game, generation])
  const meta = useCatchMeta(c.id)
  const synced = !!meta?.syncedAt
  // useCatchEvolution gives the species it is in the game once read, otherwise the run's view of it at the level cap
  const { displayId, displayName, evoStop } = useCatchEvolution({ pokemonId: c.pokemon_id, pokemonName: c.pokemon_name, catchId: c.id, levelCap })
  const { data: species } = usePokemonById(displayId ?? 0)
  const speciesName = species?.name ?? displayName ?? c.pokemon_name ?? '?'
  const moves = meta?.moves ?? []
  const moveData = useMoveDetailsBatch(moves)
  const { data: ability } = useAbility(meta?.ability)
  const dead = c.status === 'dead'
  // Not read from the game: what its stats would be at the level cap with average IVs and no EVs
  const estLevel = levelCap ?? c.level
  const estimated = useMemo(() => (!synced && species && estLevel ? catchStats(species, meta, estLevel, statGen) : null), [synced, species, meta, estLevel, statGen])
  const possible = useMemo(() => (!synced && species ? getPokemonAbilities(species, generation) : []), [synced, species, generation])
  const linkCls = 'px-1 -mx-0.5 font-semibold text-text-primary underline decoration-dotted decoration-text-muted underline-offset-2'

  return (
    <div
      className={`group relative rounded-lg border p-3 space-y-2 min-w-0 h-full ${dead ? 'border-red-800/50 bg-red-900/10' : 'border-border bg-elevated/40'}`}
      style={player ? { borderTopColor: player.color, borderTopWidth: 3 } : undefined}
    >
      <div className="absolute top-1.5 right-1.5 flex gap-0.5">
        {onEdit && (
          <button onClick={onEdit} title="Edit Pokémon (species, evolution stop, moves)" className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-card transition-colors">
            <Pencil className="w-3 h-3" />
          </button>
        )}
        <button
          onClick={() => { onNavigate?.(); navigate('/learnset', { state: { pokemon: speciesName } }) }}
          title="View in Pokémon Data"
          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-card transition-colors"
        >
          <BookOpen className="w-3 h-3" />
        </button>
      </div>
      <div className="flex items-center gap-3 pr-12">
        <div className="relative shrink-0">
          <PokemonSprite pokemonId={displayId ?? c.pokemon_id ?? 0} pokemonName={speciesName} size={56} grayscale={dead} />
          {dead && <Skull className="absolute -top-1 -right-1 w-4 h-4 text-red-400" />}
          {!dead && evoStop && !synced && (
            <span className="absolute -top-1 -right-1" title={`Stopped evolving at ${formatName(evoStop)}`}>
              <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-text-primary capitalize truncate">{c.nickname || formatName(speciesName)}</p>
          {c.nickname && <p className="text-[11px] text-text-muted capitalize -mt-0.5 truncate">{formatName(speciesName)}</p>}
          <p className="text-xs text-text-secondary">
            {player && <span style={{ color: player.color }}>{player.name}</span>}
            {synced && meta?.level !== undefined && <span> · Lv. {meta.level}</span>}
            {dead && <span className="text-red-400"> · dead{c.died_route ? ` (${c.died_route})` : ''}</span>}
          </p>
          {species && <div className="flex gap-1">{getPokemonTypes(species, generation).map((t) => <TypeBadge key={t} type={t} size="sm" />)}</div>}
        </div>
      </div>

      {synced && meta ? (
        <div className="space-y-1.5">
          <div className="text-[11px] text-text-secondary flex items-center gap-x-3 gap-y-0.5 flex-wrap">
            {meta.ability && (
              <span className="flex items-center gap-1">
                Ability
                <AbilityLink data={ability} versionGroups={versionGroups} generation={generation} className={linkCls}>
                  {abilityLabel(meta.ability)}
                </AbilityLink>
              </span>
            )}
            {meta.nature && <NatureLine nature={meta.nature} />}
          </div>
          {meta.stats && <StatGrid stats={meta.stats} nature={meta.nature} ivs={meta.ivs} evs={meta.evs} top={statTop} />}
        </div>
      ) : (
        <div className="space-y-1.5">
          {possible.length > 0 && (
            <p className="text-[11px] text-text-secondary flex items-center gap-1 flex-wrap">
              {possible.length === 1 ? 'Ability' : 'Possible abilities'}
              {possible.map((a, i) => (
                <span key={a.ability.name} className="flex items-center gap-1">
                  {i > 0 && <span className="text-text-muted">/</span>}
                  <AbilityName name={a.ability.name} versionGroups={versionGroups} generation={generation} className={linkCls} />
                </span>
              ))}
            </p>
          )}
          {estimated && <StatGrid stats={estimated} top={statTop} estimated />}
          <p className="text-[10px] text-text-muted">
            Not read from the game yet{estimated ? `, so these stats are estimated at Lv. ${estLevel} with average IVs` : ''}.
            {liveSupported(activeRun) && ` To sync it, put it in ${player ? `${player.name}'s` : 'its player\'s'} party while the Live Game page is connected.`}
          </p>
        </div>
      )}

      {moves.length > 0 && (
        <div className="space-y-0.5">
          {!synced && <p className="text-[10px] uppercase tracking-wide text-text-muted">Moves added</p>}
          <div className="grid grid-cols-2 gap-1">
            {moves.map((name) => {
              const m = moveData.get(name)
              return (
                <MoveLink key={name} data={m} generation={generation} className="flex items-center gap-1 text-[11px] capitalize text-text-primary min-w-0 px-0.5 -mx-0.5">
                  {m ? <TypeBadge type={m.type.name} size="sm" /> : <span className="w-10 h-3.5 rounded bg-elevated animate-pulse shrink-0" />}
                  <span className="truncate">{formatName(name)}</span>
                </MoveLink>
              )
            })}
          </div>
        </div>
      )}
      {!synced && moves.length === 0 && onEdit && (
        <button onClick={onEdit} className="text-[10px] text-text-muted hover:text-accent-teal transition-colors">+ add moves</button>
      )}

      {synced && meta?.syncedAt && (
        <p className="text-[10px] text-text-muted flex items-center gap-1"><Radio className="w-3 h-3" /> Synced with the game · last change {ago(meta.syncedAt)}</p>
      )}
    </div>
  )
}

function AbilityName({ name, versionGroups, generation, className }: { name: string; versionGroups: string[]; generation: number; className: string }) {
  const { data } = useAbility(name)
  return <AbilityLink data={data} versionGroups={versionGroups} generation={generation} className={className}>{abilityLabel(name)}</AbilityLink>
}

/** A full bar's value for a link's stat bars: its highest stat read from the game */
export function linkStatTop(members: Catch[], catchMeta: Record<string, CatchMeta> | undefined): number {
  return Math.max(1, ...members.flatMap((c) => {
    const s = catchMeta?.[c.id]?.stats
    return s ? STAT_KEYS.map((k) => s[k]) : []
  }))
}

/** A soul link's Pokémon side by side, with what's known of each: moves, and from the game, ability, nature and stats. */
export function SoulLinkModal({ link, onClose }: { link: SoulLink | null; onClose: () => void }) {
  const { catches, players, activeRun } = useAppStore(useShallow((s) => ({ catches: s.catches, players: s.players, activeRun: s.activeRun })))
  const members = useMemo(() => {
    if (!link) return []
    const pos = new Map(players.map((p) => [p.id, p.position]))
    return link.catch_ids
      .map((id) => catches.find((c) => c.id === id))
      .filter((c): c is Catch => !!c)
      .sort((a, b) => (pos.get(a.player_id) ?? 0) - (pos.get(b.player_id) ?? 0))
  }, [link, catches, players])
  const routeName = useMemo(() => {
    if (!link || !activeRun) return ''
    return runRoutes(activeRun, catches).find((r) => r.id === link.route_id)?.name ?? formatName(link.route_id)
  }, [link, activeRun, catches])
  // One bar scale for the whole link, so the Pokémon compare at a glance
  const statTop = useMemo(() => linkStatTop(members, activeRun?.ruleset.catchMeta), [members, activeRun])

  const broken = link?.status === 'broken'
  const solo = players.length === 1
  return (
    <Modal
      open={!!link}
      onOpenChange={(o) => !o && onClose()}
      title={link?.nickname ? `“${link.nickname}”` : routeName}
      description={`${link?.nickname ? `${routeName} · ` : ''}${solo ? (broken ? 'Lost' : 'Active') : broken ? 'Broken soul link' : 'Active soul link'}`}
      size="xl"
      className={members.length > 2 ? 'max-w-5xl' : undefined}
    >
      <div className="overflow-y-auto -mx-4 px-4 space-y-3">
      <p className="text-xs text-text-muted flex items-center gap-2">
        {link?.nickname && <span className="text-text-secondary">{routeName}</span>}
        <span className={broken ? 'text-red-400' : 'text-accent-teal'}>{solo ? (broken ? 'Lost' : 'Active') : broken ? 'Broken soul link' : 'Active soul link'}</span>
      </p>
      <div className="grid gap-3 items-start" style={{ gridTemplateColumns: `repeat(${Math.max(1, members.length)}, minmax(0, 1fr))` }}>
        {members.map((c, i) => (
          <div key={c.id} className="relative min-w-0">
            {i > 0 && !solo && (
              <Link2 className={`absolute -left-[11px] top-8 w-3.5 h-3.5 ${broken ? 'text-red-400' : 'text-accent-teal'}`} />
            )}
            <SoulLinkMember c={c} player={players.find((p) => p.id === c.player_id)} statTop={statTop} onNavigate={onClose} />
          </div>
        ))}
      </div>
      </div>
    </Modal>
  )
}
