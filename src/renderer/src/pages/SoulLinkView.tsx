import { useState, useMemo, useRef } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Link2, Disc, Skull, CheckCircle, X, Pencil, Check, Search, PauseCircle, BarChart3, LayoutGrid, Rows3, Radio } from 'lucide-react'
import { SoulLinkModal, SoulLinkMember, linkStatTop } from '../components/pokemon/SoulLinkModal'
import { motion } from 'framer-motion'
import { Card, CardContent } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { EvolvedCatchSprite } from '../components/pokemon/EvolvedCatchSprite'
import { EditPokemonModal } from '../components/pokemon/EditPokemonModal'
import { useAppStore } from '../store/appStore'
import { useShallow } from 'zustand/react/shallow'
import { useApi } from '../lib/useApi'
import { getGameById, liveSupported } from '../data/games'
import { fetchSpecies, fetchPokemon } from '../api/pokeapi'
import { resolveCatchEvolution } from '../utils/evolutionUtils'
import { useCatchEvolution, gameSpeciesOf } from '../hooks/useCatchEvolution'
import type { SoulLink, Catch, Player } from '../types'

type FilterMode = 'all' | 'active' | 'broken'

const SYNC_HOW = 'To sync one, put it in its player\'s party while the Live Game page is connected. After that it stays up to date whenever it\'s in the party.'

