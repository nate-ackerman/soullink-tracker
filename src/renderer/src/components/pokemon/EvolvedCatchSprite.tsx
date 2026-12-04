import { PokemonSprite } from './PokemonSprite'
import { useCatchEvolution } from '../../hooks/useCatchEvolution'

interface EvolvedCatchSpriteProps {
  pokemonId: number | null
  pokemonName?: string | null
  /** The catch being shown, so its evolution stop (if any) is honoured */
  catchId?: string | null
  levelCap: number | null
  size?: number
  shiny?: boolean
  grayscale?: boolean
  className?: string
}

/**
 * Drop-in replacement for PokemonSprite that resolves and renders the evolved
 * form of a Pokémon at the current level cap.  Falls back to the base sprite
 * while data is loading or when no evolution applies.
 *
 * Safe to use inside .map() because it is a component, not a hook.
 */
export function EvolvedCatchSprite({
  pokemonId,
  pokemonName,
  catchId,
  levelCap,
  size,
  shiny,
  grayscale,
  className,
}: EvolvedCatchSpriteProps) {
  const { displayId, displayName } = useCatchEvolution({ pokemonId, pokemonName, catchId, levelCap })
  return (
    <PokemonSprite
      pokemonId={displayId}
      pokemonName={displayName}
      size={size}
      shiny={shiny}
      grayscale={grayscale}
      className={className}
    />
  )
}
