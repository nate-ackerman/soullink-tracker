import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { getTypeColor } from '../../data/typeColors'
import type { TypeComboReport } from '../../utils/typeCombos'

const label = (combo: string[]) => combo.map((t) => t[0].toUpperCase() + t.slice(1)).join('/')
const key = (combo: string[]) => combo.join('/')

/** A type combination as one small pill, coloured by its types */
export function TypeComboPill({ combo, danger }: { combo: string[]; danger?: boolean }) {
  const [a, b = a] = combo.map(getTypeColor)
  return (
    <span
      className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded text-white whitespace-nowrap ${danger ? 'ring-2 ring-red-500' : ''}`}
      style={{ background: `linear-gradient(90deg, ${a} 0 50%, ${b} 50% 100%)`, textShadow: '0 1px 2px rgba(0,0,0,0.6)' }}
    >
      {label(combo)}
    </span>
  )
}

const SHOW = 14

function ComboList({ title, hint, combos, danger }: { title: string; hint: string; combos: string[][]; danger: Set<string> }) {
  const [all, setAll] = useState(false)
  const shown = all ? combos : combos.slice(0, SHOW)
  return (
    <div className="flex items-start gap-2 text-[11px]">
      <span className="text-text-secondary shrink-0 w-44" title={hint}>{title} <span className="text-text-muted">({combos.length})</span></span>
      <div className="flex flex-wrap gap-1 min-w-0">
        {combos.length === 0 && <span className="text-text-muted">none</span>}
        {shown.map((c) => <TypeComboPill key={key(c)} combo={c} danger={danger.has(key(c))} />)}
        {combos.length > SHOW && (
          <button type="button" onClick={() => setAll(!all)} className="text-[10px] text-accent-teal hover:underline">
            {all ? 'show fewer' : `+${combos.length - SHOW} more`}
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Type combinations to watch for, for one player's party: ones it can't hit
 * super-effectively, ones that can hit all of it super-effectively, and ones that
 * are both (called out first)
 */
export function TypeComboReportView({ report, player }: { report: TypeComboReport; player?: string }) {
  const danger = new Set(report.both.map(key))
  return (
    <div className="space-y-1" data-type-report={player ?? ''}>
      {player && <p className="text-[11px] font-semibold text-text-primary">{player}</p>}
      {report.both.length > 0 && (
        <div className="flex items-start gap-2 text-[11px] rounded border border-red-500/40 bg-red-500/10 px-2 py-1" role="note">
          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
          <span className="text-red-300">
            Nothing hits {report.both.length === 1 ? 'this' : 'these'} super-effectively, and {report.both.length === 1 ? 'it hits' : 'they hit'} every
            Pokémon super-effectively:
          </span>
          <div className="flex flex-wrap gap-1">{report.both.map((c) => <TypeComboPill key={key(c)} combo={c} />)}</div>
        </div>
      )}
      <ComboList
        title="Nothing hits super-effectively"
        hint="Type combinations none of these Pokémon's moves hit super-effectively"
        combos={report.walls}
        danger={danger}
      />
      <ComboList
        title="Hit every Pokémon super-effectively"
        hint="Type combinations whose two types, between them, hit every one of these Pokémon super-effectively"
        combos={report.threats}
        danger={danger}
      />
    </div>
  )
}