/** Whether a link's Pokémon have been read from the game (Live Game) */
function SyncChip({ catches, players, catchMeta }: { catches: Catch[]; players: Player[]; catchMeta: Record<string, { syncedAt?: string }> | undefined }) {
  const pending = catches.filter((c) => !catchMeta?.[c.id]?.syncedAt)
  const synced = catches.length - pending.length
  const who = (c: Catch) => `${players.find((p) => p.id === c.player_id)?.name ?? '?'}'s ${c.nickname || (c.pokemon_name ?? '?').replace(/-/g, ' ')}`
  const [label, cls] = pending.length === 0
    ? ['Synced with the game', 'text-accent-teal border-accent-teal/30 bg-accent-teal/10']
    : synced === 0
      ? ['Not synced with the game', 'text-text-muted border-border']
      : [`${synced} of ${catches.length} synced`, 'text-amber-400 border-amber-500/30 bg-amber-500/10']
  const title = pending.length === 0
    ? 'Moves, ability, nature and stats have been read from the game for every Pokémon in this link.'
    : `Not read from the game yet: ${pending.map(who).join(', ')}. ${SYNC_HOW}`
  return (
    <span title={title} className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border ${cls}`}>
      <Radio className="w-3 h-3" /> {label}
    </span>
  )
}
/** Full cards with stats and moves, or the small sprites */
type ViewMode = 'cards' | 'compact'
const VIEW_KEY = 'soulLinks.view'

function LinkedPokemonMiniCard({ c, player, levelCap, onEdit, onOpen }: {
  c: Catch
  player: Player | undefined
  levelCap: number | null
  onEdit?: () => void
  onOpen: () => void
}) {
  const isDead = c.status === 'dead'
  const randomized = useAppStore((s) => s.activeRun?.ruleset.randomized ?? false)
  const moves = useAppStore((s) => s.activeRun?.ruleset.catchMeta?.[c.id]?.moves)
  const { displayName, evoStop } = useCatchEvolution({ pokemonId: c.pokemon_id, pokemonName: c.pokemon_name, catchId: c.id, levelCap })

  return (
    <div
      className={`group relative flex flex-col items-center gap-1 p-2 rounded-lg border w-[7rem] ${
        isDead ? 'border-red-800/40 bg-red-900/10' : 'border-border bg-elevated'
      }`}
      style={player ? { borderLeftColor: player.color, borderLeftWidth: 2 } : undefined}
    >
      {onEdit && (
        <button
          onClick={(e) => { e.stopPropagation(); onEdit() }}
          className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded hover:bg-card text-text-muted hover:text-text-primary"
          title="Edit Pokémon (species, evolution stop, moves)"
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}
      <div
        className="relative cursor-pointer transition-opacity hover:opacity-75"
        onClick={onOpen}
        title="Moves, ability, nature and stats"
      >
        <EvolvedCatchSprite
          pokemonId={c.pokemon_id}
          pokemonName={c.pokemon_name}
          catchId={c.id}
          levelCap={levelCap}
          size={48}
          grayscale={isDead}
        />
        {isDead && (
          <Skull className="absolute -top-1 -right-1 w-3.5 h-3.5 text-red-400" />
        )}
        {!isDead && evoStop && (
          <span className="absolute -top-1 -right-1" title={`Stopped evolving at ${evoStop.replace(/-/g, ' ')}`}>
            <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
          </span>
        )}
      </div>
      <div className="text-center w-full">
        <p className="text-xs font-medium text-text-primary capitalize">
          {displayName ?? 'Unknown'}
        </p>
        {player && (
          <span className="text-[10px] px-1 rounded" style={{ color: player.color }}>
            {player.name}
          </span>
        )}
        {randomized && onEdit && (
          <button
            onClick={(e) => { e.stopPropagation(); onEdit() }}
            title={moves?.length ? moves.map((m) => m.replace(/-/g, ' ')).join(', ') : 'Add the moves this Pokémon has'}
            className="block mx-auto text-[10px] text-text-muted hover:text-accent-teal transition-colors"
          >
            {moves?.length ? `${moves.length} move${moves.length === 1 ? '' : 's'}` : '+ moves'}
          </button>
        )}
      </div>
    </div>
  )
}

function LinkRow({ link, catches, players, routeName, levelCap, view, onMarkDeath, onRefresh, onEdit }: {
  link: SoulLink
  catches: Catch[]
  players: Player[]
  routeName: string
  levelCap: number | null
  view: ViewMode
  onMarkDeath?: () => void
  onRefresh: () => void
  onEdit: (c: Catch) => void
}) {
  const linkedCatches = link.catch_ids
    .map((cid) => catches.find((c) => c.id === cid))
    .filter(Boolean) as Catch[]
  const isBroken = link.status === 'broken'
  const [editingNick, setEditingNick] = useState(false)
  const [nickValue, setNickValue] = useState(link.nickname ?? '')
  const [showDetails, setShowDetails] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const catchMeta = useAppStore((s) => s.activeRun?.ruleset.catchMeta)
  const canSync = useAppStore((s) => liveSupported(s.activeRun))
  const statTop = useMemo(() => linkStatTop(linkedCatches, catchMeta), [linkedCatches, catchMeta])

  const api = useApi()

  async function saveNickname() {
    const trimmed = nickValue.trim()
    await api.soulLinks.update(link.id, { nickname: trimmed || null })
    for (const c of linkedCatches) {
      await api.catches.update(c.id, { nickname: trimmed || null })
    }
    setEditingNick(false)
    onRefresh()
  }

  return (
    <motion.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}>
      <Card className={isBroken ? 'border-red-800/50' : 'border-border'}>
        <CardContent className="py-3">
          {/* Header */}
          <div className="flex items-center gap-2 mb-3">
            {players.length === 1
              ? <Disc className={`w-3.5 h-3.5 ${isBroken ? 'text-red-400' : 'text-accent-teal'}`} />
              : <Link2 className={`w-3.5 h-3.5 ${isBroken ? 'text-red-400' : 'text-accent-teal'}`} />}
            <span className="text-xs font-medium text-text-secondary capitalize">{routeName}</span>
            {isBroken ? (
              <Badge variant="danger">{players.length === 1 ? 'Lost' : 'Broken'}</Badge>
            ) : (
              <Badge variant="success">Active</Badge>
            )}
            {!isBroken && canSync && <SyncChip catches={linkedCatches.filter((c) => c.status === 'alive')} players={players} catchMeta={catchMeta} />}
            {view === 'compact' && (
              <button
                onClick={() => setShowDetails(true)}
                className="ml-auto flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-border text-text-secondary hover:text-text-primary hover:bg-elevated transition-colors"
                title="Moves, ability, nature and stats"
              >
                <BarChart3 className="w-3 h-3" /> Details
              </button>
            )}
          </div>
          {view === 'compact' && <SoulLinkModal link={showDetails ? link : null} onClose={() => setShowDetails(false)} />}

          {/* Soul link nickname — editable, applies to the whole link */}
          <div className="mb-2">
            {editingNick ? (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <input
                  ref={inputRef}
                  autoFocus
                  value={nickValue}
                  onChange={(e) => setNickValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveNickname(); if (e.key === 'Escape') setEditingNick(false) }}
                  className="text-xs bg-elevated border border-accent-teal rounded px-2 py-0.5 text-text-primary focus:outline-none w-36"
                  placeholder="Soul link nickname…"
                />
                <button onClick={saveNickname} className="text-accent-teal"><Check className="w-3.5 h-3.5" /></button>
                <button onClick={() => setEditingNick(false)} className="text-text-muted hover:text-text-secondary"><X className="w-3.5 h-3.5" /></button>
              </div>
            ) : (
              <button
                onClick={() => { setNickValue(link.nickname ?? ''); setEditingNick(true) }}
                className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text-secondary transition-colors"
              >
                <Pencil className="w-2.5 h-2.5 shrink-0" />
                {link.nickname
                  ? <span className="font-semibold text-text-primary">"{link.nickname}"</span>
                  : <span>add nickname…</span>}
              </button>
            )}
          </div>

          {/* Pokémon cards side by side */}
          {view === 'cards' ? (
            <div className="grid gap-3 items-stretch" style={{ gridTemplateColumns: `repeat(${Math.max(1, linkedCatches.length)}, minmax(0, 1fr))` }}>
              {linkedCatches.map((c, idx) => (
                <div key={c.id} className="relative min-w-0">
                  {idx > 0 && <Link2 className={`absolute -left-[11px] top-8 w-3.5 h-3.5 ${isBroken ? 'text-red-400' : 'text-accent-teal'}`} />}
                  <SoulLinkMember c={c} player={players.find((p) => p.id === c.player_id)} statTop={statTop} onEdit={() => onEdit(c)} />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-3 flex-wrap">
              {linkedCatches.map((c, idx) => {
                const player = players.find((p) => p.id === c.player_id)
                return (
                  <div key={c.id} className="flex items-center gap-2">
                    {idx > 0 && (
                      <div className={isBroken ? 'text-red-400' : 'text-accent-teal'}>
                        <Link2 className="w-3 h-3" />
                      </div>
                    )}
                    <LinkedPokemonMiniCard c={c} player={player} levelCap={levelCap} onEdit={() => onEdit(c)} onOpen={() => setShowDetails(true)} />
                  </div>
                )
              })}
            </div>
          )}

          {/* Broken note */}
          {isBroken && (
            <p className="mt-2 w-full py-1.5 text-[11px] rounded border border-transparent text-red-400/70 flex items-center justify-center gap-1">
              <Skull className="w-2.5 h-2.5" />
              {players.length === 1 ? 'This Pokémon is unusable going forward.' : 'All Pokémon in this soul link are unusable going forward.'}
            </p>
          )}

          {/* Mark Death button for active links */}
          {!isBroken && onMarkDeath && (
            <button
              onClick={onMarkDeath}
              className="mt-2 w-full py-1.5 text-[11px] rounded border border-red-800/30 text-red-400/70 hover:bg-red-900/20 hover:text-red-300 transition-colors flex items-center justify-center gap-1"
            >
              <Skull className="w-2.5 h-2.5" /> Mark Death
            </button>
          )}
        </CardContent>
      </Card>
    </motion.div>
  )
}

// ── Mark Death Modal (route-only, link pre-selected) ──────────────────────────

interface DeathModalProps {
  link: SoulLink
  catches: Catch[]
  players: Player[]
  levelCap: number | null
  onConfirm: (catchId: string, route: string) => Promise<void>
  onClose: () => void
}

function DeathModal({ link, catches, players, levelCap, onConfirm, onClose }: DeathModalProps) {
  const [route, setRoute] = useState('')
  const [saving, setSaving] = useState(false)

  const members = link.catch_ids
    .map((cid) => catches.find((c) => c.id === cid))
    .filter(Boolean) as Catch[]

  async function handleConfirm() {
    if (!route.trim()) return
    setSaving(true)
    const aliveCatch = members.find((c) => c.status === 'alive')
    if (aliveCatch) await onConfirm(aliveCatch.id, route.trim())
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-lg w-full max-w-xs mx-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <p className="text-sm font-semibold text-text-primary">Mark Death</p>
          <button onClick={onClose} className="text-text-muted hover:text-text-primary">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 pb-4 space-y-3">
          {/* Show linked members */}
          <div className="flex items-center gap-2 justify-center py-1">
            {members.map((m, idx) => {
              const player = players.find((p) => p.id === m.player_id)
              return (
                <div key={m.id} className="flex items-center gap-1.5">
                  {idx > 0 && <Link2 className="w-3 h-3 text-text-muted" />}
                  <div className="flex flex-col items-center">
                    <EvolvedCatchSprite
                      pokemonId={m.pokemon_id}
                      pokemonName={m.pokemon_name}
                      catchId={m.id}
                      levelCap={levelCap}
                      size={32}
                    />
                    <span className="text-[9px] text-text-muted mt-0.5">
                      {m.nickname ?? m.pokemon_name ?? '?'}
                    </span>
                    {player && (
                      <span className="text-[9px]" style={{ color: player.color }}>{player.name}</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <input
            type="text"
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            placeholder="e.g. Route 4, Victory Road"
            autoFocus
            className="w-full text-xs bg-elevated border border-border rounded px-3 py-2 text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-light"
          />

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="flex-1 py-2 text-xs rounded border border-border text-text-secondary hover:bg-elevated transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirm}
              disabled={!route.trim() || saving}
              className="flex-1 py-2 text-xs rounded bg-red-900/60 border border-red-700/40 text-red-300 hover:bg-red-900/80 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving…' : 'Confirm Death'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main View ─────────────────────────────────────────────────────────────────

export function SoulLinkView() {
  const { activeRun, catches, soulLinks, players, levelCap, refreshSoulLinks, refreshParty, refreshCatches } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, catches: s.catches, soulLinks: s.soulLinks, players: s.players, levelCap: s.levelCap, refreshSoulLinks: s.refreshSoulLinks, refreshParty: s.refreshParty, refreshCatches: s.refreshCatches })))
  const guaranteedLevel = activeRun?.ruleset.guaranteedEvolutionLevel ?? null
  const catchMeta = activeRun?.ruleset.catchMeta
  const api = useApi()
  const [filter, setFilter] = useState<FilterMode>('active')
  const [searchQuery, setSearchQuery] = useState('')
  const [deathLink, setDeathLink] = useState<SoulLink | null>(null)
  const [editCatch, setEditCatch] = useState<Catch | null>(null)
  const [view, setViewState] = useState<ViewMode>(() => (localStorage.getItem(VIEW_KEY) === 'compact' ? 'compact' : 'cards'))
  const setView = (v: ViewMode) => { setViewState(v); localStorage.setItem(VIEW_KEY, v) }

  // ── Evolution resolution for search ──────────────────────────────────────────
  // Build a map of catch_id → evolved name at levelCap so search can match
  // either the base species or its current evolved form.

  const linkCatches = useMemo(() => {
    const ids = new Set(soulLinks.flatMap((l) => l.catch_ids))
    return catches.filter((c) => ids.has(c.id) && (c.pokemon_id ?? 0) > 0)
  }, [soulLinks, catches])

  const uniquePokemonIds = useMemo(
    () => [...new Set(linkCatches.map((c) => c.pokemon_id as number))],
    [linkCatches]
  )

  const speciesResults = useQueries({
    queries: uniquePokemonIds.map((id) => ({
      queryKey: ['pokemon-species', id],
      queryFn: () => fetchSpecies(id),
      staleTime: Infinity,
    })),
  })

  const chainUrls = useMemo(() => {
    const urls = new Set<string>()
    speciesResults.forEach((r) => { if (r.data?.evolution_chain?.url) urls.add(r.data.evolution_chain.url) })
    return [...urls]
  }, [speciesResults])

  const chainResults = useQueries({
    queries: chainUrls.map((url) => ({
      queryKey: ['evolution-chain', url],
      queryFn: async () => {
        const res = await fetch(url)
        if (!res.ok) throw new Error(`chain ${url}`)
        return res.json()
      },
      staleTime: Infinity,
    })),
  })

  const chainMap = useMemo(() => {
    const map = new Map<string, any>()
    chainUrls.forEach((url, i) => { if (chainResults[i]?.data) map.set(url, chainResults[i].data) })
    return map
  }, [chainUrls, chainResults])

  // Species of catches read from the game (they're shown as that)
  const gameSpeciesIds = useMemo(
    () => [...new Set(linkCatches.map((c) => gameSpeciesOf(catchMeta?.[c.id])).filter((id): id is number => !!id))],
    [linkCatches, catchMeta],
  )
  const gameSpeciesResults = useQueries({
    queries: gameSpeciesIds.map((id) => ({ queryKey: ['pokemon', id], queryFn: () => fetchPokemon(id), staleTime: Infinity })),
  })
  const gameSpeciesStamp = gameSpeciesResults.map((r) => r.dataUpdatedAt).join()

  // catch_id → evolved pokemon name (only set when different from base)
  const evolvedNameByCatchId = useMemo(() => {
    const map = new Map<string, string>()
    linkCatches.forEach((c) => {
      const game = gameSpeciesOf(catchMeta?.[c.id])
      if (!game) return
      const name = gameSpeciesResults[gameSpeciesIds.indexOf(game)]?.data?.name
      if (name && name !== c.pokemon_name) map.set(c.id, name)
    })
    if (levelCap === null && guaranteedLevel === null) return map
    linkCatches.forEach((c, _) => {
      if (gameSpeciesOf(catchMeta?.[c.id])) return
      if (!c.pokemon_name || !c.pokemon_id) return
      const idx = uniquePokemonIds.indexOf(c.pokemon_id)
      const species = speciesResults[idx]?.data
      const chainUrl = species?.evolution_chain?.url
      const chainData = chainUrl ? chainMap.get(chainUrl) : null
      if (!chainData) return
      const evolved = resolveCatchEvolution(chainData.chain, c.pokemon_name, { levelCap, guaranteedLevel, evoStop: catchMeta?.[c.id]?.evoStop })
      if (evolved && evolved !== c.pokemon_name) map.set(c.id, evolved)
    })
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkCatches, uniquePokemonIds, speciesResults, chainMap, levelCap, guaranteedLevel, catchMeta, gameSpeciesIds, gameSpeciesStamp])

  if (!activeRun) return <div className="p-6 text-text-muted">No active run</div>

  const gameInfo = getGameById(activeRun.game)

  const renamedEncounters = activeRun.ruleset.renamedEncounters ?? {}
  const addedEncounters = activeRun.ruleset.addedEncounters ?? []

  function getRouteName(routeId: string): string {
    if (renamedEncounters[routeId]) return renamedEncounters[routeId]
    const custom = addedEncounters.find((r) => r.id === routeId)
    if (custom) return custom.name
    return gameInfo?.routes.find((r) => r.id === routeId)?.name ?? routeId.replace(/-/g, ' ')
  }

  const active = soulLinks.filter((sl) => sl.status === 'active')
  const broken = soulLinks.filter((sl) => sl.status === 'broken')

  const filtered = (
    filter === 'all' ? soulLinks
    : filter === 'active' ? active
    : broken
  ).slice().sort((a, b) => {
    const routes = gameInfo?.routes ?? []
    const orderA = routes.find((r) => r.id === a.route_id)?.order ?? Infinity
    const orderB = routes.find((r) => r.id === b.route_id)?.order ?? Infinity
    return orderA - orderB
  }).filter((link) => {
    const q = searchQuery.toLowerCase()
    if (!q) return true
    if (getRouteName(link.route_id).toLowerCase().includes(q)) return true
    if ((link.nickname ?? '').toLowerCase().includes(q)) return true
    return link.catch_ids.some((cid) => {
      const c = catches.find((x) => x.id === cid)
      return (
        (c?.pokemon_name ?? '').toLowerCase().includes(q) ||
        (c?.nickname ?? '').toLowerCase().includes(q) ||
        (evolvedNameByCatchId.get(cid) ?? '').toLowerCase().includes(q)
      )
    })
  })

  const stats = { total: soulLinks.length, active: active.length, broken: broken.length }
  // Alive Pokémon in active links, and how many have been read from the game
  const activeMembers = active.flatMap((l) => l.catch_ids).map((id) => catches.find((c) => c.id === id)).filter((c): c is Catch => c?.status === 'alive')
  const syncedCount = activeMembers.filter((c) => catchMeta?.[c.id]?.syncedAt).length

  async function handleMarkDeath(catchId: string, route: string) {
    await api.catches.kill(catchId, route)
    await Promise.all([refreshCatches(), refreshSoulLinks(), refreshParty()])
    setDeathLink(null)
  }

  return (
    <div className="p-4 space-y-4">
      {/* Stats */}
      <div className="flex gap-3 flex-wrap">
        <div className="bg-card border border-border rounded-lg px-4 py-2 flex items-center gap-2">
          {players.length === 1
            ? <Disc className="w-4 h-4 text-accent-teal" />
            : <Link2 className="w-4 h-4 text-accent-teal" />}
          <span className="text-sm font-medium text-text-primary">{stats.total}</span>
          <span className="text-xs text-text-muted">{players.length === 1 ? 'Total Caught' : 'Total Links'}</span>
        </div>
        <div className="bg-card border border-border rounded-lg px-4 py-2 flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-green-400" />
          <span className="text-sm font-medium text-text-primary">{stats.active}</span>
          <span className="text-xs text-text-muted">Active</span>
        </div>
        <div className="bg-card border border-border rounded-lg px-4 py-2 flex items-center gap-2">
          <Skull className="w-4 h-4 text-red-400" />
          <span className="text-sm font-medium text-text-primary">{stats.broken}</span>
          <span className="text-xs text-text-muted">{players.length === 1 ? 'Lost' : 'Broken'}</span>
        </div>
        {activeMembers.length > 0 && liveSupported(activeRun) && (
          <div
            className="bg-card border border-border rounded-lg px-4 py-2 flex items-center gap-2"
            title={`Pokémon in active links whose moves, ability, nature and stats have been read from the game. ${SYNC_HOW}`}
          >
            <Radio className={`w-4 h-4 ${syncedCount === activeMembers.length ? 'text-accent-teal' : 'text-amber-400'}`} />
            <span className="text-sm font-medium text-text-primary">{syncedCount}/{activeMembers.length}</span>
            <span className="text-xs text-text-muted">Synced with the game</span>
          </div>
        )}
      </div>

      {/* Search + Filter tabs */}
      <div className="relative flex items-center">
        <div className="flex gap-2">
        {(['active', 'broken', 'all'] as FilterMode[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded text-xs font-medium capitalize border transition-colors ${
              filter === f
                ? 'bg-elevated border-border-light text-text-primary'
                : 'border-transparent text-text-muted hover:text-text-secondary'
            }`}
          >
            {f === 'all' ? 'All' : f === 'active' ? 'Active' : (players.length === 1 ? 'Lost' : 'Broken')}
            <span className="ml-1.5 opacity-60">
              {f === 'all' ? stats.total : f === 'active' ? stats.active : stats.broken}
            </span>
          </button>
        ))}
        </div>
        <div className="ml-auto flex rounded border border-border overflow-hidden" role="group" aria-label="View">
          {([['cards', LayoutGrid, 'Cards', 'Each Pokémon with its stats, ability, nature and moves'], ['compact', Rows3, 'Compact', 'Sprites only; click one for its details']] as const).map(([v, Icon, label, title]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              title={title}
              aria-pressed={view === v}
              className={`flex items-center gap-1 px-2.5 py-1.5 text-xs transition-colors ${view === v ? 'bg-elevated text-text-primary' : 'text-text-muted hover:text-text-secondary'}`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        <div className="absolute left-1/2 -translate-x-1/2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
            <input
              className="bg-input border border-border rounded pl-8 pr-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-border-light w-80"
              placeholder="Search by route, species, nickname…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Links */}
      {filtered.length === 0 ? (
        <div className="text-center py-12">
          <Link2 className="w-10 h-10 text-text-muted mx-auto mb-2 opacity-40" />
          <p className="text-text-secondary text-sm">
            {soulLinks.length === 0
              ? (players.length === 1 ? 'No Pokémon yet' : 'No soul links yet')
              : searchQuery
              ? 'No links match your search'
              : players.length === 1
                ? `No ${filter === 'broken' ? 'lost' : filter} Pokémon`
                : `No ${filter} links`}
          </p>
          {soulLinks.length === 0 && (
            <p className="text-text-muted text-xs mt-1">
              {players.length === 1
                ? 'Catch Pokémon on routes to get started'
                : 'When all players catch on the same route, a soul link forms automatically'}
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${view === 'cards' ? Math.max(1, players.length) * 250 + 40 : 380}px), 1fr))` }}>
          {filtered.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              catches={catches}
              players={players}
              routeName={getRouteName(link.route_id)}
              levelCap={levelCap}
              view={view}
              onMarkDeath={link.status === 'active' ? () => setDeathLink(link) : undefined}
              onRefresh={() => { refreshCatches(); refreshSoulLinks() }}
              onEdit={(c) => setEditCatch(c)}
            />
          ))}
        </div>
      )}

      {/* Edit Species Modal */}
      <EditPokemonModal
        open={editCatch !== null}
        onClose={() => setEditCatch(null)}
        catch_={editCatch}
        onSaved={refreshCatches}
      />

      {/* Death Modal */}
      {deathLink && (
        <DeathModal
          link={deathLink}
          catches={catches}
          players={players}
          levelCap={levelCap}
          onConfirm={handleMarkDeath}
          onClose={() => setDeathLink(null)}
        />
      )}
    </div>
  )
}
