import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { Lock, MapPinned, Plus, Star } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useSessionState } from '../hooks/useSessionState'
import { useEncounters } from '../hooks/useEncounters'
import { choosableRoutes, withRouteShown } from '../data/gen4Locations'
import { gameMap, type GameMap, type MapArea, type MapScenery, type Point } from '../data/maps'
import { hiddenItemsAt } from '../data/hiddenItems'
import type { RouteInfo } from '../data/games'
import { Button } from '../components/ui/Button'

/** SVG units per town map pixel */
const SCALE = 4
const TOWN = 22
const SMALL_TOWN = 14
const SQUARE = 9

const px = ([x, y]: Point): Point => [x * SCALE, y * SCALE]
const linePath = (points: Point[]) => 'M' + points.map((p) => px(p).join(' ')).join('L')

/** A smooth closed outline through the middles of its sides */
function blob(points: Point[]) {
  const p = points.map(px)
  const mid = (i: number) => { const [a, b] = [p[i % p.length], p[(i + 1) % p.length]]; return `${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}` }
  return `M${mid(0)}` + p.map((_, i) => `Q${p[(i + 1) % p.length].join(' ')} ${mid(i + 1)}`).join('') + 'Z'
}

/** Halfway along a road */
function middle(points: Point[]): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]))
  let left = lengths.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const t = left / lengths[i]
      return [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t]
    }
    left -= lengths[i]
  }
  return points[0]
}

type AreaState = 'pending' | 'open' | 'upcoming' | 'linked' | 'failed' | 'none'

const STATES: Record<Exclude<AreaState, 'none'>, { label: string; fill: string; stroke: string; text: string }> = {
  open: { label: 'Encounter open', fill: '#1d5a5e', stroke: '#4fd1c5', text: '#f0f4ff' },
  pending: { label: 'Waiting for the others', fill: '#5a4a14', stroke: '#facc15', text: '#f0f4ff' },
  linked: { label: 'Done', fill: '#1c4a30', stroke: '#22c55e', text: '#d1fae5' },
  failed: { label: 'Failed', fill: '#4a1f2a', stroke: '#ef4444', text: '#fecaca' },
  upcoming: { label: 'Not open yet', fill: '#242748', stroke: '#6670a3', text: '#b4bcd8' },
}
/** Nothing to catch there */
const PLAIN = { fill: '#1a1d35', stroke: '#c3cae0', text: '#e2e6f5' }
const OUTLINE = '#0b1020'

/** A name on one line, or two of about the same length */
function lines(name: string): string[] {
  const words = name.split(' ')
  if (name.length <= 11 || words.length < 2) return [name]
  let best = 1
  const longest = (i: number) => Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length)
  for (let i = 2; i < words.length; i++) if (longest(i) < longest(best)) best = i
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')]
}

/** Where a place is drawn, and how far its marker reaches */
function spot(area: MapArea) {
  const radius = area.path ? 4 : area.kind === 'town' ? (area.small ? SMALL_TOWN : TOWN) : SQUARE
  return { radius, at: px(area.at ?? middle(area.path!)) }
}

/** A place's name. Drawn after every place, so none covers it; the place itself is what's focused and read out. */
function MapLabel({ area, state, onSelect }: { area: MapArea; state: AreaState; onSelect: () => void }) {
  const text = lines(area.name)
  const { radius, at } = spot(area)
  const [cx, cy] = area.label ? px(area.label) : at
  const { side } = area
  const big = area.kind === 'town' && !area.small
  const size = big ? 12 : 11
  const lineHeight = size + 1
  const gap = radius + 5
  const tx = side === 'e' ? cx + gap : side === 'w' ? cx - gap : cx
  const ty = side === 'n' ? cy - gap - 1 - (text.length - 1) * lineHeight : side === 's' ? cy + gap + size - 3 : cy + size * 0.36 - ((text.length - 1) * lineHeight) / 2
  return (
    <text aria-hidden onClick={onSelect} className="cursor-pointer" textAnchor={side === 'e' ? 'start' : side === 'w' ? 'end' : 'middle'} fill={(state === 'none' ? PLAIN : STATES[state]).text} fontSize={size} fontWeight={area.kind === 'town' ? 700 : 600} stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
      {text.map((t, i) => <tspan key={i} x={tx} y={ty + i * lineHeight}>{t}</tspan>)}
    </text>
  )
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
  const town = area.kind === 'town'
  const { radius, at: [cx, cy] } = spot(area)
  const star = area.path ? 0 : radius * 0.75
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={title}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() } }}
      className="cursor-pointer outline-none [&:focus-visible>.shape]:stroke-white [&:hover>.shape]:brightness-125"
    >
      <title>{title}</title>
      {area.path ? (
        <>
          <path d={linePath(area.path)} fill="none" stroke={selected ? '#ffffff' : OUTLINE} strokeWidth={selected ? 15 : 13} strokeLinejoin="round" />
          <path className="shape" d={linePath(area.path)} fill="none" stroke={c.stroke} strokeWidth={8} strokeLinejoin="round" />
        </>
      ) : town ? (
        <>
          <circle cx={cx} cy={cy} r={radius + 2} fill={selected ? '#ffffff' : OUTLINE} />
          <circle className="shape" cx={cx} cy={cy} r={radius - 3} fill={c.fill} stroke={c.stroke} strokeWidth={6} />
        </>
      ) : (
        <>
          <rect x={cx - radius - 2} y={cy - radius - 2} width={radius * 2 + 4} height={radius * 2 + 4} rx={4} fill={selected ? '#ffffff' : OUTLINE} />
          <rect className="shape" x={cx - radius + 2} y={cy - radius + 2} width={radius * 2 - 4} height={radius * 2 - 4} rx={1.5} fill={c.fill} stroke={c.stroke} strokeWidth={4} />
        </>
      )}
      {extras && <text x={cx + star} y={cy - star + 6} textAnchor="middle" fontSize={16} fill="#facc15" stroke={OUTLINE} strokeWidth={3} paintOrder="stroke" opacity={extras === 'open' ? 1 : 0.55}>★</text>}
    </g>
  )
}

