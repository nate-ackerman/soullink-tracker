import { useEffect, useMemo, useState } from 'react'
import { useLiveState, useLiveSuggestions, useLiveCollapsed, useLiveStatView } from '../hooks/useLive'
import { CollapseToggle } from '../components/live/CollapseToggle'
import { LaunchGame, gameFileOf } from '../components/live/LaunchGame'
import { LiveSuggestions } from '../components/live/LiveSuggestions'
import { locationName } from '../data/gen4Locations'
import { getGameById, liveSupported } from '../data/games'
import { MoveLink } from '../components/pokemon/MoveDetailModal'
import { Radio, RefreshCw, Copy, Check, Plug, Unplug, Egg, Link2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/appStore'
import { SoulLinkModal } from '../components/pokemon/SoulLinkModal'
import type { SoulLink } from '../types'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Badge } from '../components/ui/Badge'
import { ProgressBar } from '../components/ui/ProgressBar'
import { PokemonSprite } from '../components/pokemon/PokemonSprite'
import { TypeBadge } from '../components/pokemon/TypeBadge'
import { usePokemonById, useMoveDetailsBatch, type PokemonData } from '../api/pokeapi'
import { LiveBattlePanel, BaseStats, statusLabel, hpColor, useBattleMatchup, useLiveGen, MatchupBadges, ThreatLine, type BattleMatchup } from '../components/live/LiveBattlePanel'
import { getPokemonTypes } from '../api/pokeapi'
import type { LiveMon, LiveState, LivePartyCandidate } from '../types/live'
import { NATURE_NAMES } from '../data/natures'
import { StatBars, NatureLine } from '../components/pokemon/StatBars'
import { AbilityLink, abilityLabel, useAbility } from '../components/pokemon/AbilityDetailModal'

function LiveAbility({ id }: { id: number }) {
  const { data } = useAbility(id || null)
  const { gen, versionGroups } = useLiveGen()
  if (!id) return null
  return (
    <p className="text-[11px] text-text-secondary flex items-center gap-1">
      Ability
      <AbilityLink data={data} versionGroups={versionGroups} generation={gen} className="px-1 -mx-0.5 font-semibold text-text-primary underline decoration-dotted decoration-text-muted underline-offset-2">
        {data ? abilityLabel(data.name) : <span className="inline-block w-14 h-3 rounded bg-elevated animate-pulse align-middle" />}
      </AbilityLink>
    </p>
  )
}

const formatName = (n: string) => n.replace(/-/g, ' ')

/** Games that share their location numbers and data layout */
const GAME_FAMILY: Record<string, string> = {
  diamond: 'dppt', pearl: 'dppt', platinum: 'dppt', heartgold: 'hgss', soulsilver: 'hgss',
  black: 'bw', white: 'bw', black2: 'b2w2', white2: 'b2w2',
}
const sameGame = (a: string, b: string) => a === b || (!!GAME_FAMILY[a] && GAME_FAMILY[a] === GAME_FAMILY[b])

/** Highest stat across the party: every card's bars use the same scale */
const topStat = (party: LiveMon[]) => Math.max(1, ...party.flatMap((m) => (m.stats && m.maxHp !== undefined ? [m.maxHp, ...Object.values(m.stats)] : [])))

/** The Pokémon's actual stats as the game computed them (or its species' base stats), with its nature and ability */
function LiveStats({ mon, top, view, data }: { mon: LiveMon; top: number; view: 'actual' | 'base'; data: PokemonData | undefined }) {
  const hasActual = !!mon.stats && mon.maxHp !== undefined
  if (view === 'actual' && !hasActual) return null
  const nature = (NATURE_NAMES[mon.nature] ?? '').toLowerCase()
  return (
    <div className="space-y-1.5">
      <LiveAbility id={mon.ability} />
      <NatureLine nature={nature} />
      {view === 'base'
        ? data && <BaseStats data={data} />
        : <StatBars stats={{ hp: mon.maxHp!, ...mon.stats! }} nature={nature} ivs={mon.ivs} evs={mon.evs} top={top} />}
    </div>
  )
}

