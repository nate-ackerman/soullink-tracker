import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Sparkles, Link2, Plus, Skull, X, XCircle, Tag } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'
import { Button } from '../ui/Button'
import { PokemonSprite } from '../pokemon/PokemonSprite'
import { useAppStore } from '../../store/appStore'
import { useApi } from '../../lib/useApi'
import { usePokemonById } from '../../api/pokeapi'
import { runRoutes, routesForLocation, starterRoute, locationName, runGeneration } from '../../data/gen4Locations'
import { CollapseToggle } from './CollapseToggle'
import { faintKey, wildKey, nickKey, useLiveCollapsed, type LiveSuggestions as Suggestions, type DeathSuggestion, type FailedSuggestion, type NicknameSuggestion } from '../../hooks/useLive'
import type { RouteInfo } from '../../data/games'
import type { Catch, Player } from '../../types'
import type { LiveMon } from '../../types/live'

const formatName = (n: string) => n.replace(/-/g, ' ')
/** Where each game's starter is received (met there at level 5) */
const STARTER_LOCATION: Record<string, string> = {
  diamond: 'Route 201', pearl: 'Route 201', platinum: 'Route 201',
  heartgold: 'New Bark Town', soulsilver: 'New Bark Town',
  black: 'Nuvema Town', white: 'Nuvema Town', black2: 'Aspertia City', white2: 'Aspertia City',
  x: 'Aquacorde Town', y: 'Aquacorde Town', 'omega-ruby': 'Route 101', 'alpha-sapphire': 'Route 101',
}
const selectCls = 'h-8 rounded-md border border-border bg-elevated px-2 text-xs text-text-primary min-w-0 flex-1'

function catchLabel(c: Catch, routes: RouteInfo[]): string {
  const route = routes.find((r) => r.id === c.route_id)?.name ?? c.route_id
  return `${c.nickname ? c.nickname + ' · ' : ''}${formatName(c.pokemon_name ?? '?')} — ${route}`
}

function useRefreshAll() {
  const { refreshCatches, refreshSoulLinks, refreshParty } = useAppStore(useShallow((s) => ({
    refreshCatches: s.refreshCatches, refreshSoulLinks: s.refreshSoulLinks, refreshParty: s.refreshParty,
  })))
  return () => Promise.all([refreshCatches(), refreshSoulLinks(), refreshParty()])
}

