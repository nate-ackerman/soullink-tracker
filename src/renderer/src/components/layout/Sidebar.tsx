import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Map, MapPinned, Link2, Disc, Users, BookOpen,
  Settings, ChevronLeft, ChevronRight, Home, Radio
} from 'lucide-react'
import { cn } from '../../utils/cn'
import { liveSupported } from '../../data/games'
import { gameMap } from '../../data/maps'
import { useAppStore } from '../../store/appStore'
import { useShallow } from 'zustand/react/shallow'
import { useLiveState, useLiveSuggestions, useLiveCatchSync } from '../../hooks/useLive'

export function Sidebar() {
  const { sidebarCollapsed, setSidebarCollapsed, activeRun, setActiveRun, players } = useAppStore(useShallow((s) => ({ sidebarCollapsed: s.sidebarCollapsed, setSidebarCollapsed: s.setSidebarCollapsed, activeRun: s.activeRun, setActiveRun: s.setActiveRun, players: s.players })))
  const isSolo = players.length === 1
  const liveState = useLiveState()
  const liveCount = useLiveSuggestions(liveState).count
  // Keeps linked catches' moves, ability, nature and stats in step with the game, on every page
  useLiveCatchSync(liveState)

  const NAV_ITEMS = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/routes', icon: Map, label: 'Encounters' },
    ...(gameMap(activeRun?.game) ? [{ to: '/map', icon: MapPinned, label: 'Map' }] : []),
    { to: '/soul-links', icon: isSolo ? Disc : Link2, label: isSolo ? 'Pokémon' : 'Soul Links' },
    { to: '/party', icon: Users, label: 'Party' },
    { to: '/learnset', icon: BookOpen, label: 'Pokemon Data' },
    ...(liveSupported(activeRun) ? [{ to: '/live', icon: Radio, label: 'Live Game' }] : []),
    { to: '/settings', icon: Settings, label: 'Settings' }
  ]
  const navigate = useNavigate()

  return (
    <aside
      className={cn(
        'flex flex-col bg-primary border-r border-border transition-all duration-200 shrink-0',
        sidebarCollapsed ? 'w-14' : 'w-52'
      )}
    >
      {/* Logo */}
      <div className="flex items-center justify-between px-3 py-4 border-b border-border">
        {!sidebarCollapsed && (
          <span className="text-sm font-bold text-accent-red tracking-wide">{isSolo ? 'NUZLOCKE' : 'SOUL LINK'}</span>
        )}
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="p-1 rounded hover:bg-elevated text-text-muted hover:text-text-primary transition-colors ml-auto"
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Run indicator */}
      {activeRun && !sidebarCollapsed && (
        <div className="px-3 py-2 border-b border-border">
          <p className="text-[10px] text-text-muted uppercase tracking-wider">Active Run</p>
          <p className="text-xs font-medium text-text-secondary truncate">{activeRun.name}</p>
          <p className="text-[10px] text-text-muted capitalize">{activeRun.game}</p>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 py-2 overflow-y-auto">
        {activeRun ? (
          NAV_ITEMS.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 text-sm transition-colors',
                  'hover:bg-elevated',
                  isActive
                    ? 'text-text-primary bg-elevated border-r-2 border-accent-teal'
                    : 'text-text-secondary'
                )
              }
              title={sidebarCollapsed ? label : undefined}
            >
              <span className="relative shrink-0">
                <Icon className="w-4 h-4" />
                {to === '/live' && liveCount > 0 && sidebarCollapsed && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-accent-teal" />}
              </span>
              {!sidebarCollapsed && <span className="truncate">{label}</span>}
              {!sidebarCollapsed && to === '/live' && liveCount > 0 && (
                <span className="ml-auto text-[10px] font-semibold px-1.5 rounded-full bg-accent-teal/20 text-accent-teal" title="Run updates to review">{liveCount}</span>
              )}
            </NavLink>
          ))
        ) : (
          <div className={cn('px-3 py-2', sidebarCollapsed && 'px-2')}>
            {!sidebarCollapsed && (
              <p className="text-xs text-text-muted">No active run. Select or create one.</p>
            )}
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="border-t border-border p-2 space-y-1">
        <button
          onClick={() => {
            setActiveRun(null)
            navigate('/')
          }}
          className={cn(
            'flex items-center gap-3 px-3 py-2 w-full rounded text-sm text-text-secondary hover:text-text-primary hover:bg-elevated transition-colors',
            sidebarCollapsed && 'justify-center px-2'
          )}
          title={sidebarCollapsed ? 'Home' : undefined}
        >
          <Home className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span>Home</span>}
        </button>
      </div>
    </aside>
  )
}
