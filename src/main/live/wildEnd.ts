/**
 * When to say how a wild battle ended (both live readers).
 *
 * A battle ends the same way in memory whether the wild Pokémon got away or
 * was caught, and a caught one reaches the party or the PC only after the
 * nickname screen, which can stay open for as long as the player likes. So a
 * battle that ended without the catch showing up is 'pending' until something
 * says otherwise: the wild Pokémon had fainted, the player has moved on
 * (another battle, another map), or a couple of minutes have passed.
 */

/** How long to wait for a catch when nothing else says it's over */
const WAIT_MS = 120_000
/** Between looks in the PC while waiting (each reads a lot of memory) */
const PC_LOOK_GAP_MS = 10_000
/** How many finished ends are still watched for a catch that turns up later */
export const LATE_CATCHES = 5

export interface WildWait {
  /** Unique per battle, the same while pending and once settled */
  key: string
  endedAt: number
  /** Polls since the battle ended */
  polls: number
  /** Every wild Pokémon in it was at 0 HP: none can have been caught */
  fainted: boolean
  /** When the PC was last looked in */
  lookedAt: number
}

export function startWait(foes: { pid: number; hp?: number }[]): WildWait {
  const now = Date.now()
  return {
    key: `${(foes[0]?.pid ?? 0).toString(16)}-${now}`, endedAt: now, polls: 0,
    fainted: foes.length > 0 && foes.every((f) => f.hp === 0), lookedAt: 0,
  }
}

/**
 * One poll further on, with the wild Pokémon not in the party: whether to look
 * in the PC now, and whether it's settled (not caught, if it isn't there either).
 * Nothing is decided in the first `minPolls` polls: the party may be a moment behind.
 */
export function stepWait(w: WildWait, opts: { minPolls: number; partyFull: boolean; movedOn: boolean }): { early: boolean; lookInPc: boolean; settled: boolean } {
  w.polls++
  const early = w.polls < opts.minPolls && !opts.movedOn
  if (early) return { early, lookInPc: false, settled: false }
  const now = Date.now()
  const settled = w.fainted || opts.movedOn || now - w.endedAt >= WAIT_MS
  const lookInPc = opts.partyFull && !w.fainted && (settled || now - w.lookedAt >= PC_LOOK_GAP_MS)
  if (lookInPc) w.lookedAt = now
  return { early, lookInPc, settled }
}

/** `ends` with `end` added, or put in the place of the one with its key */
export function putEnd<T extends { key: string }>(ends: T[], end: T, max: number): T[] {
  return ends.some((e) => e.key === end.key) ? ends.map((e) => (e.key === end.key ? end : e)) : [...ends, end].slice(-max)
}
