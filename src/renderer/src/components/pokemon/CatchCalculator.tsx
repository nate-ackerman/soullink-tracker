import { useMemo, useState } from 'react'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card'
import { ProgressBar } from '../ui/ProgressBar'
import { useStatGeneration } from '../../hooks/useMoveGeneration'
import { useSessionState } from '../../hooks/useSessionState'
import { baseStats } from '../../utils/stats'
import type { PokemonData, PokemonSpeciesData } from '../../api/pokeapi'
import {
  getAvailableBalls, getBallBonus, calculateCatchProbability, calculateAllBalls,
  statusBonus as getStatusBonus, STATUS_OPTIONS,
} from '../../utils/catchRate'

function getBallSpriteUrl(id: string): string {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${id.replace('ball', '-ball')}.png`
}
function BallIcon({ id, size = 24 }: { id: string; size?: number }) {
  return <img src={getBallSpriteUrl(id)} alt="" width={size} height={size} style={{ imageRendering: 'pixelated' }} />
}
function getProbColor(prob: number): string {
  if (prob >= 0.75) return '#22c55e'
  if (prob >= 0.4)  return '#f59e0b'
  if (prob >= 0.15) return '#f97316'
  return '#ef4444'
}

/** The wild Pokémon as it is right now in a live battle */
export interface LiveCatchTarget {
  hp: number
  maxHp: number
  /** A STATUS_BONUSES key */
  status: string
  /** Its types, for the Net Ball */
  types: string[]
}

export function CatchCalculator({ pokemonData, speciesData, generation, gameId, level, storagePrefix = '', live }: {
  pokemonData: PokemonData | undefined
  speciesData: PokemonSpeciesData | undefined
  generation: number
  gameId: string
  /** Wild Pokémon's level */
  level: number
  storagePrefix?: string
  /** Read from the game: HP (as a bar only) and status are shown instead of being set by hand */
  live?: LiveCatchTarget
}) {
  const [storedTurns, setStoredTurns] = useSessionState(`${storagePrefix}catchcalc_turns`, '1')
  // A live battle starts at turn 1, whatever was last typed in the Pokémon Data tab
  const [liveTurns, setLiveTurns] = useState('1')
  const [turns, setTurns] = live ? [liveTurns, setLiveTurns] : [storedTurns, setStoredTurns]
  const [hpPercent, setHpPercent] = useSessionState(`${storagePrefix}catchcalc_hp`, '100')
  const [storedStatus, setStatus] = useSessionState(`${storagePrefix}catchcalc_status`, 'none')
  const [selectedBall, setSelectedBall] = useSessionState(`${storagePrefix}catchcalc_ball`, 'pokeball')

  const availableBalls = useMemo(() => getAvailableBalls(gameId, generation), [gameId, generation])
  const activeBallId = availableBalls.some((b) => b.id === selectedBall) ? selectedBall : 'pokeball'
  const selectedBallData = availableBalls.find((b) => b.id === activeBallId) ?? availableBalls[0]

  const statGen = useStatGeneration()
  const turnCount = Math.max(1, Math.min(99, parseInt(turns) || 1))
  const baseHp = pokemonData ? baseStats(pokemonData, statGen).hp : 45
  const maxHp = live ? Math.max(1, live.maxHp) : pokemonData ? Math.floor((2 * baseHp * level) / 100) + level + 10 : 100
  const hpPct = Math.max(1, Math.min(100, parseFloat(hpPercent) || 100))
  const currentHp = live ? Math.max(1, Math.min(maxHp, live.hp)) : Math.max(1, Math.floor((maxHp * hpPct) / 100))
  const status = live ? live.status : storedStatus
  const catchRate = speciesData?.capture_rate ?? 45
  const statusBonus = getStatusBonus(status, generation)
  // In a live battle the Net Ball's condition is known
  const netBallWorks = !live || live.types.some((t) => t === 'water' || t === 'bug')
  const ballBonus = (id: string) => (id === 'netball' && !netBallWorks ? 1 : getBallBonus(id, level, turnCount, generation))
  const selectedBallBonus = ballBonus(activeBallId)
  const hasTurnBalls = availableBalls.some((b) => b.id === 'timerball' || b.id === 'quickball')

  const mainResult = useMemo(() => calculateCatchProbability({ maxHp, currentHp, catchRate, ballBonus: selectedBallBonus, statusBonus, generation }), [maxHp, currentHp, catchRate, selectedBallBonus, statusBonus, generation])
  const allBallResults = useMemo(() => calculateAllBalls({ maxHp, currentHp, catchRate, statusBonus, generation, level, turns: turnCount }, availableBalls)
    .map((b) => (b.id === 'netball' && !netBallWorks
      ? { ...b, ...calculateCatchProbability({ maxHp, currentHp, catchRate, ballBonus: 1, statusBonus, generation }), ballBonus: 1, note: 'not Water/Bug' }
      : b))
    .sort((a, b) => b.probability - a.probability), [maxHp, currentHp, catchRate, statusBonus, generation, level, turnCount, availableBalls, netBallWorks])
  const ballOptions = availableBalls.map((b) => ({ value: b.id, label: b.note ? `${b.name} (${b.note})` : b.name }))
  const statusName = STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status

  if (!pokemonData) {
    return <div className="text-center py-12 text-text-muted text-sm">Search for a Pokémon above to use the catch calculator.</div>
  }

  return (
    <div className={`space-y-4 ${live ? '' : 'p-4 max-w-2xl'}`}>
      {/* Catch rate summary */}
      <div className="flex items-center gap-3 px-3 py-2 bg-elevated rounded-lg border border-border text-sm">
        <span className="text-text-muted">Base catch rate:</span>
        <span className="font-bold text-text-primary">{catchRate}</span>
        <span className="text-text-muted">Gen {generation} formula</span>
      </div>

      <Card>
        <CardContent className="space-y-3 pt-4">
          {/* Level + Turns */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-medium text-text-secondary mb-1">Wild Pokémon Level</p>
              <p className="text-sm text-text-primary py-1.5">Lv. {level} <span className="text-[10px] text-text-muted">{live ? '(from the game)' : '(set beside the search box)'}</span></p>
              {!live && <p className="text-[10px] text-text-muted mt-0.5">Max HP: <span className="font-medium text-text-secondary">{maxHp}</span> (base {baseHp})</p>}
            </div>
            <div>
              <Input label="Turn number" type="number" min="1" max="99" value={turns} onChange={(e) => setTurns(e.target.value)} placeholder="1+" />
              {hasTurnBalls && (
                <p className="text-[10px] text-text-muted mt-0.5">
                  Affects {[availableBalls.some(b => b.id === 'timerball') && 'Timer Ball', availableBalls.some(b => b.id === 'quickball') && 'Quick Ball'].filter(Boolean).join(', ')}
                </p>
              )}
            </div>
          </div>

          {/* HP + Status */}
          {live ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs font-medium text-text-secondary mb-1">HP <span className="text-[10px] font-normal text-text-muted">(from the game)</span></p>
                <ProgressBar value={currentHp} max={maxHp} color={currentHp / maxHp > 0.5 ? '#22c55e' : currentHp / maxHp > 0.2 ? '#f59e0b' : '#ef4444'} />
                <p className="text-[10px] text-text-muted mt-0.5">The odds use its exact HP; only the bar is shown, as in the game.</p>
              </div>
              <div>
                <p className="text-xs font-medium text-text-secondary mb-1">Status <span className="text-[10px] font-normal text-text-muted">(from the game)</span></p>
                <p className={`text-sm py-1.5 ${status === 'none' ? 'text-text-muted' : 'text-amber-400'}`}>
                  {status === 'none' ? 'None' : statusName} <span className="text-[10px] text-text-muted">×{statusBonus}</span>
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Input label={`HP Percentage (${hpPct}%)`} type="range" min="1" max="100" value={hpPercent} onChange={(e) => setHpPercent(e.target.value)} className="h-2 accent-accent-red px-0 py-0 border-0 bg-transparent" />
                <div className="flex justify-between text-xs text-text-muted mt-1">
                  <span>1%</span>
                  <span className="flex flex-col items-center gap-0.5">
                    <span className="text-accent-red font-semibold text-sm leading-none">{hpPct}%</span>
                    <span className="text-[10px]">current</span>
                  </span>
                  <span>100%</span>
                </div>
              </div>
              <Select label="Status Condition" options={STATUS_OPTIONS} value={status} onChange={(e) => setStatus(e.target.value)} />
            </div>
          )}

          <Select label="Poké Ball" options={ballOptions} value={activeBallId} onChange={(e) => setSelectedBall(e.target.value)} />
        </CardContent>
      </Card>

      {/* Main result */}
      <Card className="border-border-light">
        <CardContent className="pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BallIcon id={activeBallId} size={32} />
              <div>
                <span className="text-sm text-text-secondary">{selectedBallData.name}</span>
                {selectedBallData.note && <span className="text-xs text-text-muted ml-1.5">({selectedBallData.note})</span>}
                <p className="text-xs text-text-muted">×{selectedBallBonus.toFixed(selectedBallBonus % 1 === 0 ? 0 : 1)} ball bonus</p>
              </div>
            </div>
            <span className="text-2xl font-bold" style={{ color: getProbColor(mainResult.probability) }}>{mainResult.percentDisplay}</span>
          </div>
          <ProgressBar value={mainResult.probability * 100} max={100} color={getProbColor(mainResult.probability)} showPercent={false} />
          <div className="flex gap-4 text-sm">
            <div><p className="text-text-muted text-xs">Expected balls</p><p className="font-medium text-text-primary">{mainResult.probability >= 1 ? '1' : mainResult.expectedBalls.toFixed(1)}</p></div>
            {!live && <div><p className="text-text-muted text-xs">HP (approx)</p><p className="font-medium text-text-primary">{currentHp} / {maxHp}</p></div>}
            <div><p className="text-text-muted text-xs">Catch rate</p><p className="font-medium text-text-primary">{catchRate}</p></div>
          </div>
        </CardContent>
      </Card>

      {/* All ball comparison */}
      <Card>
        <CardHeader><CardTitle>All Ball Comparison</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {allBallResults.map((ball) => (
            <div key={ball.id} className="flex items-center gap-3">
              <div className="w-36 shrink-0 flex items-center gap-1.5">
                <BallIcon id={ball.id} size={20} />
                <div className="min-w-0">
                  <p className="text-xs text-text-secondary truncate">{ball.name}</p>
                  <p className="text-[10px] text-text-muted">{ball.note ? `${ball.note} · ×${ball.ballBonus.toFixed(ball.ballBonus % 1 === 0 ? 0 : 1)}` : `×${ball.ballBonus.toFixed(ball.ballBonus % 1 === 0 ? 0 : 1)}`}</p>
                </div>
              </div>
              <div className="flex-1"><ProgressBar value={ball.probability * 100} max={100} color={getProbColor(ball.probability)} /></div>
              <span className="text-xs font-medium w-14 text-right" style={{ color: getProbColor(ball.probability) }}>{ball.percentDisplay}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
