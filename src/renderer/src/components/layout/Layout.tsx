import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import { UpdateBanner } from './UpdateBanner'
import { useAppStore } from '../../store/appStore'
import { getSpriteUrl, getShinyUrl, prefetchPokemonById } from '../../api/pokeapi'

// Preloads sprites and PokeAPI data for every caught Pokémon in the run while
// the browser is idle, so navigating to any page feels instant.
// Ids already handled are remembered so realtime catch refreshes don't re-queue
// every Pokémon (and re-create two Image objects for each) on every update.
const _prefetched = new Set<number>()

function RunPokemonPrefetcher() {
  // Subscribe to a primitive key so this only re-runs when the set of species changes
  const idsKey = useAppStore((s) =>
    [...new Set(s.catches.map((c) => c.pokemon_id).filter((id): id is number => id != null && id > 0))]
      .sort((a, b) => a - b)
      .join(',')
  )
  const queryClient = useQueryClient()

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',').map(Number).filter((id) => !_prefetched.has(id)) : []
    if (ids.length === 0) return

    function prefetchAll() {
      for (const id of ids) {
        _prefetched.add(id)
        prefetchPokemonById(queryClient, id)
        // Prime the browser image cache for both regular and shiny sprites
        new Image().src = getSpriteUrl(id)
        new Image().src = getShinyUrl(id)
      }
    }

    if ('requestIdleCallback' in window) {
      const handle = requestIdleCallback(prefetchAll, { timeout: 4000 })
      return () => cancelIdleCallback(handle)
    }
    const t = setTimeout(prefetchAll, 600)
    return () => clearTimeout(t)
  }, [idsKey, queryClient])

  return null
}

export function Layout() {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-secondary">
      <RunPokemonPrefetcher />
      <Sidebar />
      <div className="flex flex-col flex-1 overflow-hidden">
        <UpdateBanner />
        <TopBar />
        <main className="flex-1 overflow-auto">
          <Outlet />
          <div className="h-5 shrink-0" />
        </main>
      </div>
    </div>
  )
}
