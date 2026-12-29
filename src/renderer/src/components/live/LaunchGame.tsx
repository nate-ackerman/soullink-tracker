import { useEffect, useState } from 'react'
import { Play, Settings2, FolderOpen, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { RareCandies } from './RareCandies'
import { ReplaceMoves } from './ReplaceMoves'
import { RandomizeGame } from './RandomizeGame'

export interface LaunchConfig {
  emulator: string
  core?: string
  game: string
  /** Its save file, if it isn't where the emulator usually keeps it */
  save?: string
}

type System = 'ds' | '3ds'
type Kind = 'emulator' | 'core' | 'game' | 'save'

// Paths are this computer's, so they're kept here (per run), not in the run, which a shared run sends to everyone
const runKey = (runId: string) => `launch_game_${runId}`
const lastKey = (system: System) => `launch_game_last_${system}`

function load(key: string): LaunchConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null')
    return v && typeof v.emulator === 'string' && typeof v.game === 'string' ? v : null
  } catch {
    return null
  }
}

/** The run's game file on this computer, if it's set up */
export const gameFileOf = (runId: string): string | undefined => load(runKey(runId))?.game || undefined

export const fileName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** An error from the main process, without Electron's wrapping */
export const ipcMessage = (err: unknown) => String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Starts the run's game in its emulator (RetroArch with a core, or Citra /
 * Azahar), then `onLaunched` (the Live page connects). Set up once per run on
 * each computer.
 */