/** Switches every party card between actual and base stats */
function StatViewToggle({ view, onChange }: { view: 'actual' | 'base'; onChange: (view: 'actual' | 'base') => void }) {
  return (
    <div className="inline-flex rounded-md border border-border p-0.5 text-[11px]" role="group" aria-label="Stats shown">
      {(['actual', 'base'] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={view === v}
          title={v === 'actual' ? 'Its stats in the game, from its level, nature, IVs and EVs' : "The species' base stats"}
          className={`px-2 py-0.5 rounded transition-colors ${view === v ? 'bg-elevated text-text-primary font-medium' : 'text-text-muted hover:text-text-primary'}`}
        >
          {v === 'actual' ? 'Actual stats' : 'Base stats'}
        </button>
      ))}
    </div>
  )
}

function LiveMonCard({ mon, inBattle, matchup, statScale, statView, link, onOpenLink, levelCap }: {
  mon: LiveMon
  /** The run's level cap now, to mark a Pokémon at or over it */
  levelCap: number | null
  statView: 'actual' | 'base'
  inBattle: boolean
  /** In a battle: the opponent's active Pokémon, to mark how its moves and theirs would hit */
  matchup: BattleMatchup | null
  statScale: number
  /** The soul link of the run catch this Pokémon is linked to */
  link: SoulLink | null
  onOpenLink: (link: SoulLink) => void
}) {
  const { gen } = useLiveGen()
  const { data } = usePokemonById(mon.species)
  const moveDetails = useMoveDetailsBatch(mon.moves.map(String))
  const speciesName = data?.name ?? `#${mon.species}`
  const name = mon.isNicknamed && mon.nickname ? mon.nickname : formatName(speciesName)
  const fainted = mon.hp === 0
  const cond = statusLabel(mon.status)
  const showMatchup = matchup && !fainted && !mon.isEgg

  return (
    <div className={`rounded-lg border bg-card p-3 space-y-2 ${inBattle ? 'border-accent-teal/60' : fainted ? 'border-red-800/60' : 'border-border'}`}>
      <div className="flex items-center gap-3">
        {mon.isEgg
          ? <Egg className="w-12 h-12 text-text-muted" />
          : <PokemonSprite pokemonId={mon.species} pokemonName={speciesName} size={56} grayscale={fainted} />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary capitalize truncate">
            {mon.isEgg ? 'Egg' : name}
            {inBattle && <span className="ml-1.5 text-[9px] uppercase tracking-wide text-accent-teal">in battle</span>}
          </p>
          {mon.isNicknamed && !mon.isEgg && <p className="text-[11px] text-text-muted capitalize">{formatName(speciesName)}</p>}
          <p className="text-xs text-text-secondary">Lv. {mon.level ?? '?'}{!mon.isEgg && levelCap !== null && mon.level !== undefined && (
            mon.level > levelCap
              ? <span className="ml-1.5 font-semibold text-red-400" title={`The level cap is Lv. ${levelCap}`}>Over cap</span>
              : mon.level === levelCap
                ? <span className="ml-1.5 text-accent-gold" title="One more level puts it over the cap">At cap</span>
                : null
          )}{cond && <span className="ml-1.5 text-amber-400">{cond}</span>}{fainted && <span className="ml-1.5 text-red-400">Fainted</span>}</p>
        </div>
        {link && (
          <button
            onClick={() => onOpenLink(link)}
            title="Show its soul link"
            className={`self-start p-1.5 rounded-md border transition-colors ${link.status === 'broken' ? 'border-red-500/30 text-red-400 hover:bg-red-500/10' : 'border-accent-teal/30 text-accent-teal hover:bg-accent-teal/10'}`}
          >
            <Link2 className="w-4 h-4" />
          </button>
        )}
      </div>
      {mon.maxHp !== undefined && (
        <div>
          <ProgressBar value={mon.hp ?? 0} max={mon.maxHp || 1} color={hpColor(mon.hp ?? 0, mon.maxHp)} />
          <p className="text-[10px] text-text-muted text-right mt-0.5">{mon.hp} / {mon.maxHp} HP</p>
        </div>
      )}
      {!mon.isEgg && <LiveStats mon={mon} top={statScale} view={statView} data={data} />}
      <div className="grid grid-cols-2 gap-1">
        {mon.moves.map((id, i) => {
          const m = moveDetails.get(String(id))
          return (
            <MoveLink key={i} data={m} generation={gen} className="flex items-center gap-1 text-[11px] capitalize text-text-primary min-w-0 px-0.5 -mx-0.5">
              {m ? <TypeBadge type={m.type.name} size="sm" /> : <span className="w-10 h-3.5 rounded bg-elevated animate-pulse shrink-0" />}
              <span className="truncate">{m ? formatName(m.name) : `move ${id}`}</span>
              {m && showMatchup && <MatchupBadges move={m} targets={matchup.targets} />}
            </MoveLink>
          )
        })}
      </div>
      {showMatchup && data && matchup.threatsLoaded && <ThreatLine types={getPokemonTypes(data, gen)} threats={matchup.threats} />}
      <p className="text-[10px] text-text-muted">
        Met at Lv. {mon.metLevel || '?'} · {locationName(mon.metLocation, gen) ?? `location #${mon.metLocation}`}
      </p>
    </div>
  )
}

function CandidateRow({ c, onPick }: { c: LivePartyCandidate; onPick: () => void }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2 rounded-lg border border-border bg-elevated/50">
      <span className="text-[11px] font-mono text-text-muted w-24">0x{c.address.toString(16)}</span>
      <div className="flex gap-1 flex-1">
        {c.species.map((s, i) => <PokemonSprite key={i} pokemonId={s} pokemonName={`#${s}`} size={32} />)}
      </div>
      <Button size="sm" onClick={onPick}>This is my party</Button>
    </div>
  )
}

