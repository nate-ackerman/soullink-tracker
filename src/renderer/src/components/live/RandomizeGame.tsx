import { useEffect, useState } from 'react'
import { Dices, FolderOpen } from 'lucide-react'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Switch } from '../ui/Switch'
import type { Randomized } from '../../env'
import { fileName, ipcMessage, type LaunchConfig } from './LaunchGame'

interface Setup { jar: string; settings: string; source: string; replaceMoves: boolean; log: boolean }

// This computer's paths. The settings and clean game are the last used for this game; the randomizer is the same for all
const KEY = 'randomizer_setup'
const gameKey = (gameId: string) => `${KEY}_${gameId}`

function load(gameId: string): Setup {
  const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {} } catch { return {} } }
  return { jar: '', settings: '', source: '', replaceMoves: true, log: true, ...read(KEY), ...read(gameKey(gameId)) }
}

function remember(gameId: string, { jar, settings, source, replaceMoves, log }: Setup) {
  localStorage.setItem(KEY, JSON.stringify({ jar, settings, replaceMoves, log }))
  localStorage.setItem(gameKey(gameId), JSON.stringify({ settings, source }))
}

const FVX = 'https://github.com/upr-fvx/universal-pokemon-randomizer-fvx/releases'
const ZX = 'https://github.com/Ajarmar/universal-pokemon-randomizer-zx/releases/download/v4.6.1/PokeRandoZX-v4_6_1.zip'

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="text-accent-teal hover:underline" href={href} target="_blank" rel="noreferrer">{children}</a>
}