export function LaunchGame({ runId, runName, randomized, gameId, runCreatedAt, system, onLaunched, onReopened }: {
  runId: string
  runName: string
  /** The run is marked as randomized */
  randomized: boolean
  gameId: string
  runCreatedAt: string
  system: System
  onLaunched: () => void
  /** The game was closed and opened again, to change its save */
  onReopened: () => void
}) {
  const [config, setConfig] = useState<LaunchConfig | null>(() => load(runKey(runId)))
  const [draft, setDraft] = useState<LaunchConfig | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [foundSave, setFoundSave] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState(runId)
  if (loadedFor !== runId) {
    setLoadedFor(runId)
    setConfig(load(runKey(runId)))
    setDraft(null)
    setError(null)
  }

  async function edit(game?: string) {
    setError(null)
    // A new launch starts from the last one used on this computer, then the usual install places
    // (but not its save file, which is another game's)
    const start: LaunchConfig = config ?? { ...(load(lastKey(system)) ?? { emulator: '', core: '', game: '' }), save: undefined }
    if (game) Object.assign(start, { game, save: undefined })
    setDraft(start)
    if (!start.emulator || (system === 'ds' && !start.core)) {
      const found = await window.api.game.defaults(system)
      setDraft((d) => d && {
        ...d,
        emulator: d.emulator || found.emulator || '',
        core: system === 'ds' ? d.core || found.core || '' : d.core,
      })
    }
  }

  async function pick(kind: Kind) {
    const path = await window.api.game.pick(kind, draft?.[kind] || (kind === 'save' ? foundSave : null) || undefined)
    if (path) setDraft((d) => d && { ...d, [kind]: path })
  }

  function save() {
    if (!draft) return
    const clean: LaunchConfig = { emulator: draft.emulator.trim(), core: draft.core?.trim() || undefined, game: draft.game.trim(), save: draft.save?.trim() || undefined }
    store(clean)
    setDraft(null)
  }

  function store(clean: LaunchConfig) {
    localStorage.setItem(runKey(runId), JSON.stringify(clean))
    localStorage.setItem(lastKey(system), JSON.stringify(clean))
    setConfig(clean)
  }

  /** How this run's games are launched, as far as it's known: as set up, or as another run's are, or with what's installed */
  async function launcher(): Promise<LaunchConfig | null> {
    const known = config ?? load(lastKey(system))
    if (known) return known
    const found = await window.api.game.defaults(system)
    return found.emulator && (found.core || system === '3ds') ? { emulator: found.emulator, core: found.core, game: '' } : null
  }

  /** Makes a new game this run's; false if the emulator isn't known yet, so that has to be set up first */
  async function adopt(game: string): Promise<boolean> {
    const base = await launcher()
    if (!base) return false
    // A save chosen by hand belongs to the game before this one
    store({ ...base, game, save: undefined })
    return true
  }

  async function launch() {
    if (!config) return
    setBusy(true)
    setError(null)
    try {
      await window.api.game.launch(config)
      onLaunched()
    } catch (err) {
      setError(ipcMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Where the save is, for the setup being filled in: shown in the empty field
  const lookFor = draft && !draft.save?.trim() && draft.emulator.trim() && draft.game.trim() ? JSON.stringify({ ...draft, save: undefined }) : null
  useEffect(() => {
    setFoundSave(null)
    if (!lookFor) return
    let stopped = false
    const timer = setTimeout(() => window.api.game.saveStatus(JSON.parse(lookFor), gameId).then((s) => { if (!stopped) setFoundSave(s.path) }).catch(() => { /* left to be found later */ }), 300)
    return () => { stopped = true; clearTimeout(timer) }
  }, [lookFor, gameId])

  if (draft) {
    const field = (kind: Kind, label: string, hint: string, placeholder?: string) => (
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <Input label={label} hint={hint} value={draft[kind] ?? ''} onChange={(e) => setDraft({ ...draft, [kind]: e.target.value })} placeholder={placeholder} spellCheck={false} />
        </div>
        <Button variant="secondary" size="sm" className="mb-5" onClick={() => pick(kind)}><FolderOpen className="w-3.5 h-3.5" /> Browse</Button>
      </div>
    )
    return (
      <div role="group" className="rounded-md border border-border bg-elevated/40 p-3 space-y-2" aria-label="Game launch setup">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-text-secondary">Launch the game from here</p>
          <button onClick={() => setDraft(null)} className="text-text-muted hover:text-text-primary" aria-label="Close game launch setup"><X className="w-4 h-4" /></button>
        </div>
        {system === 'ds' ? (
          <>
            {field('emulator', 'Emulator', 'RetroArch (the app, or retroarch.exe on Windows).')}
            {field('core', 'RetroArch core', 'melonDS DS: melondsds_libretro (.dylib on a Mac, .dll on Windows). Leave empty for a standalone emulator.')}
          </>
        ) : (
          field('emulator', 'Emulator', 'Citra or Azahar (the app, or its .exe on Windows).')
        )}
        {field('game', 'Game file', system === 'ds' ? 'Your .nds file for this run.' : 'Your .3ds, .cci or .cxi file for this run.')}
        {field('save', 'Save file', foundSave
          ? 'Found. Leave this empty to keep using it, or choose another.'
          : 'Leave this empty: it\'s found by itself once you\'ve saved in the game. Used to add Rare Candies.', foundSave ?? 'Found by itself')}
        <p className="text-[11px] text-text-muted">Saved on this computer only, for this run. {system === 'ds' && 'Launching through RetroArch turns on its network commands, so Live Game can connect.'}</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={!draft.emulator.trim() || !draft.game.trim()}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        {config ? (
          <>
            <Button onClick={launch} loading={busy} title={`Starts ${fileName(config.emulator)} with ${fileName(config.game)}, then connects`}>
              <Play className="w-4 h-4" /> Launch game
            </Button>
            <span className="text-xs text-text-muted truncate max-w-xs" title={config.game}>{fileName(config.game)}</span>
            <Button variant="ghost" size="sm" onClick={() => edit()} aria-label="Change how the game is launched"><Settings2 className="w-3.5 h-3.5" /> Change</Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => edit()}><Play className="w-3.5 h-3.5" /> Set up game launch</Button>
        )}
      </div>
      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
      {config && <RareCandies key={runId} runId={runId} gameId={gameId} runCreatedAt={runCreatedAt} config={config} system={system} onReopened={onReopened} />}
      <RandomizeGame key={`randomize-${runId}`} runName={runName} marked={randomized} gameId={gameId} system={system} config={config} launcher={launcher} onRandomized={adopt} onSetUp={edit} />
      {config && <ReplaceMoves key={`moves-${runId}`} config={config} />}
    </div>
  )
}
