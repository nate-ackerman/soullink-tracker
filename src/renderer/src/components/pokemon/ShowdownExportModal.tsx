import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Check, Copy, ExternalLink, Link2, AlertTriangle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Switch } from '../ui/Switch'
import { useAppStore } from '../../store/appStore'
import { liveSupported } from '../../data/games'
import { useMoveGeneration, useStatGeneration } from '../../hooks/useMoveGeneration'
import { useLivePlayer } from '../../hooks/useLive'
import { PokemonSprite } from './PokemonSprite'
import { getPokemonAbilities, useMoveDetailsBatch, type PokemonData, type ResolvedPokemon } from '../../api/pokeapi'
import { recentLevelUpMovesFor } from '../../utils/moveUtils'
import { baseStats } from '../../utils/stats'
import { customGameFormat, hasDoubles, matchBaseStats, moveDifference, moveName, showdownTeamText, type ShowdownSet } from '../../utils/showdown'
import { formatPokemonName } from '../../utils/cn'
import { cn } from '../../utils/cn'
import type { Catch, PartySlot, Player, SoulLink } from '../../types'

const SHOWDOWN_TEAMBUILDER = 'https://play.pokemonshowdown.com/teambuilder'

/** A team as text, with what isn't known for sure about it */
interface Team {
  text: string
  size: number
  /** Pokémon not read from the game, whose details are filled in */
  filledIn: string[]
  /** Stats that couldn't be matched to the game's, e.g. 'Bob (Clefable): SpA' */
  short: string[]
  /** Its Pokémon's moves (PokéAPI names) */
  moves: string[]
  /** Pokémon still loading */
  missing: number
}

type BuildTeam = (catches: (Catch | undefined)[]) => Team

const MAX_LINKS = 3
const label = (nickname: string | null | undefined, species: string) => (nickname ? `${nickname} (${formatPokemonName(species)})` : formatPokemonName(species))
const cleanError = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

const makePaste = (title: string, paste: string, format: string) =>
  window.api.showdown.pokepaste({ title: title.replace(/[|\\/]/g, ''), paste, notes: `Format: ${format}` })

/** Copies text; `copied` is the key of what was just copied */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value)
    setCopied(key)
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000)
  }
  return { copied, copy, reset: () => setCopied(null) }
}

const chipCls = (on: boolean) => cn('text-xs px-3 py-1 rounded border transition-colors',
  on ? 'border-accent-teal bg-accent-teal/15 text-text-primary' : 'border-border text-text-muted hover:text-text-secondary')

/**
 * Pokémon as Showdown team text, to paste into its teambuilder or upload to
 * PokéPaste (whose link Showdown imports too, with the team's name and a
 * custom game format): one player's party, or each pair of players' Pokémon
 * from up to three soul links, for 2v2 battles.
 *
 * Pokémon read from the game (Live Game page) are exported exactly: species
 * and form, item, ability, level, nature, IVs, EVs, moves, gender, shininess
 * and friendship. The rest are filled in: the level cap, the 4 latest level-up
 * moves (after any given by hand) and their first ability.
 */
