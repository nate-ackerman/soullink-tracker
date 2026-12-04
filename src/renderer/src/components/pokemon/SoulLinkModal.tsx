import { useMemo } from 'react'
import { Link2, Skull, Radio } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Modal } from '../ui/Modal'
import { PokemonSprite } from './PokemonSprite'
import { EvolvedCatchSprite } from './EvolvedCatchSprite'
import { TypeBadge } from './TypeBadge'
import { MoveLink } from './MoveDetailModal'
import { AbilityLink, abilityLabel, useAbility } from './AbilityDetailModal'
import { StatBars, NatureLine } from './StatBars'
import { useAppStore } from '../../store/appStore'
import { useCatchEvolution, useCatchMeta } from '../../hooks/useCatchEvolution'
import { usePokemonById, useMoveDetailsBatch, getPokemonTypes, getVersionGroups } from '../../api/pokeapi'
import { runRoutes } from '../../data/gen4Locations'
import { STAT_KEYS } from '../../utils/stats'
import type { Catch, Player, SoulLink } from '../../types'

const formatName = (n: string) => n.replace(/-/g, ' ')

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString()
}

function Member({ c, player, statTop }: { c: Catch; player: Player | undefined; statTop: number }) {
  const { levelCap, activeRun } = useAppStore(useShallow((s) => ({ levelCap: s.levelCap, activeRun: s.activeRun })))
  const generation = activeRun?.generation ?? 4
  const versionGroups = useMemo(() => getVersionGroups(activeRun?.game ?? '', generation), [activeRun?.game, generation])
  const meta = useCatchMeta(c.id)
  const synced = !!meta?.syncedAt
  // Read from the game: the species it is there. Otherwise the run's view of it at the level cap.
  const tracked = useCatchEvolution({ pokemonId: c.pokemon_id, pokemonName: c.pokemon_name, catchId: c.id, levelCap })
  const speciesId = synced && meta?.species ? meta.species : tracked.displayId
  const { data: species } = usePokemonById(speciesId ?? 0)
  const speciesName = species?.name ?? (synced ? null : tracked.displayName) ?? c.pokemon_name ?? '?'
  const moves = meta?.moves ?? []
  const moveData = useMoveDetailsBatch(moves)
  const { data: ability } = useAbility(meta?.ability)
  const dead = c.status === 'dead'

  return (
    <div
      className={`rounded-lg border p-3 space-y-2 min-w-0 ${dead ? 'border-red-800/50 bg-red-900/10' : 'border-border bg-elevated/40'}`}
      style={player ? { borderTopColor: player.color, borderTopWidth: 3 } : undefined}
    >
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          {synced && meta?.species
            ? <PokemonSprite pokemonId={meta.species} pokemonName={speciesName} size={64} grayscale={dead} />
            : <EvolvedCatchSprite pokemonId={c.pokemon_id} pokemonName={c.pokemon_name} catchId={c.id} levelCap={levelCap} size={64} grayscale={dead} />}
          {dead && <Skull className="absolute -top-1 -right-1 w-4 h-4 text-red-400" />}
        </div>
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-text-primary capitalize truncate">{c.nickname || formatName(speciesName)}</p>
          {c.nickname && <p className="text-[11px] text-text-muted capitalize -mt-0.5">{formatName(speciesName)}</p>}
          <p className="text-xs text-text-secondary">
            {player && <span style={{ color: player.color }}>{player.name}</span>}
            {synced && meta?.level !== undefined && <span> · Lv. {meta.level}</span>}
            {dead && <span className="text-red-400"> · dead{c.died_route ? ` (${c.died_route})` : ''}</span>}
          </p>
          {species && <div className="flex gap-1">{getPokemonTypes(species, generation).map((t) => <TypeBadge key={t} type={t} size="sm" />)}</div>}
        </div>
      </div>

      {synced && meta ? (
        <>
          {meta.ability && (
            <p className="text-[11px] text-text-secondary flex items-center gap-1">
              Ability
              <AbilityLink data={ability} versionGroups={versionGroups} generation={generation} className="px-1 -mx-0.5 font-semibold text-text-primary underline decoration-dotted decoration-text-muted underline-offset-2">
                {abilityLabel(meta.ability)}
              </AbilityLink>
            </p>
          )}
          {meta.nature && <NatureLine nature={meta.nature} />}
          {meta.stats && <StatBars stats={meta.stats} nature={meta.nature} ivs={meta.ivs} evs={meta.evs} top={statTop} />}
        </>
      ) : (
        <p className="text-[11px] text-text-muted">
          Not read from the game yet. Its ability, nature and stats show up here once {player ? player.name : 'its player'} links it on the Live Game page.
        </p>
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

      {synced && meta?.syncedAt && (
        <p className="text-[10px] text-text-muted flex items-center gap-1"><Radio className="w-3 h-3" /> Read from the game {ago(meta.syncedAt)}</p>
      )}
    </div>
  )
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
    return runRoutes(activeRun).find((r) => r.id === link.route_id)?.name ?? formatName(link.route_id)
  }, [link, activeRun])
  // One bar scale for the whole link, so the Pokémon compare at a glance
  const statTop = useMemo(() => Math.max(1, ...members.flatMap((c) => {
    const s = activeRun?.ruleset.catchMeta?.[c.id]?.stats
    return s ? STAT_KEYS.map((k) => s[k]) : []
  })), [members, activeRun])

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
            <Member c={c} player={players.find((p) => p.id === c.player_id)} statTop={statTop} />
          </div>
        ))}
      </div>
      </div>
    </Modal>
  )
}
