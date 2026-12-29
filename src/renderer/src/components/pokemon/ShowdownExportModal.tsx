import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Check, Copy, ExternalLink, Link2, AlertTriangle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { useAppStore } from '../../store/appStore'
import { liveSupported } from '../../data/games'
import { useLivePlayer } from '../../hooks/useLive'
import { getPokemonAbilities, type ResolvedPokemon } from '../../api/pokeapi'
import { recentLevelUpMovesFor } from '../../utils/moveUtils'
import { customGameFormat, showdownTeamText, type ShowdownSet } from '../../utils/showdown'
import { formatPokemonName } from '../../utils/cn'
import { cn } from '../../utils/cn'
import type { Catch, PartySlot, Player } from '../../types'

const SHOWDOWN_TEAMBUILDER = 'https://play.pokemonshowdown.com/teambuilder'

/**
 * A player's half of the party as Pokémon Showdown team text, to copy into its
 * teambuilder or upload to PokéPaste (whose link Showdown imports too, with
 * the team's name and a custom game format).
 *
 * Pokémon read from the game (Live Game page) are exported exactly: species
 * and form, item, ability, level, nature, IVs, EVs, moves, gender, shininess
 * and friendship. The rest are filled in: the level cap, the 4 latest level-up
 * moves (after any given by hand) and their first ability.
 */
