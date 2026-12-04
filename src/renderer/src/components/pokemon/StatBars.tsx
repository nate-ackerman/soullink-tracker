import { natureByName } from '../../data/natures'
import { STAT_SHORT, type StatKey } from '../../utils/stats'
import type { StatSpread } from '../../types'

// Battle order of the summary screen
const ROWS: StatKey[] = ['hp', 'attack', 'defense', 'spAttack', 'spDefense', 'speed']

/** "Adamant nature +Atk −SpA" */
export function NatureLine({ nature }: { nature: string }) {
  const n = natureByName(nature)
  if (!n) return null
  return (
    <p className="text-[11px] text-text-secondary">
      <span className="font-semibold text-text-primary">{n.name}</span> nature
      {n.up
        ? <span className="ml-1.5"><span className="text-red-400">+{STAT_SHORT[n.up]}</span> <span className="text-sky-400">−{STAT_SHORT[n.down!]}</span></span>
        : <span className="ml-1.5 text-text-muted">(neutral)</span>}
    </p>
  )
}

/**
 * A Pokémon's actual stats as bars, the nature's boosted stat in red and the
 * lowered one in blue. Hovering a row shows its IV and EV when known.
 * `top` is the value a full bar stands for, so several cards can share a scale.
 */
export function StatBars({ stats, nature, ivs, evs, top }: {
  stats: StatSpread
  nature?: string
  ivs?: StatSpread
  evs?: StatSpread
  top?: number
}) {
  const n = natureByName(nature)
  const scale = top ?? Math.max(1, ...ROWS.map((k) => stats[k]))
  return (
    <div className="space-y-0.5">
      {ROWS.map((key) => {
        const v = stats[key]
        const up = n?.up === key, down = n?.down === key
        return (
          <div key={key} className="flex items-center gap-2 text-[11px]" title={ivs && evs ? `IV ${ivs[key]} · EV ${evs[key]}` : undefined}>
            <span className={`w-8 shrink-0 font-medium ${up ? 'text-red-400' : down ? 'text-sky-400' : 'text-text-secondary'}`}>
              {STAT_SHORT[key]}{up ? '↑' : down ? '↓' : ''}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden">
              <div className={`h-full rounded-full ${up ? 'bg-red-400/80' : down ? 'bg-sky-400/80' : 'bg-accent-teal/70'}`} style={{ width: `${Math.min(100, (v / scale) * 100)}%` }} />
            </div>
            <span className="w-8 shrink-0 text-right tabular-nums font-semibold text-text-primary">{v}</span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The same stats in one row of six columns, for cards side by side: label,
 * value and a thin bar each. `estimated` greys the values out.
 */
export function StatGrid({ stats, nature, ivs, evs, top, estimated }: {
  stats: StatSpread
  nature?: string
  ivs?: StatSpread
  evs?: StatSpread
  top?: number
  estimated?: boolean
}) {
  const n = natureByName(nature)
  const scale = Math.max(1, top ?? 0, ...ROWS.map((k) => stats[k]))
  return (
    <div className="grid grid-cols-6 gap-1">
      {ROWS.map((key) => {
        const v = stats[key]
        const up = n?.up === key, down = n?.down === key
        return (
          <div key={key} className="min-w-0 text-center" title={ivs && evs ? `${STAT_SHORT[key]} · IV ${ivs[key]} · EV ${evs[key]}` : undefined}>
            <p className={`text-[9px] uppercase tracking-wide ${up ? 'text-red-400' : down ? 'text-sky-400' : 'text-text-muted'}`}>
              {STAT_SHORT[key]}{up ? '↑' : down ? '↓' : ''}
            </p>
            <p className={`text-xs tabular-nums font-semibold ${estimated ? 'text-text-secondary' : 'text-text-primary'}`}>{estimated ? '~' : ''}{v}</p>
            <div className="h-1 rounded-full bg-elevated overflow-hidden mt-0.5">
              <div
                className={`h-full rounded-full ${estimated ? 'bg-text-muted/50' : up ? 'bg-red-400/80' : down ? 'bg-sky-400/80' : 'bg-accent-teal/70'}`}
                style={{ width: `${Math.min(100, (v / scale) * 100)}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
