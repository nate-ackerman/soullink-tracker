/**
 * romMoves6.ts — romMoves.ts for the 3DS games of Gen 6: X, Y, Omega Ruby and
 * Alpha Sapphire. The moves are stored much as in Gen 5, in other archives.
 */
import { closeSync, openSync, readSync } from 'fs'
import { is3ds, Rom3ds } from './rom3ds'
import { newPlan, ODD, planMoves, u16, type Code, type RomPlan } from './romMoves'

const LAST_SPECIES = 721
const XY = { learnsets: 'a/2/1/4', eggs: 'a/2/1/3', trainers: 'a/0/3/8', trainerMons: 'a/0/4/0', tm93: 97 }
const ORAS: typeof XY = { learnsets: 'a/1/9/1', eggs: 'a/1/9/0', trainers: 'a/0/3/6', trainerMons: 'a/0/3/8', tm93: 98 }
/** By the title ID's second half */
const GAMES: Record<number, typeof XY> = { 0x00055d00: XY, 0x00055e00: XY, 0x0011c400: ORAS, 0x0011c500: ORAS }

/** What comes just before the TMs, and before the tutors' moves with their prices, in the program */
const BEFORE_TMS = Uint8Array.of(0xd4, 0, 0xae, 0x02, 0xaf, 0x02, 0xb0, 0x02)
const BEFORE_TUTORS = Uint8Array.of(0x8a, 0x02, 0, 0, 0x30, 0, 0, 0)
const TUTORS = 60

/** The second list of the tutors' moves: one after another, split into groups, with an end */
function tutorsAgain(code: Code, moves: number[]): number[] {
  const start = Buffer.from(code.data.buffer, code.data.byteOffset, code.data.length)
  const first = Buffer.from(moves.slice(0, 6).flatMap((m) => [m & 0xff, m >> 8]))
  for (let at = start.indexOf(first); at >= 0; at = start.indexOf(first, at + 1)) {
    const places: number[] = []
    for (let o = at; places.length < moves.length; o += 2) {
      const v = u16(code.data, o)
      if (v === 0x26e) continue
      if (v !== moves[places.length]) break
      places.push(o)
    }
    if (places.length === moves.length) return places
  }
  throw new Error(ODD)
}

/** Everything to change in an open 3DS game file */
export function planMoves6(fd: number): RomPlan {
  const rom = new Rom3ds(fd)
  const game = GAMES[rom.title]
  if (!game) throw new Error('On 3DS, this works on X, Y, Omega Ruby and Alpha Sapphire.')
  const oras = game === ORAS
  const { plan, part, list, levels, eggs, setMoves } = newPlan(LAST_SPECIES, true)

  levels(rom.garc(game.learnsets))
  part('Egg moves', () => eggs(rom.garc(game.eggs)))
  part('Trainers\' set moves', () => {
    const teams = rom.garc(game.trainerMons)
    rom.garc(game.trainers).forEach((trainer, i) => {
      const team = teams[i]
      if (!i || !team || !trainer || trainer.size < 8 || !(trainer.data[0] & 1)) return
      const item = trainer.data[0] & 2
      const size = 8 + item + 8
      const count = trainer.data[oras ? 7 : 3]
      if (count * size > team.size) throw new Error(ODD)
      for (let n = 0; n < count; n++) setMoves(team, n * size + 8 + item, u16(team.data, n * size + 4))
    })
  })

  // The checksums of what's changed so far; the program has its own
  plan.patches.push(...rom.checksums(plan.patches))

  let code: Code | null = null
  const after = (bytes: Uint8Array) => {
    code ??= rom.code()
    const at = Buffer.from(code.data.buffer, code.data.byteOffset, code.data.length).indexOf(bytes)
    if (at < 0) throw new Error(ODD)
    return { code, start: at + bytes.length }
  }
  list('TMs', 'tm', () => {
    const { code, start } = after(BEFORE_TMS)
    // TM93 to 100 come after the HMs
    return { code, places: Array.from({ length: 100 }, (_, i) => start + (i < 92 ? i : i - 92 + game.tm93) * 2) }
  })
  if (oras) {
    list('Move tutors', 'tutor', () => {
      const { code, start } = after(BEFORE_TUTORS)
      const places = Array.from({ length: TUTORS }, (_, i) => start + i * 8)
      return { code, places, also: tutorsAgain(code, places.map((o) => u16(code.data, o))) }
    })
  }
  return plan
}

/** Everything to change in a DS or 3DS game file */
export function planMovesIn(path: string): RomPlan {
  const fd = openSync(path, 'r')
  try {
    const start = new Uint8Array(0x104)
    readSync(fd, start, 0, start.length, 0)
    return is3ds(start) ? planMoves6(fd) : planMoves(fd)
  } finally { closeSync(fd) }
}
