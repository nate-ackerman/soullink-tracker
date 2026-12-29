/**
 * romZones.ts — the place each zone (map) of Black or White is in, from the
 * game file. A battle says which zone it's in, but the game only keeps the
 * list of zones on the cartridge.
 */
import { closeSync, openSync } from 'fs'
import { Rom } from './romMoves'

const RECORD = 48
/** The place's name, by its number in the met-location list */
const PLACE = 26

/** Indexed by zone; null if this isn't a Black or White game file, or the list doesn't look right */
export function zonePlaces(path: string): number[] | null {
  try {
    const fd = openSync(path, 'r')
    try {
      const rom = new Rom(fd)
      if (rom.family !== 'bw') return null
      const zones = rom.narc('a/0/1/2')[0].data
      const places = Array.from({ length: Math.floor(zones.length / RECORD) }, (_, i) => zones[i * RECORD + PLACE])
      return places.length >= 300 && new Set(places).size >= 50 ? places : null
    } finally { closeSync(fd) }
  } catch { return null }
}
