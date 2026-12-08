import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Layout } from './components/layout/Layout'
import { Home } from './pages/Home'
import { RunDashboard } from './pages/RunDashboard'
import { RouteTracker } from './pages/RouteTracker'
import { SoulLinkView } from './pages/SoulLinkView'
import { PartyTracker } from './pages/PartyTracker'
import { LearnsetSearch } from './pages/LearnsetSearch'
import { Notes } from './pages/Notes'
import { Settings } from './pages/Settings'
import { Graveyard } from './pages/Graveyard'
import { Info } from './pages/Info'
import { LiveGame } from './pages/LiveGame'
import { ErrorBoundary } from './ErrorBoundary'
import { slimCachedQueryData } from './api/pokeapi'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 5 * 60 * 1000
    }
  }
})

// ── Persistent query cache ────────────────────────────────────────────────────
// Persist move/machine/search data to localStorage so subsequent app launches
// load instantly without re-fetching from PokeAPI.
// Each query gets its own key so a QuotaExceededError on one large entry
// doesn't prevent smaller, more valuable entries from being saved.
const CACHE_PREFIX = 'soullink_q:'
const CACHE_TTL = 14 * 24 * 60 * 60 * 1000   // 2 weeks
const PERSIST_ROOTS = new Set(['move', 'machine', 'pokemon-search-list', 'pokemon', 'pokemon-species', 'pokemon-species-name', 'ability'])

// Restore persisted entries into the query cache on startup
;(function restoreCache() {
  try {
    const toRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const lsKey = localStorage.key(i)
      if (!lsKey?.startsWith(CACHE_PREFIX)) continue
      try {
        const raw = localStorage.getItem(lsKey)!
        const { ts, queryKey, data } = JSON.parse(raw)
        if (Date.now() - ts > CACHE_TTL) { toRemove.push(lsKey); continue }
        // Pokémon saved before past abilities were kept: fetch again once
        if (queryKey[0] === 'pokemon' && data?.__slim && data.id && !('past_abilities' in data)) { toRemove.push(lsKey); continue }
        // Moves saved before their per-generation history was kept: fetch again
        if (queryKey[0] === 'move' && data?.__slim && data.id && !('past_values' in data)) { toRemove.push(lsKey); continue }
        // Entries saved by older versions hold the full PokéAPI payload — slim
        // them once and write them back so they stop eating the storage quota.
        const slim = data && !data.__slim ? slimCachedQueryData(queryKey[0], data) : data
        if (slim !== data) {
          try { localStorage.setItem(lsKey, JSON.stringify({ ts, queryKey, data: slim })) } catch {}
        }
        queryClient.setQueryData(queryKey, slim, { updatedAt: ts })
      } catch { toRemove.push(lsKey!) }
    }
    toRemove.forEach(k => localStorage.removeItem(k))
  } catch {}
})()

// Save each successful query individually (debounced per query)
const _saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
queryClient.getQueryCache().subscribe((event) => {
  // Only persist on an actual fetch success — 'updated' also fires for fetch
  // start, observer changes, invalidation, etc., which would rewrite the same data.
  if (event?.type !== 'updated' || event.action.type !== 'success') return
  const q = event.query
  if (q.state.status !== 'success') return
  if (!PERSIST_ROOTS.has(q.queryKey[0] as string)) return
  const lsKey = CACHE_PREFIX + JSON.stringify(q.queryKey)
  clearTimeout(_saveTimers.get(lsKey))
  _saveTimers.set(lsKey, setTimeout(() => {
    try {
      localStorage.setItem(lsKey, JSON.stringify({ ts: Date.now(), queryKey: q.queryKey, data: q.state.data }))
    } catch {}  // QuotaExceededError: silently skip this entry
    _saveTimers.delete(lsKey)
  }, 500))
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route element={<Layout />}>
              <Route path="/dashboard" element={<ErrorBoundary><RunDashboard /></ErrorBoundary>} />
              <Route path="/routes" element={<ErrorBoundary><RouteTracker /></ErrorBoundary>} />
              <Route path="/soul-links" element={<ErrorBoundary><SoulLinkView /></ErrorBoundary>} />
              <Route path="/party" element={<ErrorBoundary><PartyTracker /></ErrorBoundary>} />
              <Route path="/learnset" element={<ErrorBoundary><LearnsetSearch /></ErrorBoundary>} />
              <Route path="/graveyard" element={<ErrorBoundary><Graveyard /></ErrorBoundary>} />
              <Route path="/notes" element={<ErrorBoundary><Notes /></ErrorBoundary>} />
              <Route path="/settings" element={<ErrorBoundary><Settings /></ErrorBoundary>} />
              <Route path="/info" element={<ErrorBoundary><Info /></ErrorBoundary>} />
              <Route path="/live" element={<ErrorBoundary><LiveGame /></ErrorBoundary>} />
            </Route>
          </Routes>
        </ErrorBoundary>
      </HashRouter>
    </QueryClientProvider>
  )
}