function NewMonCard({ mon, inPc, player, routes, catches, mine, unlinked, relinkable, onIgnore }: {
  mon: LiveMon
  /** Just caught into the PC (party was full) */
  inPc: boolean
  player: Player
  routes: RouteInfo[]
  /** Every player's catches, and this player's */
  catches: Catch[]
  mine: Catch[]
  unlinked: Catch[]
  /** Catches linked to a Pokémon no longer in the game (recaught after a crash) */
  relinkable: Catch[]
  onIgnore: () => void
}) {
  const api = useApi()
  const { activeRun, updateCatchMeta, soulLinks } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, updateCatchMeta: s.updateCatchMeta, soulLinks: s.soulLinks })))
  const refreshAll = useRefreshAll()
  const { data } = usePokemonById(mon.species)
  const speciesName = data?.name
  const taken = useMemo(() => new Set(mine.map((c) => c.route_id)), [mine])
  const generation = activeRun ? runGeneration(activeRun) : undefined
  const matches = useMemo(() => routesForLocation(mon.metLocation, routes, generation), [mon.metLocation, routes, generation])
  const location = locationName(mon.metLocation, generation)
  const starterAt = activeRun ? STARTER_LOCATION[activeRun.game] : undefined

  const defaultRoute = useMemo(() => {
    const starter = starterRoute(routes)
    if (starter && !taken.has(starter.id) && starterAt && location === starterAt && mon.metLevel === 5) return starter.id
    return (matches.find((r) => !taken.has(r.id)) ?? matches[0])?.id ?? ''
  }, [routes, taken, matches, location, starterAt, mon.metLevel])
  const defaultLink = useMemo(
    () => (unlinked.find((c) => c.pokemon_id === mon.species) ?? unlinked.find((c) => matches.some((r) => r.id === c.route_id))
      // A recatch: the same species, met on the same route as a catch whose Pokémon is gone
      ?? relinkable.find((c) => c.pokemon_id === mon.species && matches.some((r) => r.id === c.route_id)))?.id ?? '',
    [unlinked, relinkable, mon.species, matches],
  )

  const [routeId, setRouteId] = useState(defaultRoute)
  const [linkId, setLinkId] = useState(defaultLink)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Marked failed for this player with no Pokémon logged, then caught after all
  const failedAt = (id: string) => {
    const here = mine.filter((c) => c.route_id === id)
    return here.every((c) => c.status === 'failed' && !c.pokemon_id) ? here : []
  }
  const failedHere = failedAt(routeId)
  const wasFailed = failedHere.length > 0
  const routeNote = (id: string) => (!taken.has(id) ? '' : failedAt(id).length ? ' (marked failed)' : ' (already logged)')
  const routeTaken = taken.has(routeId) && !wasFailed
  const name = mon.isNicknamed && mon.nickname ? mon.nickname : formatName(speciesName ?? `#${mon.species}`)

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  /**
   * Undoes the failed encounter: failing it made the others' catches there unusable
   * too, so they count again, unless another player failed there as well
   */
  async function unfail() {
    const others = catches.filter((c) => c.route_id === routeId && c.status === 'failed' && !failedHere.includes(c))
    if (others.every((c) => c.pokemon_id)) for (const c of others) await api.catches.update(c.id, { status: 'alive' })
    for (const c of failedHere) await api.catches.delete(c.id)
  }

  const logCatch = () => run(async () => {
    if (wasFailed) await unfail()
    const created = await api.catches.create({
      run_id: activeRun!.id, player_id: player.id, route_id: routeId,
      pokemon_id: mon.species, pokemon_name: speciesName,
      nickname: mon.isNicknamed && mon.nickname ? mon.nickname : undefined,
      level: mon.metLevel || mon.level || 5,
    })
    if (!created?.id) throw new Error('The catch could not be saved')
    await updateCatchMeta(created.id, { pid: mon.pid, offerNickname: true })
    await refreshAll()
  })
  const relinking = relinkable.some((c) => c.id === linkId)
  // A catch already in a soul link keeps the link's name: its in-game nickname isn't
  // offered. A relinked catch isn't new either: its offer, if any, stays as it was.
  const link = () => run(() => updateCatchMeta(linkId, relinking
    ? { pid: mon.pid }
    : { pid: mon.pid, offerNickname: !soulLinks.some((l) => l.catch_ids.includes(linkId)) }))

  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2">
      <div className="flex items-center gap-3">
        <PokemonSprite pokemonId={mon.species} pokemonName={speciesName ?? `#${mon.species}`} size={48} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary capitalize truncate">{name}</p>
          <p className="text-[11px] text-text-muted">
            {mon.level ? `Lv. ${mon.level} · ` : ''}met {mon.metLevel ? `at Lv. ${mon.metLevel} ` : ''}{location ? `in ${location}` : `at location #${mon.metLocation}`}
            {inPc && <span className="text-accent-teal"> · sent to the PC</span>}
          </p>
        </div>
        <button onClick={onIgnore} title="Not part of this run (don't ask again)" className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-elevated">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-text-secondary w-24 shrink-0">New catch on</span>
        <select aria-label="Route" className={selectCls} value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">Choose a route…</option>
          {matches.length > 0 && (
            <optgroup label="Matches where it was met">
              {matches.map((r) => <option key={r.id} value={r.id}>{r.name}{routeNote(r.id)}</option>)}
            </optgroup>
          )}
          <optgroup label="All routes">
            {routes.map((r) => <option key={r.id} value={r.id}>{r.name}{routeNote(r.id)}</option>)}
          </optgroup>
        </select>
        <Button size="sm" onClick={logCatch} disabled={!routeId || routeTaken || !speciesName || busy}>
          <Plus className="w-3.5 h-3.5" /> Log catch
        </Button>
      </div>
      {wasFailed && (
        <p className="text-[11px] text-amber-400">
          This route is marked failed. Logging the catch undoes that, and the other players' catches there count again.
        </p>
      )}
      {routeTaken && <p className="text-[11px] text-amber-400">{player.name} already has an encounter on this route.</p>}

      {(unlinked.length > 0 || relinkable.length > 0) && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-secondary w-24 shrink-0">or it's already</span>
          <select aria-label="Existing catch" className={selectCls} value={linkId} onChange={(e) => setLinkId(e.target.value)}>
            <option value="">Choose a logged catch…</option>
            {unlinked.length > 0 && relinkable.length > 0
              ? <optgroup label="Not linked yet">{unlinked.map((c) => <option key={c.id} value={c.id}>{catchLabel(c, routes)}</option>)}</optgroup>
              : unlinked.map((c) => <option key={c.id} value={c.id}>{catchLabel(c, routes)}</option>)}
            {relinkable.length > 0 && (
              <optgroup label="Relink: its Pokémon isn't in your party">
                {relinkable.map((c) => <option key={c.id} value={c.id}>{catchLabel(c, routes)} (relink)</option>)}
              </optgroup>
            )}
          </select>
          <Button size="sm" variant="secondary" onClick={link} disabled={!linkId || busy}>
            <Link2 className="w-3.5 h-3.5" /> {relinking ? 'Relink' : 'Link'}
          </Button>
        </div>
      )}
      {relinking && (
        <p className="text-[11px] text-text-muted">
          For a Pokémon you caught again (say, after the game crashed before saving): the catch follows this one from now on, and keeps
          its encounter, soul link and nickname. If its old Pokémon is only in a PC box, don't relink: that one would stop being tracked.
        </p>
      )}
      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  )
}

