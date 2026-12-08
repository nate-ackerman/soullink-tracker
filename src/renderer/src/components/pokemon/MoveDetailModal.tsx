import { useMemo, useState, type ReactNode } from 'react'
import { Modal } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'
import { TypeBadge } from './TypeBadge'
import { VERSION_GROUP_TO_GEN, type MoveData } from '../../api/pokeapi'
import { cn } from '../../utils/cn'

/**
 * Move details (type, category, power, accuracy, PP, effect) as of
 * `generation`, or the generation the data was converted to (moveAsOf).
 */
export function MoveDetailModal({ moveName, moveData, open, onClose, generation: gameGeneration }: { moveName: string; moveData: MoveData | undefined; open: boolean; onClose: () => void; generation: number }) {
  const generation = moveData?.generation ?? gameGeneration
  const effectText = useMemo(() => {
    if (!moveData) return null
    const applicableChange = moveData.effect_changes
      ?.map(c => ({ gen: VERSION_GROUP_TO_GEN[c.version_group.name] ?? 99, c }))
      .filter(({ gen }) => gen >= generation)
      .sort((a, b) => a.gen - b.gen)[0]?.c
    return (
      applicableChange?.effect_entries.find(e => e.language.name === 'en')?.effect
      ?? moveData.effect_entries.find((e) => e.language.name === 'en')?.effect
      ?? moveData.effect_entries[0]?.effect
      ?? null
    )
  }, [moveData, generation])

  const displayEffect = effectText && moveData?.effect_chance != null
    ? effectText.replace(/\$effect_chance/g, String(moveData.effect_chance))
    : effectText

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title={moveName.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} size="sm">
      {moveData ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <TypeBadge type={moveData.type.name} size="sm" />
            <span className={`text-xs px-1.5 py-0.5 rounded capitalize ${
              moveData.damage_class.name === 'physical'
                ? 'bg-red-900/30 text-red-400'
                : moveData.damage_class.name === 'special'
                ? 'bg-blue-900/30 text-blue-400'
                : 'bg-gray-700/30 text-gray-400'
            }`}>
              {moveData.damage_class.name}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-elevated rounded p-2">
              <p className="text-sm font-bold text-text-primary">{moveData.power ?? '—'}</p>
              <p className="text-[10px] text-text-muted uppercase">Power</p>
            </div>
            <div className="bg-elevated rounded p-2">
              <p className="text-sm font-bold text-text-primary">{moveData.accuracy ? `${moveData.accuracy}%` : '—'}</p>
              <p className="text-[10px] text-text-muted uppercase">Accuracy</p>
            </div>
            <div className="bg-elevated rounded p-2">
              <p className="text-sm font-bold text-text-primary">{moveData.pp ?? '—'}</p>
              <p className="text-[10px] text-text-muted uppercase">PP</p>
            </div>
          </div>
          {displayEffect && (
            <p className="text-sm text-text-secondary leading-relaxed">{displayEffect}</p>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-center py-8">
          <Spinner size="md" />
        </div>
      )}
    </Modal>
  )
}

/** Wraps a move's label so clicking it opens its details. */
export function MoveLink({ data, generation, className, children }: {
  data: MoveData | undefined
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
        title={data ? 'Show move details' : undefined}
        className={cn('text-left rounded hover:bg-elevated/70 transition-colors disabled:cursor-default disabled:hover:bg-transparent', className)}
      >
        {children}
      </button>
      {open && data && <MoveDetailModal moveName={data.name} moveData={data} open onClose={() => setOpen(false)} generation={generation} />}
    </>
  )
}
