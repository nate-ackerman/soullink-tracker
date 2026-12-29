import { useEffect, useState } from 'react'
import { Dices, FolderOpen } from 'lucide-react'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Switch } from '../ui/Switch'
import type { Randomized } from '../../env'
import { fileName, ipcMessage, type LaunchConfig } from './LaunchGame'

interface Setup { jar: string; settings: string; source: string; folder: string; replaceMoves: boolean; log: boolean }

type Path = 'jar' | 'settings' | 'source' | 'folder'

// This computer's paths. The settings and clean game are the last used for this game; the randomizer and folder are the same for all
const KEY = 'randomizer_setup'
const gameKey = (gameId: string) => `${KEY}_${gameId}`

function load(gameId: string): Setup {
  const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {} } catch { return {} } }
  return { jar: '', settings: '', source: '', folder: '', replaceMoves: true, log: true, ...read(KEY), ...read(gameKey(gameId)) }
}

function remember(gameId: string, { jar, settings, source, folder, replaceMoves, log }: Setup) {
  localStorage.setItem(KEY, JSON.stringify({ jar, settings, folder, replaceMoves, log }))
  localStorage.setItem(gameKey(gameId), JSON.stringify({ settings, source }))
}

const FVX = 'https://github.com/upr-fvx/universal-pokemon-randomizer-fvx/releases'
const ZX = 'https://github.com/Ajarmar/universal-pokemon-randomizer-zx/releases/download/v4.6.1/PokeRandoZX-v4_6_1.zip'

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="text-accent-teal hover:underline" href={href} target="_blank" rel="noreferrer">{children}</a>
}

