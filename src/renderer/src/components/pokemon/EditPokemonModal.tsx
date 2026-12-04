import { useState, useEffect, useRef, useMemo } from 'react'
import { X, Plus, PauseCircle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { PokemonAutocomplete } from './PokemonAutocomplete'
import { PokemonSprite } from './PokemonSprite'
import { TypeBadge } from './TypeBadge'
import { useApi } from '../../lib/useApi'
import { useAppStore } from '../../store/appStore'
import { useShallow } from 'zustand/react/shallow'
import { usePokemonByName, usePokemonSpecies, useEvolutionChain, useMoveSearch, useMoveDetailsBatch } from '../../api/pokeapi'
import { evoStopOptions } from '../../utils/evolutionUtils'
import type { Catch } from '../../types'

const formatName = (n: string) => n.replace(/-/g, ' ')

function StageButton({ name, selected, onClick }: { name: string; selected: boolean; onClick: () => void }) {
  const { data } = usePokemonByName(name)
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-lg border transition-colors ${
        selected ? 'border-accent-teal bg-accent-teal/15' : 'border-border hover:bg-elevated'
      }`}
    >
      {data?.id
        ? <PokemonSprite pokemonId={data.id} pokemonName={name} size={36} />
        : <div className="w-9 h-9 rounded bg-elevated animate-pulse" />}
      <span className="text-[10px] capitalize text-text-secondary">{formatName(name)}</span>
    </button>
  )
}

/** Evolution stop picker for the species currently chosen in the modal. */
function EvolutionStopPicker({ speciesName, speciesId, value, onChange }: {
  speciesName: string
  speciesId: number | undefined
  value: string | null
  onChange: (stop: string | null) => void
}) {
  const { data: speciesData } = usePokemonSpecies(speciesId ?? 0)
  const { data: chainData } = useEvolutionChain(speciesData?.evolution_chain?.url ?? '')
  const options = useMemo(
    () => (chainData ? evoStopOptions(chainData.chain, speciesName) : null),
    [chainData, speciesName],
  )

  if (!options) return <p className="text-xs text-text-muted">Loading evolution line…</p>
  if (options.length === 0) return <p className="text-xs text-text-muted">This Pokémon doesn't evolve any further.</p>

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => onChange(null)}
        className={`px-3 rounded-lg border text-xs transition-colors ${
          value === null ? 'border-accent-teal bg-accent-teal/15 text-text-primary' : 'border-border text-text-secondary hover:bg-elevated'
        }`}
      >
        Keep evolving
      </button>
      {options.map((name) => (
        <StageButton key={name} name={name} selected={value === name} onClick={() => onChange(name)} />
      ))}
    </div>
  )
}

/** Free-choice move list for randomized runs (TM/HM compatibility doesn't apply). */
function MovesEditor({ moves, onChange, generation }: {
  moves: string[]
  onChange: (moves: string[]) => void
  generation: number
}) {
  const [query, setQuery] = useState('')
  const { data: results } = useMoveSearch(query, generation)
  const details = useMoveDetailsBatch(moves)
  const shown = query.trim().length >= 2 ? (results ?? []).filter((m) => !moves.includes(m.name)).slice(0, 8) : []

  function add(name: string) {
    onChange([...moves, name])
    setQuery('')
  }

  return (
    <div className="space-y-2">
      {moves.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {moves.map((m) => {
            const type = details.get(m)?.type.name
            return (
              <span key={m} className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded border border-border bg-elevated text-xs capitalize text-text-primary">
                {type && <TypeBadge type={type} size="sm" />}
                {formatName(m)}
                <button type="button" onClick={() => onChange(moves.filter((x) => x !== m))} className="p-0.5 rounded text-text-muted hover:text-text-primary hover:bg-card" title="Remove move">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )
          })}
        </div>
      ) : (
        <p className="text-xs text-text-muted">No moves added yet.</p>
      )}
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); add(shown[0].name) } }}
        placeholder="Search any move to add…"
        className="w-full text-xs bg-input border border-border rounded px-3 py-2 text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-border-light"
      />
      {shown.length > 0 && (
        <div className="border border-border rounded divide-y divide-border/60 max-h-48 overflow-y-auto">
          {shown.map((m) => (
            <button
              key={m.name}
              type="button"
              onClick={() => add(m.name)}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs capitalize text-text-primary hover:bg-elevated"
            >
              <Plus className="w-3 h-3 text-text-muted" /> {formatName(m.name)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function EditPokemonModal({
  open, onClose, catch_, onSaved
}: {
  open: boolean
  onClose: () => void
  catch_: Catch | null
  onSaved: () => void
}) {
  const [pokemonName, setPokemonName] = useState('')
  const [pokemonId, setPokemonId] = useState<number | undefined>()
  const [evoStop, setEvoStop] = useState<string | null>(null)
  const [moves, setMoves] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const prevId = useRef<string | undefined>()
  const api = useApi()
  const { optimisticUpdateCatch, updateCatchMeta, activeRun } = useAppStore(useShallow((s) => ({
    optimisticUpdateCatch: s.optimisticUpdateCatch, updateCatchMeta: s.updateCatchMeta, activeRun: s.activeRun,
  })))
  const meta = catch_ ? activeRun?.ruleset.catchMeta?.[catch_.id] : undefined
  const randomized = activeRun?.ruleset.randomized ?? false
  const { data: resolved } = usePokemonByName(pokemonName)

  // Load the catch's saved values each time the modal opens (or switches catch)
  useEffect(() => {
    const key = open && catch_ ? catch_.id : undefined
    if (key !== prevId.current) {
      prevId.current = key
      if (!key) return
      setPokemonName(catch_?.pokemon_name ?? '')
      setPokemonId(catch_?.pokemon_id ?? undefined)
      setEvoStop(meta?.evoStop ?? null)
      setMoves(meta?.moves ?? [])
    }
  })

  async function handleSave() {
    if (!catch_ || !pokemonName) return
    setLoading(true)
    try {
      const resolvedId = resolved?.id ?? pokemonId
      const speciesChanged = pokemonName !== catch_.pokemon_name || (resolvedId ?? null) !== catch_.pokemon_id
      const metaChanged =
        (evoStop ?? null) !== (meta?.evoStop ?? null) ||
        JSON.stringify(moves) !== JSON.stringify(meta?.moves ?? [])
      if (speciesChanged) optimisticUpdateCatch(catch_.id, { pokemon_id: resolvedId ?? null, pokemon_name: pokemonName })
      const metaWrite = metaChanged ? updateCatchMeta(catch_.id, { evoStop, moves }) : Promise.resolve()
      onClose()
      if (speciesChanged) {
        await api.catches.update(catch_.id, {
          pokemon_id: resolvedId ?? null,
          pokemon_name: pokemonName,
        } as Partial<Catch>)
      }
      await metaWrite
      onSaved()
    } finally {
      setLoading(false)
    }
  }

  if (!catch_) return null

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Edit Pokémon">
      <div className="space-y-5 overflow-y-auto">
        <section className="space-y-2">
          <p className="text-xs text-text-muted">
            Change the Pokémon species (e.g. after a friendship/trade/item evolution).
          </p>
          <PokemonAutocomplete
            key={catch_.id}
            value={pokemonName}
            onChange={(name, id) => { setPokemonName(name); if (id) setPokemonId(id) }}
          />
        </section>

        <section className="space-y-2 border-t border-border/50 pt-4">
          <div>
            <p className="text-sm font-medium text-text-primary flex items-center gap-1.5">
              <PauseCircle className="w-4 h-4 text-amber-400" /> Stop evolving at
            </p>
            <p className="text-xs text-text-muted">
              It still evolves up to the stage you pick, then stays there through level-ups until you set it back to “Keep evolving”.
              Party suggestions use that stage's stats and types.
            </p>
          </div>
          <EvolutionStopPicker
            speciesName={pokemonName}
            speciesId={resolved?.id ?? pokemonId}
            value={evoStop}
            onChange={setEvoStop}
          />
        </section>

        {randomized && (
          <section className="space-y-2 border-t border-border/50 pt-4">
            <div>
              <p className="text-sm font-medium text-text-primary">Moves</p>
              <p className="text-xs text-text-muted">
                Moves this Pokémon has learned from TMs, tutors or anywhere else. Any move can be added.
                Pokémon Data's Matchups tab uses them to find super-effective attackers in your party.
              </p>
            </div>
            <MovesEditor moves={moves} onChange={setMoves} generation={activeRun?.generation ?? 9} />
          </section>
        )}

        <div className="flex gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Cancel</Button>
          <Button onClick={handleSave} loading={loading} disabled={!pokemonName} className="flex-1">
            Save
          </Button>
        </div>
      </div>
    </Modal>
  )
}
