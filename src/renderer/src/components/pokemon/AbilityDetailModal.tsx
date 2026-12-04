import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'
import { fetchAbility, VERSION_GROUP_TO_GEN, type AbilityData } from '../../api/pokeapi'
import { cn } from '../../utils/cn'

/** One ability by PokéAPI name or ID (the games store abilities by the same ID). */
export function useAbility(idOrName: number | string | null | undefined) {
  return useQuery({
    queryKey: ['ability', String(idOrName ?? '')],
    queryFn: () => fetchAbility(String(idOrName)),
    staleTime: Infinity,
    enabled: !!idOrName,
  })
}

/**
 * An ability's in-game description (from one of `versionGroups`) and its full
 * effect as it worked in `generation`.
 */
export function abilityText(data: AbilityData | undefined, versionGroups: string[], generation: number): { flavorText: string | null; fullEffect: string | null } {
  if (!data) return { flavorText: null, fullEffect: null }
  const flavorText = data.flavor_text_entries.find(
    (e) => e.language.name === 'en' && versionGroups.includes(e.version_group.name),
  )?.flavor_text ?? null
  // Each effect_changes entry describes how the ability behaved up to and
  // including that version group: take the earliest one at or after `generation`
  const applicableChange = data.effect_changes
    .map((c) => ({ gen: VERSION_GROUP_TO_GEN[c.version_group.name] ?? 99, c }))
    .filter(({ gen }) => gen >= generation)
    .sort((a, b) => a.gen - b.gen)[0]?.c
  const fullEffect = applicableChange?.effect_entries.find((e) => e.language.name === 'en')?.effect
    ?? data.effect_entries.find((e) => e.language.name === 'en')?.effect
    ?? data.effect_entries[0]?.effect
    ?? null
  return { flavorText, fullEffect }
}

export const abilityLabel = (name: string) => name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function AbilityDetailModal({ data, open, onClose, versionGroups, generation }: {
  data: AbilityData | undefined
  open: boolean
  onClose: () => void
  versionGroups: string[]
  generation: number
}) {
  const { flavorText, fullEffect } = useMemo(() => abilityText(data, versionGroups, generation), [data, versionGroups, generation])
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title={data ? abilityLabel(data.name) : 'Ability'} size="sm">
      {data ? (
        <div className="space-y-3">
          {flavorText && <p className="text-sm text-text-primary leading-relaxed">{flavorText}</p>}
          {fullEffect && <p className="text-sm text-text-secondary leading-relaxed">{fullEffect}</p>}
          {!flavorText && !fullEffect && <p className="text-sm text-text-muted italic">No description available.</p>}
        </div>
      ) : (
        <div className="flex items-center justify-center py-8"><Spinner size="md" /></div>
      )}
    </Modal>
  )
}

/** Wraps an ability's label so clicking it opens its description. */
export function AbilityLink({ data, versionGroups, generation, className, children }: {
  data: AbilityData | undefined
  versionGroups: string[]
  generation: number
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        disabled={!data}
        onClick={() => setOpen(true)}
        title={data ? 'Show ability details' : undefined}
        className={cn('text-left rounded hover:bg-elevated/70 transition-colors disabled:cursor-default disabled:hover:bg-transparent', className)}
      >
        {children}
      </button>
      {open && data && <AbilityDetailModal data={data} open onClose={() => setOpen(false)} versionGroups={versionGroups} generation={generation} />}
    </>
  )
}
