import { useState, useMemo, useCallback, createContext, useContext, memo } from 'react'
import { useSessionState } from '../hooks/useSessionState'
import { useUpdatedTypeChart } from '../hooks/useMoveGeneration'
import { useCatchMeta, gameSpeciesOf } from '../hooks/useCatchEvolution'
import { useCatchStrength, coverageCount, type CatchStrength } from '../hooks/useCatchStrength'
import { Plus, X, Link2, AlertTriangle, PauseCircle, TrendingUp, Swords } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'

import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { Tabs, TabContent } from '../components/ui/Tabs'
import { PokemonSprite } from '../components/pokemon/PokemonSprite'
import { TypeBadge } from '../components/pokemon/TypeBadge'
import { useAppStore } from '../store/appStore'
import { useApi } from '../lib/useApi'
import { useResolvedPokemon } from '../api/pokeapi'
import type { ResolvedPokemon } from '../api/pokeapi'
import { formatPokemonName } from '../utils/cn'
import { getTypeMatchups, getTypesForGeneration } from '../data/typeColors'
import { getGameById, liveSupported } from '../data/games'
import { TrainerImage } from '../components/pokemon/TrainerImage'
import { SoulLinkModal } from '../components/pokemon/SoulLinkModal'
import { ShowdownExportModal } from '../components/pokemon/ShowdownExportModal'
import { TypeComboReportView } from '../components/pokemon/TypeComboReport'
import { typeComboReport, type TypeComboReport, type PartyMemberTypes } from '../utils/typeCombos'
import type { GymLeader } from '../data/games'
import type { Catch, Player, SoulLink, PartySlot, BattleRecord, SavedParty, PartySnapshot } from '../types'

// Rating thresholds based on net-weak type count (weaknesses.length after netting)
const RATING_THRESHOLDS: [number, string, string][] = [
  [1,        'Excellent',          'bg-green-500/20 text-green-400 border-green-500/30'],
  [2,        'Relatively Superior','bg-teal-500/20 text-teal-400 border-teal-500/30'],
  [3,        'Above Average',      'bg-sky-500/20 text-sky-400 border-sky-500/30'],
  [4,        'Decent',             'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'],
  [Infinity, 'Below Average',      'bg-red-500/20 text-red-400 border-red-500/30'],
]

// Layout constants shared by every link grid on this page
const LABEL_W = 96   // px — player name column
const COL_W   = 120  // px — each soul link column
const GAP     = 10   // px — gap between columns
const CARD_H  = 150  // px — slot card height

// Normal/Flying Pokémon are treated as Flying primary for type-overlap purposes.
// Uses generation-correct types of the caught form so e.g. Granbull counts as Normal in Gen 1-5.
function effectivePrimaryType(r: ResolvedPokemon | undefined): string | null {
  if (!r) return null
  const [primary = null, secondary = null] = r.baseTypes
  if (primary === 'normal' && secondary === 'flying') return 'flying'
  return primary
}

// ── Shared page data ──────────────────────────────────────────────────────────
// Everything the page's sub-components need to look up a catch or its resolved
// Pokémon data. Computed once in PartyTracker instead of each card running its
// own chain of PokéAPI queries.

interface PartyData {
  catchById: Map<string, Catch>
  /** Keyed by catch ID (each catch can have its own evolution stop) */
  resolved: Map<string, ResolvedPokemon>
  /** As they'd be at the level cap (see useResolvedPokemon's projectGame): used for scores and suggestions */
  projected: Map<string, ResolvedPokemon>
  resolvedLoaded: boolean
  players: Player[]
  generation: number
  /** Keyed by catch ID: stat score and offensive coverage */
  strength: Map<string, CatchStrength>
  /** Pokémon data and moves have all loaded */
  strengthLoaded: boolean
  /** The types coverage bitmasks refer to, in bit order */
  coverTypes: string[]
  /** Level the stat scores are worked out at */
  scoreLevel: number
}

const PartyDataContext = createContext<PartyData | null>(null)

/** Opens a soul link's pop-up (its Pokémon's stats, moves, ability and nature) */
const OpenLinkContext = createContext<(link: SoulLink) => void>(() => {})

function usePartyData(): PartyData {
  const ctx = useContext(PartyDataContext)
  if (!ctx) throw new Error('usePartyData must be used inside PartyTracker')
  return ctx
}

// ── Slot card ─────────────────────────────────────────────────────────────────

type CardTone = 'party' | 'new' | 'existing'