/** Makes the run's game with the player's own randomizer: a new file, from a clean one and a settings file */
export function RandomizeGame({ runName, marked, gameId, system, config, launcher, onRandomized, onSetUp }: {
  runName: string
  /** The run is marked as randomized */
  marked: boolean
  gameId: string
  system: 'ds' | '3ds'
  config: LaunchConfig | null
  /** The emulator it would be launched with, which knows where its save is */
  launcher: () => Promise<LaunchConfig | null>
  /** Resolves to false if the emulator still has to be set up */
  onRandomized: (game: string) => Promise<boolean>
  onSetUp: (game: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [setup, setSetup] = useState<Setup>(() => load(gameId))
  const [name, setName] = useState('')
  const [seed, setSeed] = useState('')
  /** 3DS: not remembered, as leaving it off by accident would open another run's save */
  const [newSave, setNewSave] = useState(true)
  const [download, setDownload] = useState<{ version: string; url: string } | null>(null)
  /** Which randomizer the chosen .jar is: only FVX can be given a seed */
  const [kind, setKind] = useState<'fvx' | 'zx' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<(Randomized & { ready: boolean }) | null>(null)

  const jar = setup.jar.trim()
  const source = setup.source.trim()
  const cleanFolder = /[\\/]/.test(source) ? source.replace(/[\\/][^\\/]*$/, '') : ''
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
    setName('')
    setSeed('')
    setNewSave(true)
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

  async function pick(field: Path) {
    const path = await window.api.game.pick(({ jar: 'randomizer', settings: 'settings', source: 'clean', folder: 'folder' } as const)[field], setup[field] || (field === 'folder' ? cleanFolder : '') || undefined)
    if (path) setSetup((s) => ({ ...s, [field]: path }))
  }

  async function randomize() {
    setBusy(true)
    setError(null)
    remember(gameId, setup)
    try {
      const made = await window.api.game.randomize({ ...setup, folder: setup.folder.trim() || undefined, name: name.trim() || undefined, seed: kind === 'fvx' ? seed.trim() || undefined : undefined, newSave: system === '3ds' && newSave, runName, gameId, launch: (await launcher()) ?? undefined })
      setDone({ ...made, ready: await onRandomized(made.game) })
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const field = (name: Path, label: string, hint: string, placeholder?: string) => (
    <div className="flex items-end gap-2">
      <div className="flex-1 min-w-0">
        <Input label={label} hint={hint} value={setup[name]} onChange={(e) => setSetup({ ...setup, [name]: e.target.value })} disabled={busy} placeholder={placeholder} spellCheck={false} />
      </div>
      <Button variant="secondary" size="sm" className="mb-5" onClick={() => pick(name)} disabled={busy} aria-label={`Browse for ${label.toLowerCase()}`}><FolderOpen className="w-3.5 h-3.5" /> Browse</Button>
    </div>
  )

  return (
    <>
      <Button size="sm" variant="ghost" onClick={start}><Dices className="w-3.5 h-3.5" /> Randomize a new game</Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) close() }} title="Randomize a new game">
        {/* The form scrolls in a short window; the buttons and any error stay in view */}
        <div className="space-y-3 text-sm text-text-secondary flex-1 min-h-0 overflow-y-auto -mx-4 px-4 pb-1">
          {done ? (
            <>
              <p className="text-green-400 break-words">Done: {fileName(done.game)}{done.ready ? ' is now this run\'s game on this computer.' : ' is ready. Next, set up the emulator to launch it with.'}</p>
              {done.replaced !== null && <p>{done.replaced ? `Dragon Rage and Sonic Boom were replaced in ${done.replaced} ${done.replaced === 1 ? 'place' : 'places'}.` : 'Dragon Rage and Sonic Boom weren\'t anywhere in it.'}</p>}
              {done.notes.map((n) => <p key={n} className="text-xs text-amber-400">{n}</p>)}
              {done.seed && <p>Seed: <b className="text-text-primary select-text">{done.seed}</b>. Anyone who enters it with the same randomizer version, settings file and clean game should get the same game.</p>}
              {!marked && <p>This run isn't marked as randomized. You can turn that on in the run's Settings, so learnsets that no longer apply are hidden.</p>}
              {done.oldSave && <p className="text-xs text-text-muted break-all">The save from before was moved to {done.oldSave}</p>}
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
              {field('source', 'Clean game', system === 'ds' ? 'An .nds file that isn\'t randomized yet.' : 'A decrypted .3ds, .cci, .cxi or .cia file that isn\'t randomized yet.')}
              <Input label="New game's name" hint="If there's already a game by that name, a number is added." value={name} onChange={(e) => setName(e.target.value)} placeholder={cleanFolder ? `${fileName(source).replace(/\.(nds|3ds|cci|cxi|cia)$/i, '')} - ${runName}` : `Clean game's name - ${runName}`} disabled={busy} maxLength={100} spellCheck={false} />
              {field('folder', 'Save in', 'Leave empty for the clean game\'s folder.', cleanFolder || 'The clean game\'s folder')}
              {kind === 'fvx' && (
                <Input label="Seed (optional)" hint="The same number makes the same game. Leave empty for a new one." value={seed} onChange={(e) => setSeed(e.target.value)} disabled={busy} inputMode="numeric" spellCheck={false} />
              )}
              <Switch id="randomize-moves" label="Replace Dragon Rage & Sonic Boom" checked={setup.replaceMoves} onCheckedChange={(v) => setSetup({ ...setup, replaceMoves: v })} disabled={busy} />
              {system === '3ds' && (
                <Switch id="randomize-save" label="Start with a new save" description={newSave ? 'All copies of a 3DS game share one save. The current one is moved to the tracker\'s backups. Close the emulator first.' : 'All copies of a 3DS game share one save, so the new game will open the current one.'} checked={newSave} onCheckedChange={setNewSave} disabled={busy} />
              )}
              <Switch id="randomize-log" label="Save the randomizer's log" description="Lists everything randomized, so it has spoilers." checked={setup.log} onCheckedChange={(v) => setSetup({ ...setup, log: v })} disabled={busy} />
            </>
          )}
        </div>
        <div className="shrink-0 border-t border-border -mx-4 px-4 pt-3 space-y-3 text-sm text-text-secondary">
          {config && !done && <p className="text-xs text-amber-400 break-words">This run launches {fileName(config.game)} now. The new game replaces it here{system === 'ds' ? ' and starts without a save; the old file and its save stay where they are.' : '; the old file stays where it is.'}</p>}
          {busy && <p role="status">Randomizing. This can take {system === 'ds' ? 'a minute or two' : 'several minutes for a 3DS game'}…</p>}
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
