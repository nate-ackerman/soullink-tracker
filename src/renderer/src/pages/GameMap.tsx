import { useNavigate } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { Lock, MapPinned, Plus, Star } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useSessionState } from '../hooks/useSessionState'
import { useEncounters } from '../hooks/useEncounters'
import { choosableRoutes, withRouteShown } from '../data/gen4Locations'
import { gameMap, type GameMap, type MapArea } from '../data/maps'
import type { RouteInfo } from '../data/games'
import { Button } from '../components/ui/Button'

// The map's grid, in SVG units
const COL = 114
const ROW = 52
const W = 104
const H = 38
const x = (a: MapArea) => 66 + a.at[0] * COL
const y = (a: MapArea) => 34 + a.at[1] * ROW

type AreaState = 'pending' | 'open' | 'upcoming' | 'linked' | 'failed' | 'none'

const STATES: Record<Exclude<AreaState, 'none'>, { label: string; fill: string; stroke: string; text: string }> = {
  open: { label: 'Encounter open', fill: '#1d5a5e', stroke: '#4fd1c5', text: '#f0f4ff' },
  pending: { label: 'Waiting for the others', fill: '#5a4a14', stroke: '#facc15', text: '#f0f4ff' },
  linked: { label: 'Done', fill: '#1c4a30', stroke: '#22c55e', text: '#d1fae5' },
  failed: { label: 'Failed', fill: '#4a1f2a', stroke: '#ef4444', text: '#fecaca' },
  upcoming: { label: 'Not open yet', fill: '#242748', stroke: '#424a7a', text: '#a3acc9' },
}
const PLAIN = { fill: '#1a1d35', stroke: '#5b6594', text: '#c3cae0' }

/** A name on one line, or two of about the same length */
function lines(name: string): string[] {
  const words = name.split(' ')
  if (name.length <= 12 || words.length < 2) return [name]
  let best = 1
  const longest = (i: number) => Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length)
  for (let i = 2; i < words.length; i++) if (longest(i) < longest(best)) best = i
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')]
}

function MapNode({ area, state, extras, selected, title, onSelect }: {
  area: MapArea
  state: AreaState
  /** Gifts or statics still to get: open now, or only later */
  extras: 'open' | 'later' | null
  selected: boolean
  title: string
  onSelect: () => void
}) {
  const c = state === 'none' ? PLAIN : STATES[state]
  const text = lines(area.name)
  const r = area.kind === 'town' ? 4 : area.kind === 'wild' ? 12 : H / 2
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={title}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() } }}
      className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-white [&:hover>rect]:brightness-125"
      transform={`translate(${x(area)} ${y(area)})`}
    >
      <title>{title}</title>
      <rect x={-W / 2} y={-H / 2} width={W} height={H} rx={r} fill={c.fill} stroke={selected ? '#ffffff' : c.stroke} strokeWidth={selected ? 3 : 1.5} strokeDasharray={state === 'upcoming' && !selected ? '5 3' : undefined} />
      <text textAnchor="middle" fill={c.text} fontSize={13.5} fontWeight={area.kind === 'town' ? 700 : 500}>
        {text.map((t, i) => <tspan key={i} x={0} y={(i - (text.length - 1) / 2) * 14.5 + 4.6}>{t}</tspan>)}
      </text>
      {extras && <text x={W / 2 - 3} y={-H / 2 + 6} textAnchor="middle" fontSize={17} fill="#facc15" stroke="#0d0f1a" strokeWidth={3} paintOrder="stroke" opacity={extras === 'open' ? 1 : 0.45}>★</text>}
    </g>
  )
}

const STATUS_TEXT = { pending: ['Pending', 'text-yellow-400'], linked: ['Done', 'text-green-400'], failed: ['Failed', 'text-red-400'] } as const

type Encounters = ReturnType<typeof useEncounters>

/** One encounter in the area's details: when it opens, or what's logged, and a way to it */
function EncounterRow({ route, label, detail, enc, onOpen }: { route: RouteInfo; label: string; detail?: string; enc: Encounters; onOpen: (id: string) => void }) {
  const status = enc.status(route.id)
  const after = enc.opener(route.id)
  const closed = status === 'empty' && enc.access(route.id) === 'inaccessible'
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-text-primary">{label}</p>
        {detail && <p className="text-xs text-text-secondary">{detail}</p>}
        <p className="text-xs text-text-secondary">
          {status !== 'empty'
            ? <span className={STATUS_TEXT[status][1]}>{STATUS_TEXT[status][0]}</span>
            : closed
            ? <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> After {after}</span>
            : <span className="text-accent-teal">Open {after ? `since ${after}` : 'from the start'}</span>}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={() => onOpen(route.id)}>{status === 'empty' ? 'Log' : 'View'}</Button>
    </div>
  )
}