function Scenery({ scenery }: { scenery: MapScenery }) {
  return (
    <g aria-hidden>
      {scenery.land.map((l, i) => <path key={i} d={blob(l)} fill="#1d3530" stroke="#2b5a7d" strokeWidth={14} paintOrder="stroke" strokeLinejoin="round" />)}
      {scenery.desert.map((l, i) => <path key={i} d={blob(l)} fill="#4a4331" />)}
      {scenery.mountains.map((l, i) => <path key={i} d={blob(l)} fill="#323d4c" />)}
      {scenery.rivers.map((r, i) => <path key={i} d={linePath(r.path)} fill="none" stroke="#2b5a7d" strokeWidth={r.width * SCALE} strokeLinejoin="round" strokeLinecap="round" />)}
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

  const items = hiddenItemsAt(activeRun.game, area.name, !!rules.postgameEncounters)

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
        {items.length > 0 && (
          <div>
            <p className={heading}>Hidden items</p>
            <ul className="divide-y divide-border">
              {items.map((h, i) => {
                const extra = [h.needs && `Needs ${h.needs}`, h.season, h.returns && 'Can come back'].filter(Boolean)
                return (
                  <li key={i} className="py-2">
                    <p className="text-sm text-text-primary">{h.item}</p>
                    <p className="text-xs text-text-secondary">{h.where}</p>
                    {extra.length > 0 && <p className="text-xs text-yellow-400/80">{extra.join('. ')}</p>}
                  </li>
                )
              })}
            </ul>
            {rules.randomized && <p className="text-xs text-text-secondary mt-1">Items as in the original game. If items are randomized too, the spots are the same but the items can be different.</p>}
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
  // The details can be below the map: bring them into view when a place is chosen, not when coming back to the page
  const details = useRef<HTMLDivElement>(null)
  const seen = useRef(selected)
  useEffect(() => {
    if (selected && selected !== seen.current) details.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    seen.current = selected
  }, [selected])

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

  const links = map.links.filter((l) => l.with.every((n) => byName.has(n)))
  const select = (name: string) => setSelected(selected === name ? null : name)
  // Roads first, so the markers at their ends are on top
  const drawn = [...areas.filter((a) => a.path), ...areas.filter((a) => !a.path)]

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

      <div className="flex flex-col 2xl:flex-row 2xl:items-start gap-3">
        {/* As wide as it can be without being taller than the window */}
        <div className="w-full 2xl:flex-1 min-w-0 rounded-lg border border-border overflow-x-auto" style={{ backgroundColor: '#173a5c', maxWidth: `max(900px, calc((100vh - 120px) * ${map.size[0] / map.size[1]}))` }}>
          <svg viewBox={`0 0 ${map.size[0] * SCALE} ${map.size[1] * SCALE}`} className="block w-full min-w-[900px]" aria-label={`Map of ${enc.game?.region ?? 'the region'}`}>
            <Scenery scenery={map.scenery} />
            {links.map((l) => (
              <g key={l.with.join()} fill="none" strokeLinejoin="round" aria-hidden>
                {!l.tunnel && <path d={linePath(l.path)} stroke={OUTLINE} strokeWidth={11} />}
                <path d={linePath(l.path)} stroke="#7480ab" strokeWidth={l.tunnel ? 4 : 5} strokeDasharray={l.tunnel ? '5 6' : undefined} />
              </g>
            ))}
            {drawn.map((a) => {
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
                  onSelect={() => select(a.name)}
                />
              )
            })}
            {drawn.map((a) => <MapLabel key={a.name} area={a} state={stateOf(a)} onSelect={() => select(a.name)} />)}
          </svg>
        </div>

        <div ref={details} className="scroll-m-4 2xl:w-[340px] shrink-0">
          {area
            ? <AreaDetails area={area} map={map} enc={enc} onOpen={openEncounter} />
            : <p className="flex items-center gap-2 text-sm text-text-secondary px-1"><MapPinned className="w-4 h-4" /> Choose a place to see when it opens and what you can get there.</p>}
        </div>
      </div>
    </div>
  )
}
