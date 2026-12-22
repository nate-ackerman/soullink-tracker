import { useState } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/appStore'
import { Button } from './ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from './ui/Card'
import { Modal } from './ui/Modal'

const count = (n: number, one: string, many = `${one}s`) => (n ? [`${n} ${n === 1 ? one : many}`] : [])

/** Starts the active run over: empties it, keeping its players and settings */
export function ResetRun() {
  const { run, catches, soulLinks, partySlots, battles, savedParties, notes, resetRun } = useAppStore(useShallow((s) => ({
    run: s.activeRun, catches: s.catches, soulLinks: s.soulLinks, partySlots: s.partySlots, battles: s.battleRecords, savedParties: s.savedParties, notes: s.notes, resetRun: s.resetRun,
  })))
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backup, setBackup] = useState<string | null>(null)
  if (!run) return null

  const has = [
    ...count(catches.length, 'encounter'), ...count(soulLinks.length, 'soul link'), ...count(partySlots.length, 'Pokémon in parties', 'Pokémon in parties'),
    ...count(battles.length, 'fight'), ...count(savedParties.length, 'saved party', 'saved parties'), ...count(notes.length, 'note'),
  ]
  const empty = !has.length && run.status === 'active'

  async function reset() {
    setBusy(true)
    setError(null)
    setBackup(null)
    try {
      setBackup(await resetRun(run!.id))
      setConfirming(false)
    } catch (err) {
      setError((err as Error).message.replace(/Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Reset Run</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-text-muted">
          Start this run over: removes its encounters, soul links, parties, fights and notes. Its players, settings and file locations stay.
        </p>
        <Button variant="secondary" onClick={() => { setError(null); setConfirming(true) }} disabled={empty}><RotateCcw className="w-4 h-4" /> Reset Run</Button>
        {backup ? (
          <div className="space-y-1" role="status">
            <p className="text-xs text-green-400">The run is reset. What was in it is saved in a file: import it on the Home screen to get it back as a separate run.</p>
            <p className="text-[11px] text-text-muted break-all select-text">{backup}</p>
            <Button size="sm" variant="ghost" onClick={() => window.api.runs.showBackup(backup)}>Show file</Button>
          </div>
        ) : empty && <p className="text-xs text-text-muted">There's nothing in this run to remove.</p>}
      </CardContent>

      <Modal open={confirming} onOpenChange={(o) => { if (!busy) setConfirming(o) }} title={`Reset ${run.name}?`} size="sm">
        <div className="space-y-3 text-sm text-text-secondary">
          {has.length > 0 && <p>This removes {has.length > 1 ? `${has.slice(0, -1).join(', ')} and ${has[has.length - 1]}` : has[0]}.</p>}
          {run.status !== 'active' && <p>The run goes back to active.</p>}
          {run.collaborative && <p className="text-amber-400">This is a shared run, so it's reset for everyone in it.</p>}
          <p>The players, settings and file locations stay. A backup is saved on this computer first. Your game and its save aren't changed.</p>
          {error && <p className="flex items-start gap-1.5 text-xs text-red-400" role="alert"><AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {error}</p>}
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={reset} loading={busy}>{run.collaborative ? 'Reset for everyone' : 'Reset Run'}</Button>
          </div>
        </div>
      </Modal>
    </Card>
  )
}