function DeathCard({ s, onDismiss }: { s: DeathSuggestion; onDismiss: () => void }) {
  const api = useApi()
  const refreshAll = useRefreshAll()
  const { data: opponent } = usePokemonById(s.faint.opponentSpecies ?? 0)
  const [where, setWhere] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const defaultWhere = opponent ? `vs ${formatName(opponent.name)}` : ''
  const name = s.catch_.nickname || formatName(s.catch_.pokemon_name ?? '?')

  async function kill() {
    setBusy(true); setError(null)
    try {
      await api.catches.kill(s.catch_.id, (where ?? defaultWhere).trim() || 'Unknown')
      await refreshAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 space-y-2">
      <div className="flex items-center gap-3">
        <PokemonSprite pokemonId={s.mon?.species ?? s.catch_.pokemon_id ?? 0} pokemonName={s.catch_.pokemon_name ?? '?'} size={48} grayscale />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary truncate"><span className="capitalize">{name}</span> fainted</p>
          <p className="text-[11px] text-text-muted">
            {new Date(s.faint.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            {opponent && <> · in battle against <span className="capitalize">{formatName(opponent.name)}</span></>}
            {s.mon && s.mon.hp! > 0 ? ' · it has since been healed' : ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <input
          aria-label="Where it died"
          placeholder="Where (optional)"
          className={selectCls}
          value={where ?? defaultWhere}
          onChange={(e) => setWhere(e.target.value)}
        />
        <Button size="sm" variant="danger" onClick={kill} disabled={busy}><Skull className="w-3.5 h-3.5" /> Mark dead</Button>
        <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>Not dead</Button>
      </div>
      <p className="text-[10px] text-text-muted">Its soul-linked partners are marked dead too, as on the other pages.</p>
      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  )
}

function FailedCard({ s, player, onDismiss }: { s: FailedSuggestion; player: Player; onDismiss: () => void }) {
  const api = useApi()
  const activeRun = useAppStore((st) => st.activeRun)
  const refreshAll = useRefreshAll()
  const { data } = usePokemonById(s.end.species)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fail() {
    setBusy(true); setError(null)
    try {
      await api.catches.failEncounter(activeRun!.id, player.id, s.route.id)
      await refreshAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // The battle ended the same way whether it got away or was caught, and a catch only
  // shows up after the nickname screen: until it's known, ask instead of saying it failed
  if (s.pending) {
    return (
      <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2">
        <div className="flex items-center gap-3">
          <PokemonSprite pokemonId={s.end.species} pokemonName={data?.name ?? `#${s.end.species}`} size={48} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-text-primary">
              Did you catch the wild <span className="capitalize">{formatName(data?.name ?? `#${s.end.species}`)}</span> on {s.route.name}?
            </p>
            <p className="text-[11px] text-text-muted">
              If you did, there's nothing to do here: it will show up once you've finished the nickname screen, however long that takes.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={fail} disabled={busy}><XCircle className="w-3.5 h-3.5" /> No, mark {s.route.name} failed</Button>
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>Doesn't count</Button>
        </div>
        {error && <p className="text-[11px] text-red-400">{error}</p>}
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
      <div className="flex items-center gap-3">
        <PokemonSprite pokemonId={s.end.species} pokemonName={data?.name ?? `#${s.end.species}`} size={48} grayscale />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary">
            Wild <span className="capitalize">{formatName(data?.name ?? `#${s.end.species}`)}</span> on {s.route.name} wasn't caught
          </p>
          <p className="text-[11px] text-text-muted">
            {new Date(s.end.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · Lv. {s.end.level} · it was {player.name}'s first encounter there
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="danger" onClick={fail} disabled={busy}><XCircle className="w-3.5 h-3.5" /> Mark {s.route.name} failed</Button>
        <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>Doesn't count</Button>
      </div>
      <p className="text-[10px] text-text-muted">
        This marks the route failed for every player, as on the Encounters page. Caught it after all? Put it in your party and it will show up here to log.
      </p>
      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  )
}

function NicknameCard({ s, routes, onDismiss }: { s: NicknameSuggestion; routes: RouteInfo[]; onDismiss: () => void }) {
  const api = useApi()
  const refreshAll = useRefreshAll()
  const updateCatchMeta = useAppStore((st) => st.updateCatchMeta)
  // Offered once: taken or turned down, it isn't offered again (even for a later nickname)
  const done = () => updateCatchMeta(s.catchId, { offerNickname: undefined })
  const { data } = usePokemonById(s.mon.species)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const route = routes.find((r) => r.id === s.link.route_id)?.name ?? formatName(s.link.route_id)

  // Same as renaming the link on the Soul Links page: the link and each of its catches
  async function apply() {
    setBusy(true); setError(null)
    try {
      await api.soulLinks.update(s.link.id, { nickname: s.nickname })
      for (const id of s.link.catch_ids) await api.catches.update(id, { nickname: s.nickname })
      await done()
      await refreshAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2">
      <div className="flex items-center gap-3">
        <PokemonSprite pokemonId={s.mon.species} pokemonName={data?.name ?? `#${s.mon.species}`} size={48} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary">
            Nicknamed “{s.nickname}” in your game
          </p>
          <p className="text-[11px] text-text-muted">
            Its {route} soul link {s.link.nickname ? <>is called “{s.link.nickname}”</> : 'has no nickname'}.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant={s.link.nickname ? 'secondary' : undefined} onClick={apply} disabled={busy}><Tag className="w-3.5 h-3.5" /> {s.link.nickname ? 'Rename' : 'Name'} the link “{s.nickname}”</Button>
        <Button size="sm" variant="ghost" onClick={() => { onDismiss(); void done() }} disabled={busy}>{s.link.nickname ? `Keep “${s.link.nickname}”` : 'Leave it unnamed'}</Button>
      </div>
      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  )
}

/** Run updates suggested from the live game: new catches to log or link, and faints to confirm. */
export function LiveSuggestions({ s }: { s: Suggestions }) {
  const { activeRun, players, catches } = useAppStore(useShallow((st) => ({ activeRun: st.activeRun, players: st.players, catches: st.catches })))
  const routes = useMemo(() => (activeRun ? runRoutes(activeRun, catches) : []), [activeRun, catches])
  const mine = useMemo(() => catches.filter((c) => c.player_id === s.player?.id), [catches, s.player])

  // Once you've chosen who you're playing as, the card can be minimized to its
  // header; something new to review opens it again
  const [minimized, setMinimized] = useLiveCollapsed('updates')
  const collapsed = minimized && !!s.player
  const lastCount = useRef(s.count)
  useEffect(() => {
    if (s.count > lastCount.current && minimized) setMinimized(false)
    lastCount.current = s.count
  }, [s.count, minimized, setMinimized])

  if (!activeRun) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-accent-teal" /> Run updates
          {s.count > 0 && <span className={`text-[11px] font-normal ${collapsed ? 'text-amber-400' : 'text-text-muted'}`}>{s.count} to review</span>}
          {collapsed && s.count === 0 && <span className="text-[11px] font-normal text-text-muted">Nothing to review · playing as {s.player!.name}</span>}
          {s.player && <CollapseToggle collapsed={collapsed} onToggle={() => setMinimized(!collapsed)} what="run updates" />}
        </CardTitle>
      </CardHeader>
      {!collapsed && <CardContent className="space-y-3">
        {players.length > 1 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-text-secondary">You're playing as</span>
            <select aria-label="Player" className={`${selectCls} max-w-48 flex-none`} value={s.player?.id ?? ''} onChange={(e) => s.setPlayer(e.target.value)}>
              {!s.player && <option value="">Choose…</option>}
              {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        {!s.player ? (
          <p className="text-xs text-text-muted">Choose who you're playing as to see catches and faints for your encounters.</p>
        ) : s.count === 0 && s.failed.length === 0 ? (
          <p className="text-xs text-text-muted">
            Everything in your game party is in the run. New catches, faints, failed encounters and nicknames will show up here for you to confirm.
            If a catch is missing, put it in your party. Linked Pokémon's moves, ability, nature and stats are kept up to date in the run as you play.
          </p>
        ) : (
          <>
            {s.deaths.map((d) => <DeathCard key={faintKey(d.faint)} s={d} onDismiss={() => s.dismiss(faintKey(d.faint))} />)}
            {s.failed.map((f) => <FailedCard key={f.end.key} s={f} player={s.player!} onDismiss={() => s.dismiss(wildKey(f.end))} />)}
            {s.nicknames.map((n) => <NicknameCard key={nickKey(n)} s={n} routes={routes} onDismiss={() => s.dismiss(nickKey(n))} />)}
            {s.newMons.length > 0 && (
              <p className="text-[11px] text-text-muted">
                {s.newMons.length === 1 ? 'This Pokémon isn\'t' : 'These Pokémon aren\'t'} in the run yet.
                Log a new catch, or link one you logged earlier so the tracker can follow it.
              </p>
            )}
            {s.newMons.map((m) => (
              <NewMonCard
                key={m.pid}
                mon={m}
                inPc={s.inPc.has(m.pid)}
                player={s.player!}
                routes={routes}
                catches={catches}
                mine={mine}
                unlinked={s.unlinked}
                relinkable={s.relinkable}
                onIgnore={() => s.dismiss(`pid:${m.pid}`)}
              />
            ))}
          </>
        )}
      </CardContent>}
    </Card>
  )
}