const SlotCard = memo(function SlotCard({ link, catch_, resolved, projectedFrom, tone, onRemove, removeTitle }: {
  link: SoulLink
  catch_?: Catch
  resolved?: ResolvedPokemon
  /** Shown as its level-cap evolution: what it is in the game */
  projectedFrom?: string
  tone: CardTone
  onRemove?: (catchId: string) => void
  removeTitle?: string
}) {
  const openLink = useContext(OpenLinkContext)
  const evoStop = useCatchMeta(catch_?.id)?.evoStop

  if (!catch_) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-elevated/20 flex items-center justify-center" style={{ height: CARD_H }}>
        <span className="text-text-muted text-xs opacity-30">—</span>
      </div>
    )
  }

  const displayId = resolved?.display.id ?? catch_.pokemon_id
  const displayName = resolved?.display.name ?? catch_.pokemon_name
  const types = resolved?.displayTypes ?? []

  const toneClass =
    tone === 'party' ? 'border-accent-teal/30 pt-4'
    : tone === 'new' ? 'border-accent-teal/50 pt-3'
    : 'border-border opacity-60 pt-3'

  return (
    <div
      onClick={() => openLink(link)}
      title="Moves, ability, nature and stats"
      className={`relative rounded-lg border bg-card px-2 pb-2 flex flex-col items-center gap-1 cursor-pointer hover:opacity-75 transition-opacity overflow-hidden ${toneClass}`}
      style={{ height: CARD_H }}
    >
      {onRemove && (
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(catch_.id) }}
          className="absolute top-1 right-1 p-0.5 rounded text-text-muted hover:text-red-400 hover:bg-elevated transition-colors"
          title={removeTitle}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      {evoStop && (
        <span className="absolute top-1 left-1" title={`Stopped evolving at ${formatPokemonName(evoStop)}`}>
          <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
        </span>
      )}
      {projectedFrom && !evoStop && (
        <span className="absolute top-1 left-1" title={`${projectedFrom} in your game; counted as its evolution at the level cap`}>
          <TrendingUp className="w-3.5 h-3.5 text-accent-teal" />
        </span>
      )}
      <PokemonSprite
        pokemonId={displayId}
        pokemonName={displayName}
        size={56}
        grayscale={catch_.status !== 'alive'}
      />
      <div className="text-center w-full flex flex-col items-center gap-0.5">
        <p className="text-xs font-medium text-text-primary truncate capitalize w-full">
          {formatPokemonName(displayName)}
        </p>
        {/* Fixed-height type area — always 2 rows tall so all cards match */}
        <div className="flex justify-center gap-0.5 flex-wrap" style={{ minHeight: 38, alignContent: 'flex-start' }}>
          {types.length > 0 && (
            <div className="flex gap-0.5 flex-wrap mt-0.5 justify-center">
              {types.map((t) => <TypeBadge key={t} type={t} size="sm" />)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
})

// ── Link grid (soul links as columns, players as rows) ────────────────────────

interface GridRow {
  key: string
  name: string
  color: string
  sub?: React.ReactNode
  catchFor: (link: SoulLink) => Catch | undefined
}

function LinkGrid({ links, rows, toneFor, onRemove, removeTitle, mutedHeader, projectedView }: {
  links: SoulLink[]
  rows: GridRow[]
  toneFor: (link: SoulLink) => CardTone
  onRemove?: (catchId: string) => void
  removeTitle?: string
  mutedHeader?: (link: SoulLink) => boolean
  /** Show Pokémon as they'd be at the level cap (suggestions) */
  projectedView?: boolean
}) {
  const { resolved: actual, projected } = usePartyData()
  const resolved = projectedView ? projected : actual
  return (
    <>
      {/* Soul link column headers — spacer matches the player label width exactly */}
      <div className="flex mb-2" style={{ gap: GAP }}>
        <div style={{ width: LABEL_W, flexShrink: 0 }} />
        {links.map((link) => {
          const muted = mutedHeader?.(link) ?? false
          return (
            <div key={link.id} style={{ width: COL_W, flexShrink: 0 }} className="flex items-center justify-center px-1">
              {link.nickname
                ? <span className={`text-xs font-semibold text-center leading-snug ${muted ? 'text-text-muted' : 'text-text-primary'}`}>"{link.nickname}"</span>
                : <Link2 className={`w-3.5 h-3.5 ${muted ? 'text-text-muted' : 'text-accent-teal'}`} />}
            </div>
          )
        })}
      </div>

      {/* One row per player */}
      <div className="flex flex-col" style={{ gap: GAP }}>
        {rows.map((row) => (
          <div key={row.key} className="flex items-center" style={{ gap: GAP }}>
            <div style={{ width: LABEL_W, flexShrink: 0 }} className="flex flex-col gap-1 pr-2">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                <span className="text-sm font-semibold truncate" style={{ color: row.color }}>{row.name}</span>
              </div>
              {row.sub}
            </div>
            {links.map((link) => {
              const c = row.catchFor(link)
              return (
                <div key={link.id} style={{ width: COL_W, flexShrink: 0 }}>
                  <SlotCard
                    link={link}
                    catch_={c}
                    resolved={c?.pokemon_id ? resolved.get(c.id) : undefined}
                    projectedFrom={projectedView && c?.pokemon_id && projected.get(c.id)?.display.id !== actual.get(c.id)?.display.id
                      ? formatPokemonName(actual.get(c.id)?.display.name ?? '') : undefined}
                    tone={toneFor(link)}
                    onRemove={onRemove}
                    removeTitle={removeTitle}
                  />
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
}

// Rows for the given players, with each link's member found by player id
function playerRows(players: Player[], catchById: Map<string, Catch>, sub?: (p: Player) => React.ReactNode): GridRow[] {
  return players.map((p) => ({
    key: p.id,
    name: p.name,
    color: p.color,
    sub: sub?.(p),
    catchFor: (link) => {
      const cid = link.catch_ids.find((id) => catchById.get(id)?.player_id === p.id)
      return cid ? catchById.get(cid) : undefined
    },
  }))
}

// ── Soul link pair picker modal ───────────────────────────────────────────────

function SoulLinkPicker({ onClose, runId, available, onAdded }: {
  onClose: () => void
  runId: string
  available: SoulLink[]
  onAdded: (link: SoulLink) => void
}) {
  const { catchById, resolved, players } = usePartyData()
  const { soulLinks, partySlots, activeRun, levelCap, refreshParty } = useAppStore(useShallow((s) => ({
    soulLinks: s.soulLinks, partySlots: s.partySlots, activeRun: s.activeRun, levelCap: s.levelCap, refreshParty: s.refreshParty,
  })))
  const api = useApi()

  const maxTypeLimit = activeRun?.ruleset.maxSharedTypeCount ?? 0
  const perTeamLimit = activeRun?.ruleset.maxSameTeamTypeCount ?? 0

  const typeOfCatch = (cid: string) => {
    const c = catchById.get(cid)
    return c?.pokemon_id ? effectivePrimaryType(resolved.get(c.id)) : null
  }

  const { partyTypeCounts, playerTypeCounts } = useMemo(() => {
    const team = new Map<string, number>()
    const perPlayer = new Map<string, Map<string, number>>()
    for (const ps of partySlots) {
      const c = catchById.get(ps.catch_id)
      const type = typeOfCatch(ps.catch_id)
      if (!c || !type) continue
      team.set(type, (team.get(type) ?? 0) + 1)
      if (!perPlayer.has(c.player_id)) perPlayer.set(c.player_id, new Map())
      const counts = perPlayer.get(c.player_id)!
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }
    return { partyTypeCounts: team, playerTypeCounts: perPlayer }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partySlots, catchById, resolved])

  // Returns a violation message, or null if the link can safely be added
  function wouldViolate(link: SoulLink): string | null {
    if (maxTypeLimit) {
      const counts = new Map(partyTypeCounts)
      for (const cid of link.catch_ids) {
        const type = typeOfCatch(cid)
        if (!type) continue
        const newCount = (counts.get(type) ?? 0) + 1
        if (newCount > maxTypeLimit) return `${type} (team-wide)`
        counts.set(type, newCount)
      }
    }
    if (perTeamLimit) {
      const perPlayer = new Map<string, Map<string, number>>(
        [...playerTypeCounts.entries()].map(([pid, m]) => [pid, new Map(m)])
      )
      for (const cid of link.catch_ids) {
        const c = catchById.get(cid)
        const type = typeOfCatch(cid)
        if (!c || !type) continue
        if (!perPlayer.has(c.player_id)) perPlayer.set(c.player_id, new Map())
        const counts = perPlayer.get(c.player_id)!
        const newCount = (counts.get(type) ?? 0) + 1
        if (newCount > perTeamLimit) return `${type} (per-team)`
        counts.set(type, newCount)
      }
    }
    return null
  }

  async function handleSelect(link: SoulLink) {
    onAdded(link)    // optimistic update fires immediately
    onClose()        // modal closes immediately
    await api.party.addSoulLink(runId, link.catch_ids[0])
    refreshParty()   // reconcile after API completes
  }

  const isSolo = players.length === 1

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={isSolo ? 'Add Pokémon to Party' : 'Add Soul Link to Party'} size="md">
      <div className="space-y-2 max-h-80 overflow-y-auto">
        {available.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-6">
            {soulLinks.filter((sl) => sl.status === 'active').length === 0
              ? (isSolo ? 'No Pokémon caught yet' : 'No active soul links yet — catch Pokémon on routes first')
              : (isSolo ? 'All caught Pokémon are already in party' : 'All active soul links are already in party')}
          </p>
        ) : (
          available.map((link) => {
            const linkedCatches = link.catch_ids
              .map((cid) => catchById.get(cid))
              .filter(Boolean) as Catch[]
            const violation = wouldViolate(link)
            const blocked = violation !== null

            return (
              <button
                key={link.id}
                onClick={() => !blocked && handleSelect(link)}
                disabled={blocked}
                title={blocked ? `Exceeds ${maxTypeLimit}-${violation} type limit` : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded border transition-colors text-left ${
                  blocked
                    ? 'bg-input/50 border-border opacity-50 cursor-not-allowed'
                    : 'bg-input border-border hover:border-border-light'
                }`}
              >
                <Link2 className={`w-3.5 h-3.5 shrink-0 ${blocked ? 'text-text-muted' : 'text-accent-teal'}`} />
                <div className="flex flex-col gap-1 flex-1 min-w-0">
                  {link.nickname && (
                    <span className="text-[11px] font-semibold text-text-primary">"{link.nickname}"</span>
                  )}
                  <div className="flex items-center gap-3 flex-wrap">
                    {linkedCatches.map((c, idx) => {
                      const p = players.find((pl) => pl.id === c.player_id)
                      const r = c.pokemon_id ? resolved.get(c.id) : undefined
                      const name = r?.display.name ?? c.pokemon_name
                      return (
                        <div key={c.id} className="flex items-center gap-1.5">
                          {idx > 0 && <span className="text-text-muted text-xs">↔</span>}
                          <PokemonSprite pokemonId={r?.display.id ?? c.pokemon_id} pokemonName={name} size={32} />
                          <div>
                            <span className="text-xs font-medium text-text-primary capitalize">{formatPokemonName(name)}</span>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-text-muted">Lv. {levelCap ?? 5}</span>
                              {p && (
                                <span className="text-[10px]" style={{ color: p.color }}>{p.name}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
                {blocked && (
                  <span className="text-[10px] text-red-400 shrink-0">
                    {violation} limit
                  </span>
                )}
              </button>
            )
          })
        )}
      </div>
    </Modal>
  )
}

// ── Party link table ──────────────────────────────────────────────────────────

function PartyLinkTable({ inPartyLinks, partySlots, onRemove }: {
  inPartyLinks: SoulLink[]
  partySlots: PartySlot[]
  onRemove: (catchId: string) => void
}) {
  const { catchById, strength, players, resolved, generation, strengthLoaded } = usePartyData()
  const updatedChart = useUpdatedTypeChart()

  // Type combinations to watch for, per player, from the party as it is
  const typeReports = useMemo(() => {
    const out = new Map<string, TypeComboReport>()
    if (!strengthLoaded) return out
    const ids = partySlots.map((ps) => ps.catch_id)
    for (const p of players) {
      const mons = partyMemberTypes(ids, p.id, catchById, resolved, strength)
      if (mons.length) out.set(p.id, typeComboReport(mons, generation, updatedChart))
    }
    return out
  }, [partySlots, players, catchById, resolved, strength, generation, updatedChart, strengthLoaded])

  // Order links by the earliest slot number across all players
  const orderedLinks = useMemo(() => {
    const slotByCatch = new Map(partySlots.map((ps) => [ps.catch_id, ps.slot]))
    const minSlot = (link: SoulLink) => Math.min(...link.catch_ids.map((cid) => slotByCatch.get(cid) ?? 99))
    return [...inPartyLinks].sort((a, b) => minSlot(a) - minSlot(b))
  }, [inPartyLinks, partySlots])

  // Average stat score (evolved form at the level cap) per player
  const avgScoreByPlayer = useMemo(() => {
    const sums = new Map<string, { total: number; n: number }>()
    for (const ps of partySlots) {
      const c = catchById.get(ps.catch_id)
      const st = c?.pokemon_id ? strength.get(c.id) : undefined
      if (!c || !st) continue
      const acc = sums.get(c.player_id) ?? { total: 0, n: 0 }
      acc.total += st.score
      acc.n += 1
      sums.set(c.player_id, acc)
    }
    return new Map([...sums].map(([pid, { total, n }]) => [pid, Math.round(total / n)]))
  }, [partySlots, catchById, strength])

  const rows = useMemo(() => playerRows(players, catchById, (p) => {
    const avg = avgScoreByPlayer.get(p.id) ?? 0
    return avg > 0
      ? <span className="text-xs font-semibold text-text-primary leading-none pl-4" title="Average stat score, as they would be at the level cap: see the Suggestions tab">avg {avg.toLocaleString()}</span>
      : null
  }), [players, catchById, avgScoreByPlayer])

  if (orderedLinks.length === 0) return null

  return (
    <Card>
      <CardContent className="pt-4 pb-3 px-4 overflow-x-auto">
        <LinkGrid
          links={orderedLinks}
          rows={rows}
          toneFor={() => 'party'}
          onRemove={onRemove}
          removeTitle={players.length === 1 ? 'Remove from party' : 'Remove soul link from party'}
        />
        <TypeReports players={players} reports={typeReports} />
      </CardContent>
    </Card>
  )
}

// ── Type overlap warning ──────────────────────────────────────────────────────

function TypeOverlapWarning({ partySlots, limit, perTeamLimit }: {
  partySlots: PartySlot[]
  limit: number
  perTeamLimit: number
}) {
  const { catchById, resolved, players } = usePartyData()

  const { crossTeamViolations, perTeamViolations } = useMemo(() => {
    const teamCounts = new Map<string, number>()
    const playerCounts = new Map<string, Map<string, number>>()
    for (const ps of partySlots) {
      const c = catchById.get(ps.catch_id)
      const type = c?.pokemon_id ? effectivePrimaryType(resolved.get(c.id)) : null
      if (!type) continue
      teamCounts.set(type, (teamCounts.get(type) ?? 0) + 1)
      if (!playerCounts.has(ps.player_id)) playerCounts.set(ps.player_id, new Map())
      const counts = playerCounts.get(ps.player_id)!
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }

    const cross = !limit ? [] : [...teamCounts.entries()]
      .filter(([, count]) => count > limit)
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count)

    const perTeam: { playerName: string; type: string; count: number }[] = []
    if (perTeamLimit) {
      for (const player of players) {
        playerCounts.get(player.id)?.forEach((count, type) => {
          if (count > perTeamLimit) perTeam.push({ playerName: player.name, type, count })
        })
      }
      perTeam.sort((a, b) => b.count - a.count)
    }
    return { crossTeamViolations: cross, perTeamViolations: perTeam }
  }, [partySlots, catchById, resolved, players, limit, perTeamLimit])

  if (crossTeamViolations.length === 0 && perTeamViolations.length === 0) return null

  return (
    <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
      <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
      <div className="space-y-1">
        {crossTeamViolations.length > 0 && (
          <div>
            <p className="text-xs font-medium text-red-400">Cross-team type limit exceeded (max {limit})</p>
            <p className="text-xs text-text-muted">
              {crossTeamViolations.map((v) => `${v.type} ×${v.count}`).join(', ')}
            </p>
          </div>
        )}
        {perTeamViolations.length > 0 && (
          <div>
            <p className="text-xs font-medium text-red-400">Per-team type limit exceeded (max {perTeamLimit})</p>
            <p className="text-xs text-text-muted">
              {perTeamViolations.map((v) => `${v.playerName}: ${v.type} ×${v.count}`).join(', ')}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Combo search ──────────────────────────────────────────────────────────────

interface LinkMember {
  playerId: string
  pokemonId: number | null
  /** Stat score (see useCatchStrength) */
  score?: number
  type: string | null
  /** Types its moves hit super-effectively, as a bitmask */
  cover: number
}
interface ComboScore {
  total: number
  avg: number
  weighted: number
  worstWeighted: number
  /** Types hit super-effectively by the player whose party covers the fewest */
  worstCover: number
  /** Ranks by worstCover, then by weighted score */
  coverKey: number
}
interface Combo extends ComboScore { additions: SoulLink[]; combined: SoulLink[] }
interface RatedCombo extends Combo {
  worstNet: number
  playerNets: Map<string, number>
  /** Per player: how many types their party hits super-effectively, and which it doesn't */
  playerCover: Map<string, { count: number; missing: string[] }>
  /** Per player: type combinations their party can't hit super-effectively, that hit it all super-effectively, and both */
  playerTypeReports: Map<string, TypeComboReport>
}

// Upper bound on how many combinations we evaluate. Above this the candidate
// pool is trimmed to the strongest links (by total stat score), which keeps the page
// responsive in long runs with many links.
const MAX_COMBOS = 40_000

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return Math.round(r)
}

function comboCount(n: number, slotsLeft: number, allSizes: boolean): number {
  const maxK = Math.min(slotsLeft, n)
  if (!allSizes) return binom(n, maxK)
  let total = 0
  for (let k = 1; k <= maxK; k++) total += binom(n, k)
  return total
}

// Keeps the best `n` items for one metric without storing every combination
function pushTop(top: Combo[], combo: Combo, key: keyof ComboScore, n = 3) {
  if (top.length === n && combo[key] <= top[n - 1][key]) return
  top.push(combo)
  top.sort((a, b) => b[key] - a[key])
  if (top.length > n) top.pop()
}

function searchCombos(params: {
  available: SoulLink[]
  inParty: SoulLink[]
  members: Map<string, LinkMember[]>
  maxShared: number
  maxSameTeam: number
}): { totals: Combo[]; weighted: Combo[]; worst: Combo[]; coverage: Combo[]; poolSize: number; pruned: boolean } {
  const { available, inParty, members, maxShared, maxSameTeam } = params
  const empty = { totals: [], weighted: [], worst: [], coverage: [], poolSize: 0, pruned: false }
  const slotsLeft = Math.max(0, 6 - inParty.length)
  if (slotsLeft === 0 || available.length === 0) return empty
  const hasLimit = maxShared > 0 || maxSameTeam > 0

  const linkTotal = (l: SoulLink) => (members.get(l.id) ?? []).reduce((s, m) => s + (m.score ?? 0), 0)

  // ── Candidate pool ──
  let pool = available
  let pruned = false
  if (comboCount(available.length, slotsLeft, hasLimit) > MAX_COMBOS) {
    let n = available.length
    while (n > slotsLeft && comboCount(n, slotsLeft, hasLimit) > MAX_COMBOS) n--
    const ranked = [...available].sort((a, b) => linkTotal(b) - linkTotal(a))
    if (!hasLimit) {
      pool = ranked.slice(0, n)
    } else {
      // Keep the strongest links, but reserve room for type variety so the
      // type limits still have valid options to choose from.
      const signature = (l: SoulLink) => (members.get(l.id) ?? []).map((m) => m.type ?? '?').sort().join('/')
      const picked = new Set<SoulLink>(ranked.slice(0, Math.ceil((n * 2) / 3)))
      const seen = new Set([...picked].map(signature))
      for (const l of ranked) {
        if (picked.size >= n) break
        if (!picked.has(l) && !seen.has(signature(l))) { picked.add(l); seen.add(signature(l)) }
      }
      for (const l of ranked) {
        if (picked.size >= n) break
        picked.add(l)
      }
      pool = ranked.filter((l) => picked.has(l))
    }
    pruned = true
  }

  // ── Incremental state (starts from the links already in the party) ──
  const teamCounts = new Map<string, number>()
  const playerTypeCounts = new Map<string, Map<string, number>>()
  const playerBst = new Map<string, { sum: number; n: number }>()
  // Per player: how many of their Pokémon hit each type super-effectively, and how many types that covers
  const playerHits = new Map<string, Int16Array>()
  const playerCovered = new Map<string, number>()
  let total = 0
  let count = 0

  function cover(m: LinkMember, delta: 1 | -1) {
    if (!m.cover) return
    let hits = playerHits.get(m.playerId)
    if (!hits) { hits = new Int16Array(32); playerHits.set(m.playerId, hits) }
    let covered = playerCovered.get(m.playerId) ?? 0
    for (let bits = m.cover; bits; bits &= bits - 1) {
      const t = 31 - Math.clz32(bits & -bits)
      if (delta === 1 && hits[t]++ === 0) covered++
      else if (delta === -1 && --hits[t] === 0) covered--
    }
    playerCovered.set(m.playerId, covered)
  }

  // Returns false (and changes nothing) if adding `link` would break a type limit
  function add(link: SoulLink): boolean {
    const ms = members.get(link.id) ?? []
    if (hasLimit) {
      const teamDelta = new Map<string, number>()
      const playerDelta = new Map<string, Map<string, number>>()
      for (const m of ms) {
        if (!m.pokemonId || !m.type) continue
        const t = (teamCounts.get(m.type) ?? 0) + (teamDelta.get(m.type) ?? 0) + 1
        if (maxShared && t > maxShared) return false
        teamDelta.set(m.type, (teamDelta.get(m.type) ?? 0) + 1)
        const pd = playerDelta.get(m.playerId) ?? new Map<string, number>()
        const p = (playerTypeCounts.get(m.playerId)?.get(m.type) ?? 0) + (pd.get(m.type) ?? 0) + 1
        if (maxSameTeam && p > maxSameTeam) return false
        pd.set(m.type, (pd.get(m.type) ?? 0) + 1)
        playerDelta.set(m.playerId, pd)
      }
    }
    for (const m of ms) {
      if (m.pokemonId && m.type) {
        teamCounts.set(m.type, (teamCounts.get(m.type) ?? 0) + 1)
        const pc = playerTypeCounts.get(m.playerId) ?? new Map<string, number>()
        pc.set(m.type, (pc.get(m.type) ?? 0) + 1)
        playerTypeCounts.set(m.playerId, pc)
      }
      if (m.score !== undefined) {
        total += m.score
        count += 1
        const pb = playerBst.get(m.playerId) ?? { sum: 0, n: 0 }
        pb.sum += m.score
        pb.n += 1
        playerBst.set(m.playerId, pb)
      }
      cover(m, 1)
    }
    return true
  }

  function remove(link: SoulLink) {
    for (const m of members.get(link.id) ?? []) {
      if (m.pokemonId && m.type) {
        teamCounts.set(m.type, teamCounts.get(m.type)! - 1)
        const pc = playerTypeCounts.get(m.playerId)!
        pc.set(m.type, pc.get(m.type)! - 1)
      }
      if (m.score !== undefined) {
        total -= m.score
        count -= 1
        const pb = playerBst.get(m.playerId)!
        pb.sum -= m.score
        pb.n -= 1
      }
      cover(m, -1)
    }
  }

  for (const l of inParty) {
    // The current party already breaks a limit — no addition can be valid
    if (!add(l)) return empty
  }

  const totals: Combo[] = []
  const weighted: Combo[] = []
  const worst: Combo[] = []
  const coverage: Combo[] = []
  const additions: SoulLink[] = []
  const maxK = Math.min(slotsLeft, pool.length)

  function record() {
    const avg = count > 0 ? Math.round(total / count) : 0
    const linkCount = inParty.length + additions.length
    // Weighted score: avg stat score is the primary driver (85%), with a small bonus for fuller teams (15%).
    const w = Math.round(avg * (0.85 + 0.15 * (linkCount / 6)))
    // Worst-player weighted score: maximize the weakest link
    let min = Infinity
    let minCover = Infinity
    for (const [pid, { sum, n }] of playerBst) {
      if (n === 0) continue
      min = Math.min(min, Math.round((sum / n) * Math.sqrt(n / 6)))
      minCover = Math.min(minCover, playerCovered.get(pid) ?? 0)
    }
    const worstCover = minCover === Infinity ? 0 : minCover
    const combo: Combo = {
      additions: [...additions],
      combined: [...inParty, ...additions],
      total, avg, weighted: w, worstWeighted: min === Infinity ? 0 : min,
      worstCover, coverKey: worstCover * 1_000_000 + w,
    }
    pushTop(totals, combo, 'total')
    pushTop(weighted, combo, 'weighted')
    pushTop(worst, combo, 'worstWeighted')
    pushTop(coverage, combo, 'coverKey')
  }

  function recurse(start: number) {
    // Without type limits only full-size additions are considered (matches the
    // original behaviour); with limits every valid size is a candidate.
    if (additions.length > 0 && (hasLimit || additions.length === maxK)) record()
    if (additions.length === maxK) return
    for (let i = start; i <= pool.length - (hasLimit ? 1 : maxK - additions.length); i++) {
      // Branches that break a limit can be skipped whole: adding more never fixes them
      if (!add(pool[i])) continue
      additions.push(pool[i])
      recurse(i + 1)
      additions.pop()
      remove(pool[i])
    }
  }
  recurse(0)

  return { totals, weighted, worst, coverage, poolSize: pool.length, pruned }
}

// ── Best combos section ───────────────────────────────────────────────────────

type SortKey = 'total' | 'weighted' | 'worst' | 'coverage'
const SORTS: [SortKey, string, string][] = [
  ['total', 'Total stat score', 'The most stat score in the party overall.'],
  ['weighted', 'Weighted average', 'The best average stat score per Pokémon, with a small bonus for a fuller party.'],
  ['worst', 'Weakest player', 'Lifts the player whose Pokémon are weakest, so no one is left behind.'],
  ['coverage', 'Type coverage', 'The most types hit super-effectively by the player with the fewest, then by weighted score.'],
]

/** One player's party Pokémon (from these catches) as types and move types, for the type combination report */
function partyMemberTypes(
  catchIds: string[], playerId: string, catchById: Map<string, Catch>,
  resolved: Map<string, ResolvedPokemon>, strength: Map<string, CatchStrength>,
): PartyMemberTypes[] {
  return catchIds.flatMap((cid) => {
    const c = catchById.get(cid)
    const r = c?.player_id === playerId && c.pokemon_id && c.status === 'alive' ? resolved.get(cid) : undefined
    return r ? [{ types: r.displayTypes, moveTypes: strength.get(cid)?.moveTypes ?? [] }] : []
  })
}

/** The type combination report for each player's half of a party */
function TypeReports({ players, reports }: { players: Player[]; reports: Map<string, TypeComboReport> }) {
  const shown = players.filter((p) => reports.has(p.id))
  if (!shown.length) return null
  return (
    <div className="mt-3 pt-3 border-t border-border space-y-3">
      {shown.map((p) => <TypeComboReportView key={p.id} report={reports.get(p.id)!} player={players.length > 1 ? p.name : undefined} />)}
    </div>
  )
}

function BestCombosSection({ activeLinks, inPartyLinks, runId, onAdded, maxSharedTypeCount, maxSameTeamTypeCount }: {
  activeLinks: SoulLink[]
  inPartyLinks: SoulLink[]
  runId: string
  onAdded: () => void
  maxSharedTypeCount: number
  maxSameTeamTypeCount: number
}) {
  // Pokémon as they'd be at the level cap, so one waiting in the box isn't scored as its first stage
  const { catchById, projected: resolved, players, generation, strength, strengthLoaded, coverTypes, scoreLevel } = usePartyData()
  const updatedChart = useUpdatedTypeChart()
  const [applying, setApplying] = useState(false)
  const optimisticAddLink = useAppStore((s) => s.optimisticAddLink)
  const canSync = useAppStore((s) => liveSupported(s.activeRun))
  const api = useApi()

  // Links not yet in party — candidates to add
  const availableLinks = useMemo(() => {
    const inParty = new Set(inPartyLinks.map((l) => l.id))
    return activeLinks.filter((sl) => !inParty.has(sl.id))
  }, [activeLinks, inPartyLinks])

  // link id → its members with stat score, coverage and effective primary type
  const members = useMemo(() => {
    const map = new Map<string, LinkMember[]>()
    for (const link of activeLinks) {
      map.set(link.id, link.catch_ids.flatMap((cid) => {
        const c = catchById.get(cid)
        if (!c) return []
        const r = c.pokemon_id ? resolved.get(c.id) : undefined
        const st = c.pokemon_id ? strength.get(c.id) : undefined
        return [{ playerId: c.player_id, pokemonId: c.pokemon_id ?? null, score: st?.score, cover: st?.coverage ?? 0, type: effectivePrimaryType(r) }]
      }))
    }
    return map
  }, [activeLinks, catchById, resolved, strength])

  const allLoaded = strengthLoaded && [...members.values()].flat().every((m) => !m.pokemonId || m.score !== undefined)
  // How many of the Pokémon considered were read from the game (real stats and moves)
  const fromGame = useMemo(() => {
    const ids = activeLinks.flatMap((l) => l.catch_ids).filter((id) => catchById.get(id)?.pokemon_id)
    return { n: ids.filter((id) => strength.get(id)?.fromGame).length, of: ids.length }
  }, [activeLinks, catchById, strength])

  const search = useMemo(() => {
    if (!allLoaded) return null
    return searchCombos({
      available: availableLinks,
      inParty: inPartyLinks,
      members,
      maxShared: maxSharedTypeCount,
      maxSameTeam: maxSameTeamTypeCount,
    })
  }, [allLoaded, availableLinks, inPartyLinks, members, maxSharedTypeCount, maxSameTeamTypeCount])

  // Type-matchup rating is only computed for the handful of combos we display
  const attackTypeList = useMemo(() => getTypesForGeneration(generation), [generation])
  const rate = useCallback((combo: Combo): RatedCombo => {
    const playerNets = new Map<string, number>()
    for (const player of players) {
      const matchups = combo.combined
        .flatMap((l) => l.catch_ids)
        .map((cid) => catchById.get(cid))
        .filter((c): c is Catch => c?.player_id === player.id && !!c.pokemon_id)
        .map((c) => resolved.get(c.id))
        .filter((r): r is ResolvedPokemon => !!r)
        // Full defensive matchups use base form types — good enough for coverage analysis
        .map((r) => getTypeMatchups(r.baseTypes, generation, updatedChart))
      if (matchups.length === 0) continue
      let netWeakCount = 0
      for (const atkType of attackTypeList) {
        let weak = 0, res = 0
        for (const m of matchups) {
          const mult = m[atkType] ?? 1
          if (mult > 1) weak++
          else if (mult < 1) res++
        }
        if (weak - res > 0) netWeakCount++
      }
      playerNets.set(player.id, netWeakCount)
    }
    const nets = [...playerNets.values()]
    const playerCover = new Map<string, { count: number; missing: string[] }>()
    for (const player of players) {
      let mask = 0
      for (const cid of combo.combined.flatMap((l) => l.catch_ids)) {
        if (catchById.get(cid)?.player_id === player.id) mask |= strength.get(cid)?.coverage ?? 0
      }
      playerCover.set(player.id, { count: coverageCount(mask), missing: coverTypes.filter((_, i) => !(mask & (1 << i))) })
    }
    const playerTypeReports = new Map<string, TypeComboReport>()
    for (const player of players) {
      const mons = partyMemberTypes(combo.combined.flatMap((l) => l.catch_ids), player.id, catchById, resolved, strength)
      if (mons.length) playerTypeReports.set(player.id, typeComboReport(mons, generation, updatedChart))
    }
    return { ...combo, worstNet: nets.length > 0 ? Math.max(...nets) : 0, playerNets, playerCover, playerTypeReports }
  }, [players, catchById, resolved, generation, updatedChart, attackTypeList, strength, coverTypes])

  const [sortPref, setSort] = useSessionState<SortKey>('party_suggest_sort', 'total')
  const sort: SortKey = sortPref === 'worst' && players.length < 2 ? 'total' : sortPref
  const shown = useMemo(() => {
    const list = search ? { total: search.totals, weighted: search.weighted, worst: search.worst, coverage: search.coverage }[sort] : []
    return list.map(rate)
  }, [search, sort, rate])

  const hasTypeLimit = maxSharedTypeCount > 0 || maxSameTeamTypeCount > 0
  if (availableLinks.length === 0) return null

  const linkAvgBst = (link: SoulLink) => {
    const scores = (members.get(link.id) ?? []).map((m) => m.score).filter((v): v is number => v !== undefined)
    return scores.length > 0 ? scores.reduce((s, x) => s + x, 0) / scores.length : 0
  }

  function renderComboRow(combo: RatedCombo, rank: number) {
    const { additions, combined, playerNets, playerCover } = combo
    const addedIds = new Set(additions.map((a) => a.id))
    const sortedCombined = [...combined].sort((a, b) => linkAvgBst(b) - linkAvgBst(a))
    // Every measure, the one sorted by first and highlighted
    const measures: [SortKey, string, string][] = [
      ['total', 'Total score', String(combo.total)],
      ['weighted', 'Weighted', `${combo.weighted}`],
      ...(players.length > 1 ? [['worst', 'Weakest player', String(combo.worstWeighted)] as [SortKey, string, string]] : []),
      ['coverage', players.length > 1 ? 'Worst coverage' : 'Coverage', `${combo.worstCover}/${coverTypes.length}`],
    ]
    measures.sort((a, b) => (a[0] === sort ? -1 : b[0] === sort ? 1 : 0))

    return (
      <div key={rank} className="p-3 rounded-lg bg-elevated border border-border">
        {/* Header: rank + scores + player ratings + Add button */}
        <div className="flex items-start justify-between mb-3 gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-text-muted">#{rank + 1}</span>
            {measures.map(([key, label, value]) => (
              <span key={key} data-measure={key} className={key === sort ? 'text-xs font-medium text-text-primary' : 'text-[10px] text-text-muted'}>
                {label}: {value}
              </span>
            ))}
            <span className="text-[10px] text-text-muted">avg {combo.avg} · +{additions.length} link{additions.length !== 1 ? 's' : ''}</span>
            {players.map((p) => {
              const n = playerNets.get(p.id) ?? 0
              const [,, cls] = RATING_THRESHOLDS.find(([max]) => n <= max)!
              const cov = playerCover.get(p.id)
              const covCls = !cov ? '' : cov.count >= coverTypes.length - 2 ? 'text-green-400 border-green-500/30 bg-green-500/10'
                : cov.count >= coverTypes.length / 2 ? 'text-sky-400 border-sky-500/30 bg-sky-500/10'
                : 'text-orange-400 border-orange-500/30 bg-orange-500/10'
              return (
                <span key={p.id} className="inline-flex items-center gap-1">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${cls}`}>
                    {p.name}: {n} weakness{n !== 1 ? 'es' : ''}
                  </span>
                  {cov && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${covCls}`}
                      title={cov.missing.length ? `No super-effective move against: ${cov.missing.join(', ')}` : 'Hits every type super-effectively'}
                    >
                      hits {cov.count}/{coverTypes.length}
                    </span>
                  )}
                </span>
              )
            })}
          </div>
          <button
            onClick={() => applyCombo(additions)}
            disabled={applying}
            className="text-xs px-3 py-1.5 rounded bg-accent-teal text-white hover:bg-teal-500 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            title="Add suggested links to party"
          >
            Add
          </button>
        </div>

        {/* Table: soul links as columns, players as rows */}
        <div className="overflow-x-auto">
          <LinkGrid
            links={sortedCombined}
            rows={playerRows(players, catchById)}
            toneFor={(link) => (addedIds.has(link.id) ? 'new' : 'existing')}
            mutedHeader={(link) => !addedIds.has(link.id)}
            projectedView
          />
        </div>
        <TypeReports players={players} reports={combo.playerTypeReports} />
      </div>
    )
  }

  async function applyCombo(additions: SoulLink[]) {
    setApplying(true)
    try {
      // Apply optimistic updates immediately so the UI reflects changes before network calls complete
      for (const link of additions) optimisticAddLink(link)
      // Sequential on purpose: each add picks the next free slot, so running them
      // in parallel let two links grab the same slot and one silently failed.
      for (const link of additions) await api.party.addSoulLink(runId, link.catch_ids[0])
      onAdded()
    } finally {
      setApplying(false)
    }
  }

  const loadingOrEmpty = (empty: boolean) =>
    !allLoaded ? (
      <p className="text-xs text-text-muted">Loading Pokémon data...</p>
    ) : empty ? (
      <p className="text-xs text-text-muted">
        {hasTypeLimit ? 'No valid additions found with the current type limit.' : 'Not enough available links to suggest additions.'}
      </p>
    ) : null

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-text-muted leading-relaxed">
        <b className="text-text-secondary">Stat score</b>: HP, Defense, Sp. Def, Speed and the attacking stat its moves use, at Lv. {scoreLevel}
        {' '}as the species it would be by then: evolved from what it is now, unless it was stopped from evolving (here, or in the game
        {' '}past its evolution level). One already past Lv. {scoreLevel} counts at its real level. <b className="text-text-secondary">Hits</b>: how many types a player's party has a super-effective move against.
        {' '}{fromGame.n > 0
          ? `${fromGame.n} of ${fromGame.of} Pokémon were read from the game, so they use their real IVs, EVs, nature and moves; the rest assume typical IVs and their latest level-up moves.`
          : canSync
            ? 'Pokémon read from the game on the Live Game page use their real IVs, EVs, nature and moves; until then, typical IVs and their latest level-up moves are assumed.'
            : 'Typical IVs and their latest level-up moves are assumed.'}
      </p>
      {search?.pruned && (
        <p className="text-[11px] text-text-muted">
          You have {availableLinks.length} available links — suggestions consider your strongest {search.poolSize} to stay fast.
        </p>
      )}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <CardTitle>
              {inPartyLinks.length > 0 ? `Best Additions for Your ${inPartyLinks.length}-Link Party` : 'Suggested Parties'}
            </CardTitle>
            <label className="flex items-center gap-2 text-xs text-text-secondary">
              Sort by
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="h-7 rounded-md border border-border bg-elevated px-2 text-xs text-text-primary"
                aria-label="Sort suggestions by"
              >
                {SORTS.filter(([k]) => k !== 'worst' || players.length > 1).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
          </div>
          <p className="text-[11px] text-text-muted mt-1">{SORTS.find(([k]) => k === sort)![2]}</p>
        </CardHeader>
        <CardContent>
          {loadingOrEmpty(shown.length === 0) ?? (
            <div className="space-y-2">
              {shown.map((combo, rank) => renderComboRow(combo, rank))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ── Shared party snapshot renderer ───────────────────────────────────────────

function PartySnapshotRows({ snapshot }: { snapshot: PartySnapshot[] }) {
  const { catchById, players } = usePartyData()
  const soulLinks = useAppStore((s) => s.soulLinks)

  // Find soul links represented in this snapshot (any status — may be broken/dead after the fact)
  const snapshotLinks = useMemo(() => {
    const slotByCatch = new Map<string, number>()
    for (const ps of snapshot) for (const s of ps.slots) slotByCatch.set(s.catch_id, s.slot)
    const minSlot = (link: SoulLink) => Math.min(99, ...link.catch_ids.map((cid) => slotByCatch.get(cid) ?? 99))
    return soulLinks
      .filter((sl) => sl.catch_ids.some((cid) => slotByCatch.has(cid)))
      .sort((a, b) => minSlot(a) - minSlot(b))
  }, [snapshot, soulLinks])

  const rows = useMemo<GridRow[]>(() => snapshot.map((ps) => {
    const player = players.find((p) => p.id === ps.player_id)
    const inSnapshot = new Set(ps.slots.map((s) => s.catch_id))
    return {
      key: ps.player_id,
      name: player?.name ?? '?',
      color: player?.color ?? '#888',
      catchFor: (link) => {
        const cid = link.catch_ids.find((id) => inSnapshot.has(id))
        return cid ? catchById.get(cid) : undefined
      },
    }
  }), [snapshot, players, catchById])

  return (
    <div className="overflow-x-auto mt-2">
      <LinkGrid links={snapshotLinks} rows={rows} toneFor={() => 'new'} />
    </div>
  )
}

// Loads a saved / battle snapshot as the current party (alive members only)
function useLoadSnapshot(runId: string, onLoaded: () => void) {
  const { catchById } = usePartyData()
  const optimisticSetParty = useAppStore((s) => s.optimisticSetParty)
  const api = useApi()
  return async (snapshot: PartySnapshot[]) => {
    const slots = snapshot.flatMap((ps) =>
      ps.slots
        .filter(({ catch_id }) => catchById.get(catch_id)?.status === 'alive')
        .map(({ slot, catch_id }) => ({ player_id: ps.player_id, slot, catch_id }))
    )
    optimisticSetParty(slots)
    // One atomic replace instead of clearing each player then setting each slot
    await api.party.replaceAll(runId, slots)
    onLoaded()
  }
}

// ── Past Battle Parties ───────────────────────────────────────────────────────

function PastBattlePartiesSection({ battleRecords, runId, gymLeaders, onLoaded }: {
  battleRecords: BattleRecord[]
  runId: string
  gymLeaders: GymLeader[]
  onLoaded: () => void
}) {
  const [loading, setLoading] = useState<string | null>(null)
  const loadSnapshot = useLoadSnapshot(runId, onLoaded)

  const groups = useMemo(() => {
    const snapshotKey = (battle: BattleRecord) => battle.party_snapshot
      .map((ps) => `${ps.player_id}:${[...ps.slots].sort((a, b) => a.slot - b.slot).map((s) => s.catch_id).join(',')}`)
      .sort()
      .join('|')
    const out: { key: string; battles: BattleRecord[] }[] = []
    const seen = new Map<string, number>()
    for (const battle of battleRecords) {
      if (battle.outcome !== 'victory') continue
      const key = snapshotKey(battle)
      if (seen.has(key)) {
        out[seen.get(key)!].battles.push(battle)
      } else {
        seen.set(key, out.length)
        out.push({ key, battles: [battle] })
      }
    }
    return out.reverse()
  }, [battleRecords])

  if (groups.length === 0) return null

  async function loadParty(battle: BattleRecord) {
    setLoading(battle.id)
    try {
      await loadSnapshot(battle.party_snapshot)
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="space-y-3">
      {groups.map(({ key, battles }) => {
        const rep = battles[0]
        return (
          <div key={key} className="p-3 rounded-lg bg-elevated border border-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <TrainerImage imageUrl={gymLeaders.find((g) => g.name === rep.gym_leader_name)?.imageUrl} name={rep.gym_leader_name} size={32} />
                <p className="text-xs font-semibold text-text-primary">
                  {battles.map((b) => `${b.gym_leader_name} (Lv.${b.level_cap})`).join(', ')}
                </p>
              </div>
              <button
                onClick={() => loadParty(rep)}
                disabled={loading === rep.id}
                className="text-xs px-3 py-1.5 rounded bg-accent-teal text-white hover:bg-teal-500 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {loading === rep.id ? '…' : 'Load'}
              </button>
            </div>
            <PartySnapshotRows snapshot={rep.party_snapshot} />
          </div>
        )
      })}
    </div>
  )
}

// ── Saved Parties ─────────────────────────────────────────────────────────────

function SavedPartiesSection({ savedParties, runId, onLoaded, onDeleted }: {
  savedParties: SavedParty[]
  runId: string
  onLoaded: () => void
  onDeleted: () => void
}) {
  const [loading, setLoading] = useState<string | null>(null)
  const api = useApi()
  const loadSnapshot = useLoadSnapshot(runId, onLoaded)

  if (savedParties.length === 0) return null

  async function loadParty(sp: SavedParty) {
    setLoading(sp.id)
    try {
      await loadSnapshot(sp.party_snapshot)
    } finally {
      setLoading(null)
    }
  }

  async function deleteParty(id: string) {
    await api.savedParties.delete(id)
    onDeleted()
  }

  return (
    <div className="space-y-3">
      {savedParties.map((sp) => (
        <div key={sp.id} className="p-3 rounded-lg bg-elevated border border-border">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-text-primary truncate">{sp.name}</p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => loadParty(sp)}
                disabled={loading === sp.id}
                className="text-xs px-3 py-1.5 rounded bg-accent-teal text-white hover:bg-teal-500 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {loading === sp.id ? '…' : 'Load'}
              </button>
              <button
                onClick={() => deleteParty(sp.id)}
                disabled={loading === sp.id}
                className="text-xs px-2 py-1 rounded border border-border text-text-muted hover:text-red-400 hover:border-red-700/50 transition-colors disabled:opacity-40"
              >
                Delete
              </button>
            </div>
          </div>
          <PartySnapshotRows snapshot={sp.party_snapshot} />
        </div>
      ))}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

const PARTY_TABS = [
  { id: 'party',       label: 'Party' },
  { id: 'suggestions', label: 'Suggestions' },
  { id: 'saved',       label: 'Saved' },
  { id: 'battles',     label: 'Battles' },
]

export function PartyTracker() {
  // Select only what this page uses so unrelated store updates (notes, other
  // pages' UI state, …) don't re-render the whole party screen.
  const {
    activeRun, players, catches, partySlots, soulLinks, levelCap, battleRecords, savedParties,
    refreshSavedParties, refreshParty, optimisticAddLink, optimisticRemoveLink, optimisticClearParty,
  } = useAppStore(useShallow((s) => ({
    activeRun: s.activeRun, players: s.players, catches: s.catches, partySlots: s.partySlots,
    soulLinks: s.soulLinks, levelCap: s.levelCap, battleRecords: s.battleRecords, savedParties: s.savedParties,
    refreshSavedParties: s.refreshSavedParties, refreshParty: s.refreshParty,
    optimisticAddLink: s.optimisticAddLink, optimisticRemoveLink: s.optimisticRemoveLink,
    optimisticClearParty: s.optimisticClearParty,
  })))
  const [shownLinkId, setShownLinkId] = useState<string | null>(null)
  const shownLink = soulLinks.find((l) => l.id === shownLinkId) ?? null
  const setShownLink = useCallback((l: SoulLink | null) => setShownLinkId(l?.id ?? null), [])
  const api = useApi()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  const [showdownOpen, setShowdownOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [activeTab, setActiveTab] = useSessionState('party_tab', 'party')

  const generation = activeRun?.generation ?? 6
  const guaranteedLevel = activeRun?.ruleset.guaranteedEvolutionLevel ?? null
  const catchMeta = activeRun?.ruleset.catchMeta

  const catchById = useMemo(() => new Map(catches.map((c) => [c.id, c])), [catches])

  const { activeLinks, inPartyLinks, availableLinks } = useMemo(() => {
    const inParty = new Set(partySlots.map((ps) => ps.catch_id))
    const active = soulLinks.filter((sl) => sl.status === 'active')
    const isIn = (sl: SoulLink) => sl.catch_ids.some((cid) => inParty.has(cid))
    return {
      activeLinks: active,
      inPartyLinks: active.filter(isIn),
      availableLinks: active.filter((sl) => !isIn(sl)),
    }
  }, [soulLinks, partySlots])

  // Every Pokémon the page can show: active links, the current party, and
  // anything in a saved / battle snapshot.
  const pageCatches = useMemo(() => {
    const ids = new Set<string>()
    for (const l of activeLinks) l.catch_ids.forEach((id) => ids.add(id))
    for (const ps of partySlots) ids.add(ps.catch_id)
    for (const b of battleRecords) b.party_snapshot.forEach((ps) => ps.slots.forEach((s) => ids.add(s.catch_id)))
    for (const sp of savedParties) sp.party_snapshot.forEach((ps) => ps.slots.forEach((s) => ids.add(s.catch_id)))
    return [...ids].map((id) => catchById.get(id)).filter((c): c is Catch => !!c)
  }, [activeLinks, partySlots, battleRecords, savedParties, catchById])
  const resolveEntries = useMemo(
    () => pageCatches.map((c) => {
      const meta = catchMeta?.[c.id]
      return { key: c.id, id: c.pokemon_id, name: c.pokemon_name, evoStop: meta?.evoStop, gameSpecies: gameSpeciesOf(meta), gameLevel: meta?.level }
    }),
    [pageCatches, catchMeta],
  )

  // As they are (the species in the game once read from it), for the party as it stands
  const { map: resolved, allLoaded: actualLoaded } = useResolvedPokemon(resolveEntries, { levelCap, guaranteedLevel, generation })
  // As they'd be at the level cap, for scores and suggestions: a Pokémon waiting in the
  // box still counts as its evolution unless it was stopped from evolving
  const { map: projected, allLoaded: projectedLoaded } = useResolvedPokemon(resolveEntries, { levelCap, guaranteedLevel, generation, projectGame: true })
  const resolvedLoaded = actualLoaded && projectedLoaded
  const { strength, movesLoaded, types: coverTypes, scoreLevel } = useCatchStrength(pageCatches, projected, {
    catchMeta, levelCap, gameId: activeRun?.game ?? '', generation,
  })

  const partyData = useMemo<PartyData>(
    () => ({ catchById, resolved, projected, resolvedLoaded, players, generation, strength, strengthLoaded: resolvedLoaded && movesLoaded, coverTypes, scoreLevel }),
    [catchById, resolved, projected, resolvedLoaded, players, generation, strength, movesLoaded, coverTypes, scoreLevel],
  )

  const runId = activeRun?.id
  const handleRemove = useCallback((catchId: string) => {
    if (!runId) return
    optimisticRemoveLink(catchId)
    api.party.removeSoulLink(runId, catchId).then(() => refreshParty())
  }, [runId, api, optimisticRemoveLink, refreshParty])

  if (!activeRun) return <div className="p-6 text-text-muted">No active run</div>

  function handleAdded() {
    refreshParty()
  }

  async function handleSaveParty() {
    const name = saveName.trim()
    if (!name || partySlots.length === 0) return
    const snapshot = players.map((p) => ({
      player_id: p.id,
      slots: partySlots
        .filter((ps) => ps.player_id === p.id)
        .map((ps) => ({ slot: ps.slot, catch_id: ps.catch_id })),
    })).filter((ps) => ps.slots.length > 0)
    await api.savedParties.create({ run_id: activeRun!.id, name, party_snapshot: snapshot })
    setSaveName('')
    setSaveModalOpen(false)
    await refreshSavedParties()
  }

  function handleClearParty() {
    optimisticClearParty()
    api.party.replaceAll(activeRun!.id, []).then(() => refreshParty())
  }

  const inPartyCount = inPartyLinks.length
  const availableCount = availableLinks.length
  const hasVictories = battleRecords.some((b) => b.outcome === 'victory')

  return (
    <PartyDataContext.Provider value={partyData}>
    <OpenLinkContext.Provider value={setShownLink}>
    <div className="flex flex-col">
      <Tabs tabs={PARTY_TABS} value={activeTab} onValueChange={setActiveTab}>

        {/* ── Party tab ── */}
        <TabContent value="party" className="p-4">
          <div className="space-y-4">
              <div className="flex items-center gap-3 flex-wrap">
                <Button onClick={() => setPickerOpen(true)} disabled={availableCount === 0} className="bg-accent-teal hover:bg-teal-500 focus:ring-accent-teal text-white">
                  <Plus className="w-4 h-4" /> {players.length === 1 ? 'Add Pokémon' : 'Add Soul Link'}
                </Button>
                <span className="text-xs text-text-muted">
                  {players.length === 1
                    ? `${inPartyCount} Pokémon in party`
                    : `${inPartyCount} soul link${inPartyCount !== 1 ? 's' : ''} in party`}
                  {availableCount > 0 && ` · ${availableCount} available`}
                </span>
                <div className="ml-auto flex items-center gap-2">
                  {saveModalOpen ? (
                    <>
                      <input
                        autoFocus
                        value={saveName}
                        onChange={(e) => setSaveName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveParty(); if (e.key === 'Escape') setSaveModalOpen(false) }}
                        placeholder="Party name…"
                        className="text-xs bg-elevated border border-border rounded px-2 py-1 text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-light w-36"
                      />
                      <button
                        onClick={handleSaveParty}
                        disabled={!saveName.trim() || partySlots.length === 0}
                        className="text-xs px-3 py-1.5 rounded bg-accent-teal text-white hover:bg-teal-500 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Save
                      </button>
                      <button onClick={() => setSaveModalOpen(false)} className="text-text-muted hover:text-text-secondary">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => setShowdownOpen(true)}
                        disabled={partySlots.length === 0 && (players.length < 2 || activeLinks.length === 0)}
                        title="Your party, or each pair of players' Pokémon for 2v2, as Pokémon Showdown teams"
                        className="text-xs px-2 py-1 rounded border border-border text-text-secondary hover:text-text-primary hover:border-border-light transition-colors disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                      >
                        <Swords className="w-3.5 h-3.5" /> Export to Showdown
                      </button>
                      <button
                        onClick={handleClearParty}
                        disabled={partySlots.length === 0}
                        className="text-xs px-2 py-1 rounded border border-border text-text-muted hover:text-red-400 hover:border-red-700/50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Clear Party
                      </button>
                      <button
                        onClick={() => setSaveModalOpen(true)}
                        disabled={partySlots.length === 0}
                        className="text-xs px-3 py-1.5 rounded bg-accent-teal text-white hover:bg-teal-500 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Save Party
                      </button>
                    </>
                  )}
                </div>
              </div>

              {((activeRun.ruleset.maxSharedTypeCount ?? 0) > 0 || (activeRun.ruleset.maxSameTeamTypeCount ?? 0) > 0) && partySlots.length > 0 && (
                <TypeOverlapWarning
                  partySlots={partySlots}
                  limit={activeRun.ruleset.maxSharedTypeCount ?? 0}
                  perTeamLimit={activeRun.ruleset.maxSameTeamTypeCount ?? 0}
                />
              )}

              <PartyLinkTable
                inPartyLinks={inPartyLinks}
                partySlots={partySlots}
                onRemove={handleRemove}
              />
          </div>
        </TabContent>

        {/* ── Suggestions tab ── */}
        <TabContent value="suggestions" className="p-4 space-y-3">
          {activeLinks.length === 0 ? (
            <p className="text-sm text-text-muted">{players.length === 1 ? 'No Pokémon in party yet.' : 'No active soul links yet.'}</p>
          ) : (
            <BestCombosSection
              activeLinks={activeLinks}
              inPartyLinks={inPartyLinks}
              runId={activeRun.id}
              onAdded={handleAdded}
              maxSharedTypeCount={activeRun.ruleset.maxSharedTypeCount ?? 0}
              maxSameTeamTypeCount={activeRun.ruleset.maxSameTeamTypeCount ?? 0}
            />
          )}
        </TabContent>

        {/* ── Saved tab ── */}
        <TabContent value="saved" className="p-4">
          {savedParties.length === 0 ? (
            <p className="text-sm text-text-muted">No saved parties yet. Build a party and use Save Party.</p>
          ) : (
            <SavedPartiesSection
              savedParties={savedParties}
              runId={activeRun.id}
              onLoaded={handleAdded}
              onDeleted={refreshSavedParties}
            />
          )}
        </TabContent>

        {/* ── Battles tab ── */}
        <TabContent value="battles" className="p-4">
          {!hasVictories ? (
            <p className="text-sm text-text-muted">No completed battles yet.</p>
          ) : (
            <PastBattlePartiesSection
              battleRecords={battleRecords}
              runId={activeRun.id}
              gymLeaders={getGameById(activeRun.game)?.gymLeaders ?? []}
              onLoaded={handleAdded}
            />
          )}
        </TabContent>

      </Tabs>

      {/* Only mounted while open, so its type-limit maths doesn't run on every render */}
      {pickerOpen && (
        <SoulLinkPicker
          onClose={() => setPickerOpen(false)}
          runId={activeRun.id}
          available={availableLinks}
          onAdded={optimisticAddLink}
        />
      )}
      <SoulLinkModal link={shownLink} onClose={() => setShownLink(null)} />
      {showdownOpen && (
        <ShowdownExportModal
          open
          onClose={() => setShowdownOpen(false)}
          players={players}
          partySlots={partySlots}
          links={[...inPartyLinks, ...availableLinks]}
          catchById={partyData.catchById}
          resolved={partyData.resolved}
          generation={partyData.generation}
        />
      )}
    </div>
    </OpenLinkContext.Provider>
    </PartyDataContext.Provider>
  )
}
