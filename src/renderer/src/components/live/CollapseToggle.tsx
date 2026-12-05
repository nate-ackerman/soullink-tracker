import { ChevronDown, ChevronUp } from 'lucide-react'

/** The minimize / expand button in a Live Game card's header */
export function CollapseToggle({ collapsed, onToggle, what }: { collapsed: boolean; onToggle: () => void; what: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? 'Expand' : 'Minimize'} ${what}`}
      title={collapsed ? 'Expand' : 'Minimize'}
      className="ml-auto p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-elevated transition-colors"
    >
      {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
    </button>
  )
}