const shortName = (r: RouteInfo) => r.name.replace(/ — [^)]*\)$/, ')')

function AreaDetails({ area, map, enc, onOpen }: { area: MapArea; map: GameMap; enc: Encounters; onOpen: (id: string) => void }) {
  const { activeRun, updateRuleset } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun, updateRuleset: s.updateRuleset })))
  if (!activeRun) return null
  const rules = activeRun.ruleset
  const listed = new Set(enc.routes.map((r) => r.id))
  const wild = enc.routes.filter((r) => area.routes?.includes(r.id))
  const special = enc.routes.filter((r) => r.place === area.name)
  const grotto = area.grottos ? enc.routes.find((r) => r.id === map.grottoRoute) : undefined
  // What the player left out of the list, or never ticked
  const off = choosableRoutes(activeRun).filter((r) => !listed.has(r.id) && (area.routes?.includes(r.id) || r.place === area.name))
  const fights = (enc.game?.checkpoints ?? []).filter((c) => c.city === area.name && c.kind !== 'elite4')

  // Surf is only worth pointing out where it isn't the only way, and fishing once its rod can be had
  const surfAfter = map.surfRoute ? enc.opener(map.surfRoute) : null
  const ways = (area.wild ?? []).map((w) => (w === 'Surf' && surfAfter && area.wild!.length > 1 ? `Surf (after ${surfAfter})` : w))
  if (rules.postgameEncounters && area.wild?.includes('Surf')) ways.push('Fishing (after the Champion)')

  const gate = area.opensWith ?? area.routes?.[0]
  const after = gate ? enc.opener(gate) : null
  const heading = 'text-[10px] uppercase tracking-wider font-semibold text-text-secondary'

  return (
    <section aria-label={area.name} className="bg-card border border-border rounded-lg p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-text-primary">{area.name}</h2>
        <p className="text-xs text-text-secondary">{after ? `Opens after ${after}` : 'Open from the start'}</p>
      </div>
      <div className="grid gap-x-8 gap-y-4 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
        <div>
          <p className={heading}>Wild encounter</p>
          {wild.length > 0
            ? <div className="divide-y divide-border">{wild.map((r) => <EncounterRow key={r.id} route={r} label={r.name} detail={ways.join(', ')} enc={enc} onOpen={onOpen} />)}</div>
            : <p className="text-sm text-text-secondary py-2">{off.some((r) => area.routes?.includes(r.id)) ? 'Not in your list' : 'None here'}</p>}
        </div>
        {(special.length > 0 || grotto) && (
          <div>
            <p className={heading}>Gifts, statics and grottos</p>
            <div className="divide-y divide-border">
              {special.map((r) => <EncounterRow key={r.id} route={r} label={shortName(r)} enc={enc} onOpen={onOpen} />)}
              {grotto && <EncounterRow route={grotto} label={grotto.name} detail={`${area.grottos === 1 ? 'One' : 'Two'} here. All grottos share one encounter.`} enc={enc} onOpen={onOpen} />}
            </div>
            {rules.randomized && special.some((r) => !r.id.startsWith('gift-starter')) && <p className="text-xs text-text-secondary mt-1">Named as in the original game. In a randomized run the Pokémon can be another.</p>}
          </div>
        )}
        {off.length > 0 && (
          <div>
            <p className={heading}>Not in your list</p>
            <div className="divide-y divide-border">
              {off.map((r) => (
                <div key={r.id} className="flex items-center gap-3 py-2">
                  <p className="flex-1 min-w-0 text-sm text-text-secondary">{r.place ? shortName(r) : r.name}</p>
                  <Button size="sm" variant="secondary" aria-label={`Add ${r.name} to encounters`} onClick={() => updateRuleset((x) => ({ ...x, ...withRouteShown(x, r, true) }))}>
                    <Plus className="w-3.5 h-3.5" /> Add
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
        {(area.notes || area.disguised || fights.length > 0) && (
          <div>
            <p className={heading}>Good to know</p>
            <ul className="text-sm text-text-secondary space-y-1 py-2">
              {fights.length > 0 && <li>Fights here: {fights.map((f) => (f.kind === 'gym' ? `${f.name} (${f.badge})` : f.name)).join(', ')}</li>}
              {area.notes?.map((n) => <li key={n}>{n}</li>)}
              {area.disguised && <li>Some items on the ground are {area.disguised} in disguise.</li>}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

/** The run's game as a map: each place with when it opens, its wild encounter, and its gifts and statics */
export function GameMapPage() {
  const activeRun = useAppStore((s) => s.activeRun)
  const enc = useEncounters()
  const navigate = useNavigate()
  const [selected, setSelected] = useSessionState<string | null>('map_selected', null)
  const map = gameMap(activeRun?.game)

  if (!activeRun) return <div className="p-6 text-text-muted">No active run</div>
  if (!map) return <div className="p-6 text-text-secondary">There's no map for {enc.game?.name ?? 'this game'} yet.</div>

  const routesOf = (a: MapArea) => enc.routes.filter((r) => a.routes?.includes(r.id) || r.place === a.name)
  // Postgame places show with that setting on, or once something is logged there
  const areas = map.areas.filter((a) => !a.postgame || activeRun.ruleset.postgameEncounters || routesOf(a).length > 0)
  const byName = new Map(areas.map((a) => [a.name, a]))
  const area = selected ? byName.get(selected) : undefined

  /** What to do in an area: its wild encounter first, then its gifts and statics */
  function stateOf(a: MapArea): AreaState {
    const own = routesOf(a)
    const wild = own.filter((r) => a.routes?.includes(r.id))
    const states = (wild.length ? wild : own).map((r): AreaState => {
      const s = enc.status(r.id)
      return s !== 'empty' ? s : enc.access(r.id) === 'inaccessible' ? 'upcoming' : 'open'
    })
    for (const s of ['pending', 'open', 'upcoming', 'linked', 'failed'] as const) if (states.includes(s)) return s
    return 'none'
  }

  function openEncounter(id: string) {
    // Where the Encounters page keeps its selection and search
    sessionStorage.setItem('routes_selectedRoute', JSON.stringify(id))
    sessionStorage.setItem('routes_search', JSON.stringify(''))
    navigate('/routes')
  }

  const width = 66 * 2 + Math.max(...areas.map((a) => a.at[0])) * COL
  const height = 34 * 2 + Math.max(...areas.map((a) => a.at[1])) * ROW
  const links = map.links.flatMap(([from, to, kind]) => {
    const a = byName.get(from)
    const b = byName.get(to)
    return a && b ? [{ a, b, kind }] : []
  })
  const land = (a: MapArea) => a.kind !== 'sea'

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-text-secondary">
        {Object.values(STATES).map((s) => (
          <span key={s.label} className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm border" style={{ backgroundColor: s.fill, borderColor: s.stroke }} /> {s.label}
          </span>
        ))}
        <span className="flex items-center gap-1.5"><Star className="w-3 h-3 text-yellow-400 fill-yellow-400" /> Gift or static to get (faded: later)</span>
      </div>

      <div className="rounded-lg border border-border overflow-x-auto" style={{ backgroundColor: '#0f1a33' }}>
        <svg viewBox={`0 0 ${width} ${height}`} className="block w-full min-w-[820px]" style={{ maxHeight: 'max(70vh, 440px)' }} aria-label={`Map of ${enc.game?.region ?? 'the region'}`}>
          {/* Land: a wide outline around everything that isn't at sea */}
          <g fill="#1f2d3f" stroke="#1f2d3f" strokeWidth={62} strokeLinejoin="round" strokeLinecap="round">
            {areas.filter(land).map((a) => <rect key={a.name} x={x(a) - W / 2 + 12} y={y(a) - 6} width={W - 24} height={12} />)}
            {links.filter((l) => !l.kind && land(l.a) && land(l.b)).map((l) => <line key={`${l.a.name}-${l.b.name}`} x1={x(l.a)} y1={y(l.a)} x2={x(l.b)} y2={y(l.b)} />)}
          </g>
          {links.map((l) => (
            <line key={`${l.a.name}-${l.b.name}`} x1={x(l.a)} y1={y(l.a)} x2={x(l.b)} y2={y(l.b)} stroke={l.kind ? '#5b7bb5' : '#6b7699'} strokeWidth={l.kind ? 2 : 4} strokeDasharray={l.kind ? '3 6' : undefined} />
          ))}
          {areas.map((a) => {
            const state = stateOf(a)
            const gate = a.opensWith ?? a.routes?.[0]
            const after = gate ? enc.opener(gate) : null
            const special = enc.routes.filter((r) => r.place === a.name && enc.status(r.id) === 'empty')
            return (
              <MapNode
                key={a.name}
                area={a}
                state={state}
                extras={special.length === 0 ? null : special.some((r) => enc.access(r.id) !== 'inaccessible') ? 'open' : 'later'}
                selected={selected === a.name}
                title={`${a.name}: ${after ? `opens after ${after}` : 'open from the start'}${state === 'none' ? '' : `, ${STATES[state].label.toLowerCase()}`}`}
                onSelect={() => setSelected(selected === a.name ? null : a.name)}
              />
            )
          })}
        </svg>
      </div>

      {area
        ? <AreaDetails area={area} map={map} enc={enc} onOpen={openEncounter} />
        : <p className="flex items-center gap-2 text-sm text-text-secondary px-1"><MapPinned className="w-4 h-4" /> Choose a place to see when it opens and what you can get there.</p>}
    </div>
  )
}
