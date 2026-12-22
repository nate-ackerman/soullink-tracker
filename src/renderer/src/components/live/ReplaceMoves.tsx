import { useState } from 'react'
import { Replace } from 'lucide-react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { usePokemonById } from '../../api/pokeapi'
import type { MoveChange, MoveScan } from '../../env'
import { fileName, ipcMessage, type LaunchConfig } from './LaunchGame'

const SOURCE = { level: '', egg: 'egg move', trainer: 'trainers\'', tm: 'TM', tutor: 'move tutor' }

function SpeciesName({ id }: { id: number }) {
  const { data } = usePokemonById(id)
  if (!id) return <>Another form</>
  return <span className="capitalize">{data?.name.replace(/-/g, ' ') ?? `#${id}`}</span>
}

/** One line per Pokémon (or TM…) and replacement, however many places it's in */
function groups(changes: MoveChange[]) {
  const out = new Map<string, { change: MoveChange; places: string[] }>()
  for (const c of changes) {
    const key = [c.species ?? c.where, c.species === undefined ? c.tm : '', c.from, c.to].join('|')
    const place = c.where === 'level' ? `Lv. ${c.level}` : c.where === 'tm' ? `TM${String(c.tm).padStart(2, '0')}` : SOURCE[c.where]
    const g = out.get(key) ?? { change: c, places: [] }
    if (!g.places.includes(place)) g.places.push(place)
    out.set(key, g)
  }
  return [...out.values()].sort((a, b) => (a.change.species ?? 9999) - (b.change.species ?? 9999))
}

/** Takes Dragon Rage and Sonic Boom out of the run's DS game file, after showing what changes */
export function ReplaceMoves({ config }: { config: LaunchConfig }) {
  const [open, setOpen] = useState(false)
  const [scan, setScan] = useState<MoveScan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ backup: string; count: number } | null>(null)

  async function look() {
    setOpen(true)
    setScan(null)
    setError(null)
    setDone(null)
    try { setScan(await window.api.game.scanMoves(config)) } catch (err) { setError(ipcMessage(err)) }
  }

  async function replace() {
    setBusy(true)
    setError(null)
    try { setDone(await window.api.game.replaceMoves(config)) } catch (err) { setError(ipcMessage(err)) } finally { setBusy(false) }
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={look}><Replace className="w-3.5 h-3.5" /> Replace Dragon Rage & Sonic Boom</Button>
      <Modal open={open} onOpenChange={(o) => { if (!busy) setOpen(o) }} title="Replace Dragon Rage & Sonic Boom">
        <div className="space-y-3 text-sm text-text-secondary">
          {done ? (
            <>
              <p className="text-green-400">Done: {done.count} {done.count === 1 ? 'place' : 'places'} changed in {fileName(config.game)}.</p>
              <p>It takes effect the next time you open the game. Pokémon you already have keep the moves they know.</p>
              <p className="text-xs text-text-muted break-all">The original is kept at {done.backup}</p>
            </>
          ) : scan ? (
            scan.changes.length === 0 ? (
              <p>{scan.notes.length ? 'Neither move was found in the parts that could be checked.' : 'Neither move is learned anywhere in this game file.'}</p>
            ) : (
              <>
                <p>These change in <b className="text-text-primary">{fileName(config.game)}</b>. The original is kept beside it.</p>
                <ul className="max-h-72 overflow-y-auto rounded-md border border-border divide-y divide-border text-xs" aria-label="Changes">
                  {groups(scan.changes).map(({ change: c, places }, i) => (
                    <li key={i} className="flex items-center gap-2 px-2.5 py-1.5">
                      <span className="w-28 shrink-0 truncate text-text-primary">{c.species !== undefined ? <SpeciesName id={c.species} /> : c.where === 'tm' ? places[0] : 'Move tutor'}</span>
                      <span className="flex-1">{c.from} → <b className="text-text-primary">{c.to}</b></span>
                      {c.species !== undefined && <span className="text-text-muted">{places.join(', ')}</span>}
                    </li>
                  ))}
                </ul>
                {scan.changes.some((c) => c.where === 'tm') && <p className="text-xs text-text-muted">A changed TM teaches the new move, but its description in the bag still describes the old one.</p>}
              </>
            )
          ) : !error && <p>Looking through {fileName(config.game)}…</p>}
          {scan && !done && scan.notes.map((n) => <p key={n} className="text-xs text-amber-400">{n}</p>)}
          {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>{done || !scan?.changes.length ? 'Close' : 'Cancel'}</Button>
            {!done && !!scan?.changes.length && <Button onClick={replace} loading={busy}>Replace in the game file</Button>}
          </div>
        </div>
      </Modal>
    </>
  )
}
