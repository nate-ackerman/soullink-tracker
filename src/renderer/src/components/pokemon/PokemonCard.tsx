import { cn } from '../../utils/cn'
import { EvolvedCatchSprite } from './EvolvedCatchSprite'
import { StatusBadge } from './StatusBadge'
import { TypeBadge } from './TypeBadge'
import { usePokemonById, getPokemonTypes } from '../../api/pokeapi'
import { useAppStore } from '../../store/appStore'
import { useShallow } from 'zustand/react/shallow'
import type { Catch } from '../../types'

interface PokemonCardProps {
  catch_: Catch
  playerColor?: string
  compact?: boolean
  onClick?: () => void
  className?: string
}

function PokemonTypeDisplay({ pokemonId }: { pokemonId: number }) {
  const { data } = usePokemonById(pokemonId)
  const { activeRun } = useAppStore(useShallow((s) => ({ activeRun: s.activeRun })))
  const generation = activeRun?.generation ?? 6
  if (!data) return null
  const types = getPokemonTypes(data, generation)
  return (
    <div className="flex gap-1 flex-wrap">
      {types.map((t) => (
        <TypeBadge key={t} type={t} size="sm" />
      ))}
    </div>
  )
}

export function PokemonCard({ catch_, playerColor, compact, onClick, className }: PokemonCardProps) {
  const { levelCap } = useAppStore(useShallow((s) => ({ levelCap: s.levelCap })))
  const isDead = catch_.status === 'dead'

  return (
    <div
      onClick={onClick}
      className={cn(
        'rounded-lg border border-border bg-card p-3 flex items-center gap-3',
        onClick && 'cursor-pointer hover:bg-elevated transition-colors',
        isDead && 'opacity-60',
        compact && 'p-2',
        className
      )}
      style={playerColor ? { borderLeftColor: playerColor, borderLeftWidth: 3 } : undefined}
    >
      <EvolvedCatchSprite
        pokemonId={catch_.pokemon_id}
        pokemonName={catch_.pokemon_name}
        catchId={catch_.id}
        levelCap={levelCap}
        size={compact ? 40 : 52}
        grayscale={isDead}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-text-primary truncate">
            {catch_.nickname ?? catch_.pokemon_name ?? 'Unknown'}
          </span>
          <StatusBadge status={catch_.status} />
        </div>
        {catch_.nickname && catch_.pokemon_name && (
          <p className="text-xs text-text-muted capitalize">{catch_.pokemon_name}</p>
        )}
        <div className="flex items-center gap-2 mt-1">
          <span className="text-xs text-text-secondary">Lv. {levelCap ?? 5}</span>
        </div>
        {catch_.pokemon_id && !compact && <PokemonTypeDisplay pokemonId={catch_.pokemon_id} />}
      </div>
    </div>
  )
}