const STATUS_BADGE: Record<LiveState['status'], { label: string; variant: 'success' | 'info' | 'warning' | 'default' }> = {
  off: { label: 'Off', variant: 'default' },
  connecting: { label: 'Connecting', variant: 'warning' },
  scanning: { label: 'Searching memory', variant: 'info' },
  choose: { label: 'Pick your party', variant: 'info' },
  tracking: { label: 'Live', variant: 'success' },
}

export function LiveGame() {
  const state = useLiveState()
  const suggestions = useLiveSuggestions(state)
  const [connectionMin, setConnectionMin] = useLiveCollapsed('connection')
  const [statView, setStatView] = useLiveStatView()
  const matchup = useBattleMatchup(state?.status === 'tracking' ? state.battle : null)
  const [host, setHost] = useState(() => localStorage.getItem('live_host') ?? '127.0.0.1')
  const { activeRun, catches, soulLinks, levelCap } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, catches: s.catches, soulLinks: s.soulLinks, levelCap: s.levelCap })))
  // Gen 6 games run in a 3DS emulator (Citra / Azahar), the rest in RetroArch
  const is3ds = activeRun?.generation === 6
  const portKey = is3ds ? 'live_port_3ds' : 'live_port'
  const defaultPort = is3ds ? '45987' : '55355'
  const [ports, setPorts] = useState<Record<string, string>>({})
  const port = ports[portKey] ?? localStorage.getItem(portKey) ?? defaultPort
  const setPort = (value: string) => setPorts((p) => ({ ...p, [portKey]: value }))
  const [copied, setCopied] = useState(false)
  const [, setTick] = useState(0)
  const [openLink, setOpenLink] = useState<SoulLink | null>(null)
  // Game Pokémon → the soul link of the catch it's linked to (by PID, this computer's player)
  const linkByPid = useMemo(() => {
    const out = new Map<number, SoulLink>()
    const meta = activeRun?.ruleset.catchMeta ?? {}
    const me = suggestions.player?.id
    for (const c of catches) {
      const pid = meta[c.id]?.pid
      if (pid === undefined || c.player_id !== me) continue
      const link = soulLinks.find((l) => l.catch_ids.includes(c.id))
      if (link) out.set(pid, link)
    }
    return out
  }, [activeRun, catches, soulLinks, suggestions.player])
  // The open pop-up follows the link's latest state
  const shownLink = openLink ? soulLinks.find((l) => l.id === openLink.id) ?? openLink : null

  // Re-render every second so "updated Ns ago" stays current
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t) }, [])

  if (!state) return null
  // Its tab isn't shown then, but Back can still lead here
  if (activeRun && !liveSupported(activeRun)) {
    return (
      <div className="p-4 max-w-5xl">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Radio className="w-4 h-4 text-text-muted" /> Live Game</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-text-secondary">
              Live Game can't read {getGameById(activeRun.game)?.name ?? 'this game'}. It works with the DS games (Diamond to White 2) and
              with X, Y, Omega Ruby and Alpha Sapphire.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }
  const on = state.status !== 'off'
  const overCap = levelCap === null ? 0 : state.party.filter((m) => !m.isEgg && (m.level ?? 0) > levelCap).length
  const badge = STATUS_BADGE[state.status]

  function connect() {
    localStorage.setItem('live_host', host)
    localStorage.setItem(portKey, port)
    window.api.live.start(host.trim() || '127.0.0.1', Number(port) || Number(defaultPort), is3ds ? '3ds' : 'ds', activeRun ? gameFileOf(activeRun.id) : undefined)
  }

  async function copyDebug() {
    await navigator.clipboard.writeText(await window.api.live.debugDump())
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const ago = state.updatedAt ? Math.max(0, Math.round((Date.now() - state.updatedAt) / 1000)) : null
  // Once it's tracking, the connection card can be minimized to its header
  const collapsed = connectionMin && state.status === 'tracking'

  return (
    <div className="p-4 space-y-4 max-w-5xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-accent-teal" /> Live Game <span className="text-[10px] font-normal uppercase tracking-wide text-amber-400">beta</span>
            {collapsed && (
              <span className="flex items-center gap-2 text-xs font-normal">
                <Badge variant={badge.variant}>{badge.label}</Badge>
                {ago !== null && <span className="text-text-muted">updated {ago}s ago</span>}
                {state.message && <span className="text-amber-400 truncate">{state.message}</span>}
              </span>
            )}
            {state.status === 'tracking' && <CollapseToggle collapsed={collapsed} onToggle={() => setConnectionMin(!collapsed)} what="the connection" />}
          </CardTitle>
        </CardHeader>
        {!collapsed && <CardContent className="space-y-3">
          <p className="text-xs text-text-muted">
            {is3ds
              ? <>Reads your party and battles straight from the game while you play, through Citra's (or Azahar's) RPC server. New
                catches, faints, failed encounters and nicknames are suggested under Run updates for you to confirm; once a Pokémon is
                linked to a catch, its moves, ability, nature and stats are kept up to date in the run.</>
              : <>Reads your party and battles straight from the game while you play, through RetroArch's network commands. New catches,
                faints, failed encounters and nicknames are suggested under Run updates for you to confirm; once a Pokémon is linked to a
                catch, its moves, ability, nature and stats are kept up to date in the run.</>}
            {' '}This is a beta, so compare it with your game screen and use “Copy debug info” to report anything that looks wrong.
          </p>
          {activeRun && <LaunchGame runId={activeRun.id} runName={activeRun.name} randomized={!!activeRun.ruleset.randomized} gameId={activeRun.game} runCreatedAt={activeRun.created_at} system={is3ds ? '3ds' : 'ds'} onLaunched={() => { if (!on) connect() }} onReopened={connect} />}
          <div className="flex items-end gap-2 flex-wrap">
            <div className="w-40"><Input label={is3ds ? 'Citra address' : 'RetroArch address'} value={host} onChange={(e) => setHost(e.target.value)} disabled={on} /></div>
            <div className="w-24"><Input label="Port" value={port} onChange={(e) => setPort(e.target.value)} disabled={on} /></div>
            {on
              ? <Button variant="secondary" onClick={() => window.api.live.stop()}><Unplug className="w-4 h-4" /> Disconnect</Button>
              : <Button onClick={connect}><Plug className="w-4 h-4" /> Connect</Button>}
            {on && <Button variant="ghost" onClick={() => window.api.live.rescan()} title="Search memory for the party again"><RefreshCw className="w-4 h-4" /> Rescan</Button>}
            {on && (
              <Button variant="ghost" onClick={copyDebug} title="Copies connection details and the raw party bytes, to paste into a bug report">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy debug info'}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant={badge.variant}>{badge.label}</Badge>
            {state.version && <span className="text-text-muted">{/^\d/.test(state.version) ? `RetroArch ${state.version}` : state.version}</span>}
            {state.game && <span className="text-text-secondary">{state.game.name}</span>}
            {state.partyAddress !== null && <span className="text-text-muted font-mono">party @ 0x{state.partyAddress.toString(16)}</span>}
            {ago !== null && state.status === 'tracking' && <span className="text-text-muted">updated {ago}s ago</span>}
          </div>
          {state.message && <p className="text-xs text-amber-400">{state.message}</p>}
          {state.game && activeRun && !sameGame(state.game.id, activeRun.game) && (
            <p className="text-xs text-amber-400">
              The game running is {state.game.name}, but this run is for {getGameById(activeRun.game)?.name ?? activeRun.game}. Locations and routes are matched using the run's game.
            </p>
          )}
          {!on && is3ds && (
            <ol className="text-xs text-text-secondary list-decimal pl-5 space-y-0.5">
              <li>Open your game (Omega Ruby, Alpha Sapphire, X or Y) in Citra and continue your save.</li>
              <li>Citra's RPC server is always on, so there's nothing to set up. In Azahar, first turn on <b>Emulation → Configure → Debug → Enable RPC server</b> (port 45987).</li>
              <li>Press Connect. If the emulator runs on another computer, put that computer's address in “Citra address”.</li>
            </ol>
          )}
          {!on && !is3ds && (
            <ol className="text-xs text-text-secondary list-decimal pl-5 space-y-0.5">
              <li>In RetroArch, install the core <b>Nintendo - DS (melonDS DS)</b> (Online Updater → Core Downloader).</li>
              <li>Turn on <b>Settings → Network → Network Commands</b> (port 55355).</li>
              <li>Load your game (Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 or White 2) and continue your save, then press Connect.</li>
            </ol>
          )}
        </CardContent>}
      </Card>

      {state.status === 'choose' && (
        <Card>
          <CardHeader><CardTitle>Which one is your party?</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {state.candidates.map((c) => <CandidateRow key={c.address} c={c} onPick={() => window.api.live.select(c.address)} />)}
          </CardContent>
        </Card>
      )}

      {state.status === 'tracking' && <LiveSuggestions s={suggestions} />}

      {state.status === 'tracking' && <LiveBattlePanel battle={state.battle} party={state.party} learning={state.locationLearning} />}

      {state.party.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] uppercase tracking-wide text-text-muted">
            <span>Your party</span>
            {levelCap !== null && <span className="ml-2 normal-case tracking-normal">level cap Lv. {levelCap}</span>}
            {overCap > 0 && <span className="ml-1.5 normal-case tracking-normal font-semibold text-red-400">· {overCap} over</span>}
          </p>
          <StatViewToggle view={statView} onChange={setStatView} />
        </div>
      )}
      {state.party.length > 0 && (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
          {state.party.map((mon) => <LiveMonCard key={mon.pid} mon={mon} matchup={matchup} statScale={topStat(state.party)} statView={statView} link={linkByPid.get(mon.pid) ?? null} onOpenLink={setOpenLink} levelCap={levelCap} inBattle={!!state.battle?.battlers.some((b) => b.pid === mon.pid)} />)}
        </div>
      )}
      <SoulLinkModal link={shownLink} onClose={() => setOpenLink(null)} />
    </div>
  )
}