export function ShowdownExportModal({ open, onClose, players, partySlots, links, catchById, resolved, generation }: {
  open: boolean
  onClose: () => void
  players: Player[]
  partySlots: PartySlot[]
  /** Active soul links, those in the party first */
  links: SoulLink[]
  catchById: Map<string, Catch>
  /** As they are now (not projected to the level cap) */
  resolved: Map<string, ResolvedPokemon>
  generation: number
}) {
  const { activeRun, levelCap } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, levelCap: s.levelCap })))
  const canPair = players.length > 1 && links.length > 0
  const [mode, setMode] = useState<'party' | 'pairs'>(partySlots.length > 0 ? 'party' : 'pairs')
  const pairs = canPair && mode === 'pairs'
  // A randomizer updated the game's base stats, which Showdown doesn't know
  const statGen = useStatGeneration()
  const updated = !!activeRun && statGen > generation
  const [match, setMatch] = useState(true)

  const build = useCallback<BuildTeam>((catches) => {
    const sets: ShowdownSet[] = []
    const filledIn: string[] = []
    const short: string[] = []
    const add = (set: ShowdownSet, data: PokemonData) => {
      if (!updated || !match) { sets.push(set); return }
      const m = matchBaseStats(set, baseStats(data, statGen), baseStats(data, generation))
      sets.push({ ...set, evs: m.evs, ivs: m.ivs })
      if (m.short.length) short.push(`${label(set.nickname, data.name)}: ${m.short.join(', ')}`)
    }
    let missing = 0
    const catchMeta = activeRun?.ruleset.catchMeta ?? {}
    for (const c of catches) {
      const r = c ? resolved.get(c.id) : undefined
      if (!c || !r) { missing++; continue }
      const meta = catchMeta[c.id]
      const species = r.display.species?.name ?? r.display.name
      if (meta?.syncedAt) {
        add({
          nickname: c.nickname, species, form: meta.form, gender: meta.gender, item: meta.item ?? null,
          ability: meta.ability ?? null, level: meta.level ?? c.level, shiny: meta.shiny, happiness: meta.happiness,
          nature: meta.nature ?? null, evs: meta.evs, ivs: meta.ivs, moves: meta.moves ?? [],
        }, r.display)
        continue
      }
      const level = levelCap ?? c.level
      // Moves given by hand, after its latest level-up moves (in the order it learned them)
      const own = (meta?.moves ?? []).slice(0, 4)
      const room = 4 - own.length
      const learned = recentLevelUpMovesFor(r.display, activeRun?.game ?? '', generation, level).filter((m) => !own.includes(m))
      const moves = [...(room > 0 ? learned.slice(-room) : []), ...own]
      add({
        nickname: c.nickname, species, level, moves,
        ability: getPokemonAbilities(r.display, generation)[0]?.ability.name ?? null,
      }, r.display)
      filledIn.push(label(c.nickname, r.display.name))
    }
    return { text: sets.length ? showdownTeamText(sets, generation) : '', size: sets.length, filledIn, short, moves: sets.flatMap((s) => s.moves.slice(0, 4)), missing }
  }, [activeRun, resolved, generation, levelCap, updated, match, statGen])

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose() }} title="Export to Showdown" size={pairs ? 'xl' : 'lg'}
      description="Your Pokémon as Pokémon Showdown teams, for battling there.">
      <div className="space-y-3 overflow-y-auto min-h-0 px-1 -mx-1 pb-1">
        {canPair && (
          <div className="inline-flex rounded-md border border-border p-0.5 text-xs" role="group" aria-label="What to export">
            {([['party', 'One player\'s party'], ['pairs', 'Pairs for 2v2']] as const).map(([m, label]) => (
              <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={pairs === (m === 'pairs')}
                className={cn('px-3 py-1 rounded transition-colors', pairs === (m === 'pairs') ? 'bg-elevated text-text-primary font-medium' : 'text-text-muted hover:text-text-primary')}>
                {label}
              </button>
            ))}
          </div>
        )}
        {updated && (
          <Switch id="showdown-match-stats" checked={match} onCheckedChange={setMatch} label="Match your game's base stats"
            description={`Showdown uses the original Gen ${generation} base stats. ${match
              ? 'Extra EVs make up the difference, so each stat comes out as in your game.'
              : 'Pokémon whose base stats your randomizer updated will have different stats there.'}`} />
        )}
        {pairs
          ? <PairTeams players={players} links={links} catchById={catchById} resolved={resolved} generation={generation} build={build} />
          : <PartyTeam players={players} partySlots={partySlots} catchById={catchById} generation={generation} build={build} />}
      </div>
    </Modal>
  )
}

