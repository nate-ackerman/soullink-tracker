import { useEffect } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'

/**
 * In-app back / forward navigation.
 *
 * React Router's hash history stores a position index (`idx`) in
 * window.history.state. We remember what was shown at each index so the Back /
 * Forward buttons can say where they go ("Back to Party Tracker", "Back to
 * Pikachu") and so Back never leaves the run for the Home screen (which would
 * leave the run "open" behind the run picker).
 */

export interface HistoryEntry {
  path: string
  /** Pokémon shown on the Pokémon Data page, when that's what the entry is */
  pokemon?: string
}

const _entries: HistoryEntry[] = []
let _maxIdx = 0

export const PAGE_TITLES: Record<string, string> = {
  '/': 'Home',
  '/dashboard': 'Run Dashboard',
  '/routes': 'Encounter Tracker',
  '/soul-links': 'Soul Links',
  '/party': 'Party Tracker',
  '/graveyard': 'Graveyard',
  '/learnset': 'Pokemon Data',
  '/notes': 'Notes',
  '/settings': 'Settings',
  '/info': 'Info',
  '/live': 'Live Game',
}

export function describeEntry(entry: HistoryEntry | undefined): string {
  if (!entry) return ''
  const page = PAGE_TITLES[entry.path] ?? entry.path
  if (entry.path === '/learnset' && entry.pokemon) {
    const name = entry.pokemon.replace(/-/g, ' ')
    return `${page} (${name.charAt(0).toUpperCase()}${name.slice(1)})`
  }
  return page
}

function currentIdx(): number {
  const idx = (window.history.state as { idx?: number } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

export function useHistoryNav() {
  const location = useLocation()
  const navType = useNavigationType()
  const navigate = useNavigate()
  const idx = currentIdx()

  // Record this entry. A PUSH discards everything after it, like a browser.
  _entries[idx] = {
    path: location.pathname,
    pokemon: (location.state as { pokemon?: string } | null)?.pokemon,
  }
  if (navType === 'PUSH') {
    _maxIdx = idx
    _entries.length = idx + 1
  } else {
    _maxIdx = Math.max(_maxIdx, idx)
  }

  const prev = idx > 0 ? _entries[idx - 1] : undefined
  const next = idx < _maxIdx ? _entries[idx + 1] : undefined
  const canGoBack = !!prev && prev.path !== '/'
  const canGoForward = !!next

  return {
    canGoBack,
    canGoForward,
    backLabel: canGoBack ? describeEntry(prev) : '',
    forwardLabel: canGoForward ? describeEntry(next) : '',
    goBack: () => { if (canGoBack) navigate(-1) },
    goForward: () => { if (canGoForward) navigate(1) },
  }
}

/** Mouse side buttons and Alt+←/→ trigger back / forward. */
export function useHistoryShortcuts(nav: ReturnType<typeof useHistoryNav>) {
  const { goBack, goForward } = nav
  useEffect(() => {
    function onMouseUp(e: MouseEvent) {
      if (e.button === 3) { e.preventDefault(); goBack() }
      else if (e.button === 4) { e.preventDefault(); goForward() }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowLeft') { e.preventDefault(); goBack() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goForward() }
    }
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [goBack, goForward])
}
