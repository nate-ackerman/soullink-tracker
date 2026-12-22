import { useEffect, useState } from 'react'
import { Candy } from 'lucide-react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import type { SaveStatus } from '../../env'
import { fileName, ipcMessage, type LaunchConfig } from './LaunchGame'

const doneKey = (runId: string) => `rare_candies_${runId}`

function ago(ms: number): string {
  const min = Math.floor((Date.now() - ms) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`
  return new Date(ms).toLocaleDateString()
}

/**
 * Once the run's game has a save: closes the emulator, puts 3 × 900 Rare
 * Candies in the save's Medicine pocket and opens the game again.
 */
export function RareCandies({ runId, gameId, runCreatedAt, config, system, onReopened }: {
  runId: string
  gameId: string
  runCreatedAt: string
  config: LaunchConfig
  system: 'ds' | '3ds'
  /** The game was closed and opened again (or that failed): connect to it anew */
  onReopened: () => void
}) {
  const [status, setStatus] = useState<SaveStatus | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backup, setBackup] = useState<string | null>(null)
  const [done, setDone] = useState(() => localStorage.getItem(doneKey(runId)) !== null)

  useEffect(() => {
    if (busy) return
    let stopped = false
    const look = () => window.api.game.saveStatus(config, gameId).then((s) => { if (!stopped) setStatus(s) }).catch(() => { /* try again next time */ })
    look()
    const timer = setInterval(look, 5000)
    return () => { stopped = true; clearInterval(timer) }
  }, [config, gameId, busy])

  async function add() {
    setConfirming(false)
    setBusy(true)
    setError(null)
    try {
      setBackup((await window.api.game.addCandies(config, gameId)).backup)
      localStorage.setItem(doneKey(runId), new Date().toISOString())
      setDone(true)
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      setBusy(false)
      onReopened()
    }
  }

  if (!status) return null
  const save = status.check?.ok ? status.check : null
  const emulator = fileName(config.emulator).replace(/\.(app|exe)$/i, '')
  // Every run of a 3DS game shares one save, so a new run starts out with the last one's
  const old = !!status.savedAt && status.savedAt < new Date(runCreatedAt).getTime()
  const about = save && status.savedAt ? `${save.trainer || 'No name'}'s save, ${ago(status.savedAt)}` : null

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 flex-wrap text-xs">
        {save && !(save.full && !busy) && (
          <Button size="sm" variant={old || done ? 'ghost' : 'secondary'} loading={busy} onClick={() => setConfirming(true)}>
            {!busy && <Candy className="w-3.5 h-3.5" />} {busy ? 'Adding Rare Candies…' : done ? 'Fill up Rare Candies' : 'Add 3 × 900 Rare Candies'}
          </Button>
        )}
        {save?.full && !busy && <span className="flex items-center gap-1.5 text-green-400"><Candy className="w-3.5 h-3.5" /> 3 × 900 Rare Candies are in the save</span>}
        {about && <span className="text-text-muted" title={status.path ?? undefined}>{about}</span>}
        {!status.path && (
          <span className="text-text-muted">
            {config.save
              ? `There's no file at the save location you chose (${fileName(config.save)}).`
              : <>To add Rare Candies, save in the game first.{system === 'ds' && ' If you already have and this doesn\'t change within 10 seconds, close RetroArch: it may only write the save then.'}</>}
          </span>
        )}
      </div>
      {status.check && !status.check.ok && <p className="text-xs text-text-muted" title={status.path ?? undefined}>Rare Candies: {status.check.reason}</p>}
      {save && old && !save.full && <p className="text-xs text-amber-400">This save is older than the run, so it may be another run's. Start a new game and save first.</p>}
      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
      {backup && !error && <p className="text-[11px] text-text-muted break-all">The save from before is kept at {backup}</p>}

      <Modal open={confirming} onOpenChange={setConfirming} title="Add Rare Candies?" size="sm">
        <div className="space-y-3 text-sm text-text-secondary">
          <p>This closes {emulator}, puts 3 slots of 900 Rare Candies in the Medicine pocket, and opens the game again.</p>
          <p className="text-amber-400">Anything you've done since you last saved in the game will be lost.</p>
          {about && <p className="text-xs text-text-muted">{about}{old && '. It\'s older than this run, so check it\'s the right one.'}</p>}
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button onClick={add}>Close, add and reopen</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