/** Makes the run's game with the player's own randomizer: a new file, from a clean one and a settings file */
export function RandomizeGame({ runName, marked, gameId, config, onRandomized, onSetUp }: {
  runName: string
  /** The run is marked as randomized */
  marked: boolean
  gameId: string
  config: LaunchConfig | null
  /** Resolves to false if the emulator still has to be set up */
  onRandomized: (game: string) => Promise<boolean>
  onSetUp: (game: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [setup, setSetup] = useState<Setup>(() => load(gameId))
  const [seed, setSeed] = useState('')
  const [download, setDownload] = useState<{ version: string; url: string } | null>(null)
  /** Which randomizer the chosen .jar is: only FVX can be given a seed */
  const [kind, setKind] = useState<'fvx' | 'zx' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<(Randomized & { ready: boolean }) | null>(null)

  const jar = setup.jar.trim()
  useEffect(() => {
    if (!open) return
    window.api.game.randomizerDownload().then(setDownload).catch(() => { /* the link to all versions is still there */ })
  }, [open])
  useEffect(() => {
    setKind(null)
    if (!open || !jar) return
    let stopped = false
    const timer = setTimeout(() => window.api.game.randomizerKind(jar).then((k) => { if (!stopped) setKind(k) }).catch(() => { /* it's checked again when it's used */ }), 200)
    return () => { stopped = true; clearTimeout(timer) }
  }, [open, jar])

  function start() {
    setSeed('')
    setSetup(load(gameId))
    setError(null)
    setDone(null)
    setOpen(true)
  }

  function close() {
    if (busy) return
    setOpen(false)
    if (done && !done.ready) onSetUp(done.game)
  }

  async function pick(field: 'jar' | 'settings' | 'source') {
    const path = await window.api.game.pick(field === 'jar' ? 'randomizer' : field === 'source' ? 'clean' : 'settings', setup[field] || undefined)
    if (path) setSetup((s) => ({ ...s, [field]: path }))
  }

  async function randomize() {
    setBusy(true)
    setError(null)
    remember(gameId, setup)
    try {
      const made = await window.api.game.randomize({ ...setup, seed: kind === 'fvx' ? seed.trim() || undefined : undefined, runName, gameId, launch: config ?? undefined })
      setDone({ ...made, ready: await onRandomized(made.game) })
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const field = (name: 'jar' | 'settings' | 'source', label: string, hint: string) => (
    <div className="flex items-end gap-2">
      <div className="flex-1 min-w-0">
        <Input label={label} hint={hint} value={setup[name]} onChange={(e) => setSetup({ ...setup, [name]: e.target.value })} disabled={busy} spellCheck={false} />
      </div>
      <Button variant="secondary" size="sm" className="mb-5" onClick={() => pick(name)} disabled={busy} aria-label={`Browse for ${label.toLowerCase()}`}><FolderOpen className="w-3.5 h-3.5" /> Browse</Button>
    </div>
  )

  return (
    <>
      <Button size="sm" variant="ghost" onClick={start}><Dices className="w-3.5 h-3.5" /> Randomize a new game</Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) close() }} title="Randomize a new game">
        <div className="space-y-3 text-sm text-text-secondary">
          {done ? (
            <>
              <p className="text-green-400 break-words">Done: {fileName(done.game)}{done.ready ? ' is now this run\'s game on this computer.' : ' is ready. Next, set up the emulator to launch it with.'}</p>
              {done.replaced !== null && <p>{done.replaced ? `Dragon Rage and Sonic Boom were replaced in ${done.replaced} ${done.replaced === 1 ? 'place' : 'places'}.` : 'Dragon Rage and Sonic Boom weren\'t anywhere in it.'}</p>}
              {done.notes.map((n) => <p key={n} className="text-xs text-amber-400">{n}</p>)}
              {done.seed && <p>Seed: <b className="text-text-primary select-text">{done.seed}</b>. Anyone who enters it with the same randomizer version, settings file and clean game should get the same game.</p>}
              {!marked && <p>This run isn't marked as randomized. You can turn that on in the run's Settings, so learnsets that no longer apply are hidden.</p>}
              <p className="text-xs text-text-muted break-all">Saved at {done.game}{done.log && <>. The log beside it has spoilers.</>}</p>
            </>
          ) : (
            <>
              <p>Runs your copy of the <Link href={FVX}>Universal Pokémon Randomizer FVX</Link>. Your clean game isn't changed.</p>
              {field('jar', 'Randomizer', 'UPR-FVX.jar or PokeRandoZX.jar, not a launcher.')}
              {!jar && (
                <p className="text-xs">Don't have it? <Link href={download?.url ?? FVX}>Download FVX{download && ` ${download.version}`}</Link>, unzip it, then choose UPR-FVX.jar from that folder. <Link href={ZX}>ZX 4.6.1</Link> works too, but needs <Link href="https://adoptium.net">Java</Link> installed.</p>
              )}
              {field('settings', 'Settings file', 'Your group\'s .rnqs, made in this randomizer.')}
              {field('source', 'Clean game', 'Not randomized yet. The new game goes beside it.')}
              {kind === 'fvx' && (
                <Input label="Seed (optional)" hint="Enter the same number as someone else to get the same game. Leave empty for a new one." value={seed} onChange={(e) => setSeed(e.target.value)} disabled={busy} inputMode="numeric" spellCheck={false} />
              )}
              <Switch id="randomize-moves" label="Replace Dragon Rage & Sonic Boom" checked={setup.replaceMoves} onCheckedChange={(v) => setSetup({ ...setup, replaceMoves: v })} disabled={busy} />
              <Switch id="randomize-log" label="Save the randomizer's log" description="A text file with everything that was randomized, so it has spoilers." checked={setup.log} onCheckedChange={(v) => setSetup({ ...setup, log: v })} disabled={busy} />
              {config && <p className="text-xs text-amber-400 break-words">This run launches {fileName(config.game)} now. The new game replaces it here and starts without a save; the old file and its save stay where they are.</p>}
              {busy && <p role="status">Randomizing. This can take a minute or two…</p>}
            </>
          )}
          {error && <p className="text-xs text-red-400 break-words" role="alert">{error}</p>}
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={close} disabled={busy}>{done ? (done.ready ? 'Close' : 'Set up the emulator') : 'Cancel'}</Button>
            {!done && <Button onClick={randomize} loading={busy} disabled={!setup.jar.trim() || !setup.settings.trim() || !setup.source.trim()}>Randomize</Button>}
          </div>
        </div>
      </Modal>
    </>
  )
}
