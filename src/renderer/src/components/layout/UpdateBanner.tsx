import { useEffect, useState } from 'react'
import { Download, RefreshCw, X, ExternalLink } from 'lucide-react'
import type { UpdateState } from '../../types/update'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'

/** The updater's state, kept current */
export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    if (!window.api?.update) return
    let live = true
    window.api.update.getState().then((s) => { if (live) setState(s) })
    const off = window.api.update.onState(setState)
    return () => { live = false; off() }
  }, [])
  return state
}

const pct = (p: number | null) => `${Math.round((p ?? 0) * 100)}%`

/**
 * A strip above the page when a new version is out: downloading it, "Restart
 * to update" once it's ready, or a download link when it can't install itself.
 * "Later" hides it until the next version.
 */
export function UpdateBanner() {
  const state = useUpdateState()
  const [hiddenFor, setHiddenFor] = useState<string | null>(() => sessionStorage.getItem('update_hidden'))
  const [installing, setInstalling] = useState(false)
  if (!state?.version || hiddenFor === state.version) return null
  const show = state.status === 'downloading' || state.status === 'ready' || (state.status === 'available' && !state.canInstall)
  if (!show) return null
  const hide = () => { sessionStorage.setItem('update_hidden', state.version!); setHiddenFor(state.version) }

  return (
    <div role="status" aria-label="Update" className="flex items-center gap-3 px-4 py-2 border-b border-accent-teal/30 bg-accent-teal/10 text-xs text-text-primary">
      <Download className="w-4 h-4 text-accent-teal shrink-0" />
      {state.status === 'downloading' && <span>Downloading version {state.version}… {pct(state.progress)}</span>}
      {state.status === 'ready' && <span>Version {state.version} is ready to install.</span>}
      {state.status === 'available' && (
        <span>
          Version {state.version} is out.{state.message && <span className="text-text-secondary"> {state.message}</span>}
        </span>
      )}
      <span className="flex-1" />
      {state.status === 'ready' && (
        <Button size="sm" loading={installing} onClick={() => { setInstalling(true); window.api.update.install() }}>
          <RefreshCw className="w-3.5 h-3.5" /> Restart to update
        </Button>
      )}
      {state.status === 'available' && (
        <Button size="sm" variant="secondary" onClick={() => window.api.update.openPage()}>
          <ExternalLink className="w-3.5 h-3.5" /> Download
        </Button>
      )}
      {state.status !== 'downloading' && (
        <button onClick={hide} className="p-1 text-text-muted hover:text-text-primary" aria-label="Hide until the next version" title="Later">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}

/** Settings card: this version, and a button to look for a newer one now */
export function UpdateSettingsCard() {
  const state = useUpdateState()
  const [checking, setChecking] = useState(false)
  if (!state) return null
  const line = (() => {
    switch (state.status) {
      case 'checking': return 'Checking…'
      case 'current': return 'You have the latest version.'
      case 'downloading': return `Downloading version ${state.version}… ${pct(state.progress)}`
      case 'ready': return `Version ${state.version} is ready: restart to update.`
      case 'available': return `Version ${state.version} is out.${state.message ? ` ${state.message}` : ''}`
      case 'error': return state.message
      default: return 'Updates are checked when the tracker starts, and every few hours.'
    }
  })()
  return (
    <Card>
      <CardHeader><CardTitle>App updates</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-text-secondary">You're on version <span className="font-semibold text-text-primary">{state.current}</span>.</p>
        <p className="text-xs text-text-muted" aria-live="polite">{line}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" loading={checking} disabled={state.status === 'downloading'}
            onClick={async () => { setChecking(true); try { await window.api.update.check() } finally { setChecking(false) } }}>
            <RefreshCw className="w-3.5 h-3.5" /> Check for updates
          </Button>
          {state.status === 'ready' && <Button size="sm" onClick={() => window.api.update.install()}>Restart to update</Button>}
          {state.status === 'available' && !state.canInstall && (
            <Button size="sm" variant="ghost" onClick={() => window.api.update.openPage()}><ExternalLink className="w-3.5 h-3.5" /> Download</Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