export function ShowdownExportModal({ open, onClose, players, partySlots, catchById, resolved, generation }: {
  open: boolean
  onClose: () => void
  players: Player[]
  partySlots: PartySlot[]
  catchById: Map<string, Catch>
  /** As they are now (not projected to the level cap) */
  resolved: Map<string, ResolvedPokemon>
  generation: number
}) {
  const { activeRun, levelCap } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, levelCap: s.levelCap })))
  const [livePlayer] = useLivePlayer(activeRun?.id ?? null, players)
  const withParty = players.filter((p) => partySlots.some((ps) => ps.player_id === p.id))
  const [chosen, setChosen] = useState<string | null>(null)
  const player = withParty.find((p) => p.id === chosen)
    ?? (livePlayer && withParty.some((p) => p.id === livePlayer.id) ? livePlayer : withParty[0])
    ?? null

  const { text, filledIn, missing } = useMemo(() => {
    const sets: ShowdownSet[] = []
    const filledIn: string[] = []
    let missing = 0
    if (!activeRun || !player) return { text: '', filledIn, missing }
    const catchMeta = activeRun.ruleset.catchMeta ?? {}
    const slots = partySlots.filter((ps) => ps.player_id === player.id).sort((a, b) => a.slot - b.slot)
    for (const ps of slots) {
      const c = catchById.get(ps.catch_id)
      const r = c ? resolved.get(c.id) : undefined
      if (!c || !r) { missing++; continue }
      const meta = catchMeta[c.id]
      const species = r.display.species?.name ?? r.display.name
      if (meta?.syncedAt) {
        sets.push({
          nickname: c.nickname, species, form: meta.form, gender: meta.gender, item: meta.item ?? null,
          ability: meta.ability ?? null, level: meta.level ?? c.level, shiny: meta.shiny, happiness: meta.happiness,
          nature: meta.nature ?? null, evs: meta.evs, ivs: meta.ivs, moves: meta.moves ?? [],
        })
        continue
      }
      const level = levelCap ?? c.level
      // Moves given by hand, after its latest level-up moves (in the order it learned them)
      const own = (meta?.moves ?? []).slice(0, 4)
      const room = 4 - own.length
      const learned = recentLevelUpMovesFor(r.display, activeRun.game, generation, level).filter((m) => !own.includes(m))
      const moves = [...(room > 0 ? learned.slice(-room) : []), ...own]
      sets.push({
        nickname: c.nickname, species, level, moves,
        ability: getPokemonAbilities(r.display, generation)[0]?.ability.name ?? null,
      })
      filledIn.push(c.nickname || formatPokemonName(r.display.name))
    }
    return { text: sets.length ? showdownTeamText(sets, generation) : '', filledIn, missing }
  }, [activeRun, player, partySlots, catchById, resolved, generation, levelCap])

  const [copied, setCopied] = useState<'team' | 'link' | null>(null)
  const [paste, setPaste] = useState<{ text: string; url: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setCopied(null); setError(null) }, [text])
  const link = paste?.text === text ? paste.url : null

  const copy = async (what: 'team' | 'link', value: string) => {
    await navigator.clipboard.writeText(value)
    setCopied(what)
    setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000)
  }

  const upload = async () => {
    if (!activeRun || !player || !text) return
    setUploading(true)
    setError(null)
    try {
      const url = await window.api.showdown.pokepaste({
        title: `${player.name} - ${activeRun.name}`.replace(/[|\\/]/g, ''),
        paste: text,
        notes: `Format: ${customGameFormat(generation)}`,
      })
      setPaste({ text, url })
    } catch (e) {
      setError(`Couldn't create a PokéPaste link: ${(e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
    } finally {
      setUploading(false)
    }
  }

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose() }} title="Export to Showdown" size="lg"
      description="Your party as a Pokémon Showdown team, for battling it there.">
      <div className="space-y-3">
        {withParty.length > 1 && (
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Player">
            {withParty.map((p) => (
              <button key={p.id} onClick={() => setChosen(p.id)}
                className={cn('text-xs px-3 py-1 rounded border transition-colors',
                  p.id === player?.id ? 'border-accent-teal bg-accent-teal/15 text-text-primary' : 'border-border text-text-muted hover:text-text-secondary')}>
                {p.name}
              </button>
            ))}
          </div>
        )}

        {filledIn.length > 0 && (
          <p className="text-xs text-amber-300/90 flex gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Not read from the game: {filledIn.join(', ')}. {filledIn.length === 1 ? 'It has' : 'They have'} the level cap
              {levelCap ? ` (Lv. ${levelCap})` : ''}, the latest level-up moves and the first ability, with no item, nature, IVs or EVs.
              {liveSupported(activeRun) && `Connect the game on the Live Game page to export ${filledIn.length === 1 ? 'it' : 'them'} exactly.`}
            </span>
          </p>
        )}
        {missing > 0 && <p className="text-xs text-text-muted">Still loading {missing} Pokémon…</p>}

        <textarea readOnly value={text} rows={14} aria-label="Showdown team"
          onFocus={(e) => e.currentTarget.select()}
          className="w-full font-mono text-xs bg-elevated border border-border rounded p-2 text-text-primary resize-y focus:outline-none focus:border-border-light" />

        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" onClick={() => copy('team', text)} disabled={!text} className="bg-accent-teal hover:bg-teal-500 focus:ring-accent-teal">
            {copied === 'team' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'team' ? 'Copied' : 'Copy team'}
          </Button>
          <Button size="sm" variant="secondary" onClick={upload} loading={uploading} disabled={!text || !!link}>
            {!uploading && <Link2 className="w-3.5 h-3.5" />} Create PokéPaste link
          </Button>
          <a href={SHOWDOWN_TEAMBUILDER} target="_blank" rel="noreferrer"
            className="ml-auto text-xs inline-flex items-center gap-1 text-text-secondary hover:text-text-primary">
            Open Showdown teambuilder <ExternalLink className="w-3 h-3" />
          </a>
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

        <p className="text-[11px] text-text-muted leading-relaxed">
          In Showdown's Teambuilder, choose <b className="text-text-secondary">New Team</b> and paste the team or its PokéPaste link
          into <b className="text-text-secondary">Import from text or URL</b>. The link also names the team and sets its format
          to [Gen {generation}] Custom Game, which allows any level. Anyone with a PokéPaste link can see the team.
        </p>
      </div>
    </Modal>
  )
}
