import { useLocation } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { useShallow } from 'zustand/react/shallow'
import { Badge } from '../ui/Badge'
import { cn } from '../../utils/cn'
import { PAGE_TITLES, useHistoryNav, useHistoryShortcuts } from '../../hooks/useHistoryNav'

function NavButton({ onClick, disabled, title, children }: {
  onClick: () => void
  disabled: boolean
  title: string
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'p-1 rounded transition-colors',
        disabled ? 'text-text-muted/40 cursor-default' : 'text-text-muted hover:text-text-primary hover:bg-elevated'
      )}
    >
      {children}
    </button>
  )
}

export function TopBar() {
  const location = useLocation()
  const { activeRun, levelCap, players } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, levelCap: s.levelCap, players: s.players })))
  const nav = useHistoryNav()
  useHistoryShortcuts(nav)

  const isSolo = players.length === 1
  const rawTitle = PAGE_TITLES[location.pathname] ?? 'Soul Link Tracker'
  const title = location.pathname === '/soul-links' && isSolo ? 'Pokémon' : rawTitle

  const statusVariant =
    activeRun?.status === 'active'
      ? 'success'
      : activeRun?.status === 'completed'
      ? 'info'
      : 'danger'

  return (
    <header className="h-12 flex items-center justify-between px-4 border-b border-border bg-secondary shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center -ml-1.5">
          <NavButton
            onClick={nav.goBack}
            disabled={!nav.canGoBack}
            title={nav.canGoBack ? `Back to ${nav.backLabel} (Alt+←)` : 'Back'}
          >
            <ChevronLeft className="w-4 h-4" />
          </NavButton>
          <NavButton
            onClick={nav.goForward}
            disabled={!nav.canGoForward}
            title={nav.canGoForward ? `Forward to ${nav.forwardLabel} (Alt+→)` : 'Forward'}
          >
            <ChevronRight className="w-4 h-4" />
          </NavButton>
        </div>
        <h1 className="text-sm font-semibold text-text-primary truncate">{title}</h1>
      </div>
      {activeRun && (
        <div className="flex items-center gap-3">
          {levelCap !== null && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-text-muted">Level cap:</span>
              <span className="text-xs font-semibold text-text-primary">Lv. {levelCap}</span>
            </div>
          )}
          <span className="text-xs text-text-muted">
            {activeRun.game.charAt(0).toUpperCase() + activeRun.game.slice(1)}
          </span>
          <Badge variant={statusVariant}>
            {activeRun.status.charAt(0).toUpperCase() + activeRun.status.slice(1)}
          </Badge>
        </div>
      )}
    </header>
  )
}