/** One player's party */
function PartyTeam({ players, partySlots, catchById, generation, build }: {
  players: Player[]
  partySlots: PartySlot[]
  catchById: Map<string, Catch>
  generation: number
  build: BuildTeam
}) {
  const activeRun = useAppStore((s) => s.activeRun)
  const [livePlayer] = useLivePlayer(activeRun?.id ?? null, players)
  const withParty = players.filter((p) => partySlots.some((ps) => ps.player_id === p.id))
  const [chosen, setChosen] = useState<string | null>(null)
  const player = withParty.find((p) => p.id === chosen)
    ?? (livePlayer && withParty.some((p) => p.id === livePlayer.id) ? livePlayer : withParty[0])
    ?? null

  const team = useMemo(() => build(partySlots
    .filter((ps) => ps.player_id === player?.id)
    .sort((a, b) => a.slot - b.slot)
    .map((ps) => catchById.get(ps.catch_id))), [build, player, partySlots, catchById])
  const { text } = team

  const { copied, copy, reset } = useCopy()
  const [paste, setPaste] = useState<{ text: string; url: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reset(); setError(null) }, [text])
  const link = paste?.text === text ? paste.url : null

  const upload = async () => {
    if (!activeRun || !player || !text) return
    setUploading(true)
    setError(null)
    try {
      setPaste({ text, url: await makePaste(`${player.name} - ${activeRun.name}`, text, customGameFormat(generation)) })
    } catch (e) {
      setError(`Couldn't create a PokéPaste link: ${cleanError(e)}`)
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      {withParty.length > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Player">
          {withParty.map((p) => <button key={p.id} onClick={() => setChosen(p.id)} className={chipCls(p.id === player?.id)}>{p.name}</button>)}
        </div>
      )}
      {!player && <p className="text-xs text-text-muted">No one has a party yet. Add soul links to it on the Party page.</p>}

      <TeamNotes filledIn={team.filledIn} short={team.short} moves={team.moves} missing={team.missing} />
      <TeamText text={text} rows={14} />

      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" onClick={() => copy('team', text)} disabled={!text} className="bg-accent-teal hover:bg-teal-500 focus:ring-accent-teal">
          {copied === 'team' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied === 'team' ? 'Copied' : 'Copy team'}
        </Button>
        <Button size="sm" variant="secondary" onClick={upload} loading={uploading} disabled={!text || !!link}>
          {!uploading && <Link2 className="w-3.5 h-3.5" />} Create PokéPaste link
        </Button>
        <TeambuilderLink />
      </div>

      {link && (
        <div className="flex items-center gap-2 text-xs bg-elevated border border-border rounded px-2 py-1.5">
          <a href={link} target="_blank" rel="noreferrer" className="text-accent-teal hover:underline font-mono truncate">{link}</a>
          <button onClick={() => copy('link', link)} className="ml-auto shrink-0 inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
            {copied === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
      <HowTo format={`[Gen ${generation}] Custom Game`} />
    </>
  )
}

// The links picked for 2v2 battles, on this computer, so they stay the same from one battle to the next
const pickedKey = (runId: string) => `showdown_links_${runId}`
function loadPicked(runId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(pickedKey(runId)) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** A team for each pair of players, from the same soul links (up to three) */
function PairTeams({ players, links, catchById, resolved, generation, build }: {
  players: Player[]
  links: SoulLink[]
  catchById: Map<string, Catch>
  resolved: Map<string, ResolvedPokemon>
  generation: number
  build: BuildTeam
}) {
  const activeRun = useAppStore((s) => s.activeRun)
  const runId = activeRun?.id ?? ''
  const [picked, setPicked] = useState(() => loadPicked(runId))
  const chosen = useMemo(() => picked.flatMap((id) => links.find((l) => l.id === id) ?? []).slice(0, MAX_LINKS), [picked, links])
  const [search, setSearch] = useState('')

  const toggle = (id: string) => {
    const ids = chosen.map((l) => l.id)
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    setPicked(next)
    localStorage.setItem(pickedKey(runId), JSON.stringify(next))
  }

  const memberOf = useCallback((l: SoulLink, playerId: string) =>
    l.catch_ids.map((id) => catchById.get(id)).find((c) => c?.player_id === playerId), [catchById])

  const teams = useMemo(() => players.flatMap((a, i) => players.slice(i + 1).map((b) => ({
    key: `${a.id}+${b.id}`,
    name: `${a.name} + ${b.name}`,
    // Link by link, so the first two, who start the battle, are one from each player
    team: build(chosen.flatMap((l) => [a, b].flatMap((p) => { const c = memberOf(l, p.id); return c ? [c] : [] }))),
  }))), [players, chosen, memberOf, build])
  const filledIn = useMemo(() => [...new Set(teams.flatMap((t) => t.team.filledIn))], [teams])
  const short = useMemo(() => [...new Set(teams.flatMap((t) => t.team.short))], [teams])
  const moves = useMemo(() => teams.flatMap((t) => t.team.moves), [teams])
  const missing = Math.max(0, ...teams.map((t) => t.team.missing))

  const { copied, copy } = useCopy()
  const [shown, setShown] = useState<string | null>(null)
  /** Links by the team they were made for: a changed team needs a new one */
  const [pastes, setPastes] = useState<Record<string, string>>({})
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const linkOf = (t: (typeof teams)[number]) => pastes[t.key + t.team.text]
  const allLinks = teams.every((t) => linkOf(t))
  const ready = chosen.length > 0 && missing === 0

  const upload = async () => {
    setUploading(true)
    setError(null)
    try {
      for (const t of teams) {
        if (linkOf(t) || !t.team.text) continue
        const url = await makePaste(`${t.name} - ${activeRun?.name ?? ''}`, t.team.text, customGameFormat(generation, true))
        setPastes((p) => ({ ...p, [t.key + t.team.text]: url }))
      }
    } catch (e) {
      setError(`Couldn't create every PokéPaste link: ${cleanError(e)}`)
    } finally {
      setUploading(false)
    }
  }

  const q = search.trim().toLowerCase()
  const listed = q
    ? links.filter((l) => [l.nickname, ...l.catch_ids.flatMap((id) => [catchById.get(id)?.nickname, resolved.get(id)?.display.name ?? catchById.get(id)?.pokemon_name])]
      .some((n) => n?.toLowerCase().replace(/-/g, ' ').includes(q)))
    : links

  return (
    <>
      <div className="flex items-center gap-2">
        <p className="text-xs text-text-secondary">
          Soul links for every battle <span className="text-text-muted">({chosen.length} of {MAX_LINKS})</span>
        </p>
        {links.length > 8 && (
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search soul links"
            className="ml-auto h-7 w-40 rounded border border-border bg-elevated px-2 text-xs text-text-primary focus:outline-none focus:border-border-light" />
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
        {listed.map((l) => {
          const n = chosen.indexOf(l)
          const on = n >= 0
          return (
            <button key={l.id} type="button" onClick={() => toggle(l.id)} aria-pressed={on} disabled={!on && chosen.length >= MAX_LINKS}
              className={cn('flex items-center gap-2 rounded border px-2 py-1 text-left transition-colors min-w-0 disabled:opacity-40 disabled:cursor-not-allowed',
                on ? 'border-accent-teal bg-accent-teal/10' : 'border-border hover:border-border-light')}>
              <span className={cn('w-4 h-4 shrink-0 rounded-full text-[10px] font-semibold flex items-center justify-center', on ? 'bg-accent-teal text-white' : 'border border-border')}>{on ? n + 1 : ''}</span>
              <span className="text-xs text-text-primary truncate flex-1">{l.nickname || players.map((p) => formatPokemonName(memberOf(l, p.id)?.pokemon_name ?? '?')).join(' / ')}</span>
              <span className="flex shrink-0">
                {players.map((p) => {
                  const c = memberOf(l, p.id)
                  const d = c ? resolved.get(c.id)?.display : undefined
                  return c ? <PokemonSprite key={p.id} pokemonId={d?.id ?? c.pokemon_id ?? 0} pokemonName={d?.name ?? c.pokemon_name ?? '?'} size={28} /> : null
                })}
              </span>
            </button>
          )
        })}
        {listed.length === 0 && <p className="text-xs text-text-muted col-span-2">No soul link matches.</p>}
      </div>

      {chosen.length === 0
        ? <p className="text-xs text-text-muted">Pick up to {MAX_LINKS} soul links. Each pair of players gets a team with both their Pokémon from every one.</p>
        : (
          <>
            <TeamNotes filledIn={filledIn} short={short} moves={moves} missing={missing} />
            <div className="space-y-1.5">
              {teams.map((t) => {
                const url = linkOf(t)
                return (
                  <div key={t.key} className="rounded border border-border bg-elevated/40 px-2 py-1.5 space-y-1.5" role="group" aria-label={t.name}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-text-primary truncate">{t.name}</span>
                      <span className="text-text-muted shrink-0">{t.team.size} Pokémon</span>
                      <button type="button" onClick={() => setShown(shown === t.key ? null : t.key)} aria-expanded={shown === t.key}
                        className="ml-auto shrink-0 text-text-secondary hover:text-text-primary">{shown === t.key ? 'Hide' : 'Show'}</button>
                      <Button size="sm" onClick={() => copy(t.key, t.team.text)} disabled={!ready || !t.team.text} className="bg-accent-teal hover:bg-teal-500 focus:ring-accent-teal">
                        {copied === t.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied === t.key ? 'Copied' : 'Copy team'}
                      </Button>
                    </div>
                    {url && <a href={url} target="_blank" rel="noreferrer" className="block text-xs text-accent-teal hover:underline font-mono truncate">{url}</a>}
                    {shown === t.key && <TeamText text={t.team.text} rows={10} />}
                  </div>
                )
              })}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {allLinks
                ? (
                  <Button size="sm" variant="secondary" onClick={() => copy('links', teams.map((t) => `${t.name}: ${linkOf(t)}`).join('\n'))}>
                    {copied === 'links' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied === 'links' ? 'Copied' : 'Copy PokéPaste links'}
                  </Button>
                )
                : (
                  <Button size="sm" variant="secondary" onClick={upload} loading={uploading} disabled={!ready}>
                    {!uploading && <Link2 className="w-3.5 h-3.5" />} Create PokéPaste {teams.length > 1 ? 'links' : 'link'}
                  </Button>
                )}
              <TeambuilderLink />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
          </>
        )}
      <HowTo format={`[Gen ${generation}] ${hasDoubles(generation) ? 'Doubles ' : ''}Custom Game`} />
    </>
  )
}

function TeamNotes({ filledIn, short, moves, missing }: Pick<Team, 'filledIn' | 'short' | 'moves' | 'missing'>) {
  const { activeRun, levelCap } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, levelCap: s.levelCap })))
  return (
    <>
      {filledIn.length > 0 && (
        <p className="text-xs text-amber-300/90 flex gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Not read from the game: {filledIn.join(', ')}. {filledIn.length === 1 ? 'It has' : 'They have'} the level cap
            {levelCap ? ` (Lv. ${levelCap})` : ''}, the latest level-up moves and the first ability, with no item, nature, IVs or EVs.
            {liveSupported(activeRun) && ` Connect the game on the Live Game page to export ${filledIn.length === 1 ? 'it' : 'them'} exactly.`}
          </span>
        </p>
      )}
      {short.length > 0 && (
        <p className="text-xs text-amber-300/90">
          These stats will still be different in Showdown, as EVs can't make up all of the difference: {short.join('; ')}.
        </p>
      )}
      <MoveNotes moves={moves} />
      {missing > 0 && <p className="text-xs text-text-muted">Still loading {missing} Pokémon…</p>}
    </>
  )
}

/** Warns about moves that a run with updated moves has different from Showdown, which uses its game's generation's */
function MoveNotes({ moves }: { moves: string[] }) {
  const { moveGen, gameGen } = useMoveGeneration()
  const names = useMemo(() => (moveGen === gameGen ? [] : [...new Set(moves)].sort()), [moves, moveGen, gameGen])
  const data = useMoveDetailsBatch(names)
  const different = names.flatMap((n) => {
    const m = data.get(n)
    const d = m && moveDifference(m, gameGen)
    return d ? [`${moveName(n)} (${d})`] : []
  })
  const loading = names.length - data.size
  return (
    <>
      {different.length > 0 && (
        <p className="text-xs text-amber-300/90 flex gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Your run uses Gen {moveGen} moves, but Showdown will use Gen {gameGen}'s. Different in your run: {different.join(', ')}.
          </span>
        </p>
      )}
      {loading > 0 && <p className="text-xs text-text-muted">Still comparing {loading} {loading === 1 ? 'move' : 'moves'} with Showdown's…</p>}
    </>
  )
}

function TeamText({ text, rows }: { text: string; rows: number }) {
  return (
    <textarea readOnly value={text} rows={rows} aria-label="Showdown team"
      onFocus={(e) => e.currentTarget.select()}
      className="w-full font-mono text-xs bg-elevated border border-border rounded p-2 text-text-primary resize-y focus:outline-none focus:border-border-light" />
  )
}

function TeambuilderLink() {
  return (
    <a href={SHOWDOWN_TEAMBUILDER} target="_blank" rel="noreferrer"
      className="ml-auto text-xs inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
      Open Showdown teambuilder <ExternalLink className="w-3 h-3" />
    </a>
  )
}

function HowTo({ format }: { format: string }) {
  return (
    <p className="text-[11px] text-text-muted leading-relaxed">
      In Showdown's Teambuilder, choose <b className="text-text-secondary">New Team</b> and paste the team or its PokéPaste link
      into <b className="text-text-secondary">Import from text or URL</b>. The link also names the team and sets its format
      to {format}, which allows any level. Anyone with a PokéPaste link can see the team.
    </p>
  )
}
