/**
 * romMoves.ts — takes Dragon Rage and Sonic Boom out of a DS Pokémon game
 * (Diamond to White 2; romMoves6.ts has the 3DS ones), putting another move wherever they're learned.
 *
 * Covers level-up moves, egg moves, trainers' Pokémon with set moves, TMs and
 * the move tutors. Move numbers are swapped where they stand, so nothing in
 * the file moves; TMs and tutors can be in compressed program code, which may
 * change length a little and must still fit where it was.
 */
import { fstatSync, readSync } from 'fs'
import { blzEdit, blzUnpack } from './blz'

export const DRAGON_RAGE = 82
export const SONIC_BOOM = 49
const M = { bite: 44, tackle: 33, quickAttack: 98, swift: 129, dragonBreath: 225, twister: 239, aerialAce: 332, dragonPulse: 406, dragonTail: 525 }

const MOVE_NAMES: Record<number, string> = {
  [DRAGON_RAGE]: 'Dragon Rage', [SONIC_BOOM]: 'Sonic Boom', [M.bite]: 'Bite', [M.tackle]: 'Tackle', [M.quickAttack]: 'Quick Attack', [M.swift]: 'Swift',
  [M.dragonBreath]: 'Dragon Breath', [M.twister]: 'Twister', [M.aerialAce]: 'Aerial Ace', [M.dragonPulse]: 'Dragon Pulse', [M.dragonTail]: 'Dragon Tail',
}

export interface MoveChange {
  where: 'level' | 'egg' | 'trainer' | 'tm' | 'tutor'
  /** National dex number (level, egg, trainer); 0 for another form, whose number isn't its species' */
  species?: number
  level?: number
  /** TM number */
  tm?: number
  from: string
  to: string
}

/** Bytes to write at a place in the file */
export interface Patch { at: number; bytes: Uint8Array }
export interface RomPlan { changes: MoveChange[]; patches: Patch[]; /** What couldn't be looked through or changed */ notes: string[] }

type Family = 'dp' | 'pt' | 'hgss' | 'bw' | 'b2w2'
const FAMILY: Record<string, Family> = { ADA: 'dp', APA: 'dp', CPU: 'pt', IPK: 'hgss', IPG: 'hgss', IRB: 'bw', IRA: 'bw', IRE: 'b2w2', IRD: 'b2w2' }

const FILES: Record<Family, { learnsets: string; eggs?: string; trainers: string; trainerMons: string; driftveil?: string }> = {
  dp: { learnsets: 'poketool/personal/wotbl.narc', trainers: 'poketool/trainer/trdata.narc', trainerMons: 'poketool/trainer/trpoke.narc' },
  pt: { learnsets: 'poketool/personal/wotbl.narc', trainers: 'poketool/trainer/trdata.narc', trainerMons: 'poketool/trainer/trpoke.narc' },
  hgss: { learnsets: 'a/0/3/3', eggs: 'a/2/2/9', trainers: 'a/0/5/5', trainerMons: 'a/0/5/6' },
  bw: { learnsets: 'a/0/1/8', eggs: 'a/1/2/3', trainers: 'a/0/9/2', trainerMons: 'a/0/9/3' },
  b2w2: { learnsets: 'a/0/1/8', eggs: 'a/1/2/4', trainers: 'a/0/9/1', trainerMons: 'a/0/9/2', driftveil: 'a/2/5/0' },
}

/** Where the tutors' moves are in an overlay, by the region letter of the game code */
const TUTORS: Partial<Record<Family, { overlay: number; count: number; stride: number; at: (code: string) => number | undefined }>> = {
  pt: { overlay: 5, count: 38, stride: 12, at: (c) => ({ E: 0x2ff64, J: 0x2fd54, D: 0x2ff80, F: 0x2ff6c, S: 0x2ff6c, I: 0x2ff74, K: 0x2ff5c })[c[3]] },
  hgss: { overlay: 1, count: 52, stride: 4, at: (c) => (c[3] === 'J' ? 0x23954 : 0x23ae0) },
  b2w2: {
    overlay: 36, count: 60, stride: 12,
    at: (c) => {
      const black = ({ O: 0x51538, F: 0x5152c, D: 0x5155c, I: 0x51554, S: 0x5153c, J: 0x512dc, K: 0x5160c } as Record<string, number>)[c[3]]
      return black && (c.startsWith('IRD') ? black - 12 : black)
    },
  },
}

export const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0
const w16 = (v: number) => Uint8Array.of(v & 0xff, v >> 8)
const w32 = (v: number) => Uint8Array.of(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24)
const put = (b: Uint8Array, at: number, bytes: Uint8Array) => b.set(bytes, at)
const isBanned = (move: number) => move === DRAGON_RAGE || move === SONIC_BOOM

const NOT_A_GAME = 'This isn\'t a DS Pokémon game (Diamond to White 2).'
export const ODD = 'The moves in this game file aren\'t stored the way the original game does it, so it can\'t be changed safely.'

// ── Replacements ─────────────────────────────────────────────────────────────

/**
 * What to learn instead. Dragon Rage: what the Pokémon got in Gen 8 where it
 * had Dragon Rage (mostly Dragon Breath). Sonic Boom: Tackle, or Quick Attack
 * if it learns Tackle anyway.
 */
export function replacementFor(move: number, species: number, learns: Set<number>, dragonTail: boolean): number {
  if (move === DRAGON_RAGE) {
    if (species === 130) return M.twister
    // Dratini's line and Druddigon: Dragon Tail, which Gen 4 doesn't have
    if (([147, 148, 149].includes(species) || species === 621) && dragonTail) return M.dragonTail
    // Axew's line got no early Dragon move: Bite is what Gen 8 added there
    if (species >= 610 && species <= 612) return M.bite
    return M.dragonBreath
  }
  if (!learns.has(M.tackle)) return M.tackle
  if (!learns.has(M.quickAttack)) return M.quickAttack
  // Yanma's line learns both: it got Aerial Ace there in Gen 8
  return species === 193 || species === 469 ? M.aerialAce : M.swift
}

/** The first of the choices that isn't there already, for lists that shouldn't have a move twice */
const firstNew = (choices: number[], there: number[]) => choices.find((m) => !there.includes(m)) ?? choices[0]
const spares = (move: number) => (move === DRAGON_RAGE ? [M.dragonBreath, M.twister, M.dragonPulse] : [M.tackle, M.quickAttack, M.swift])

// ── The file ─────────────────────────────────────────────────────────────────

export interface Region { at: number; size: number }

export class Rom {
  readonly header: Uint8Array
  readonly code: string
  readonly family: Family
  readonly size: number
  /** Where the list of overlays is; moves if the program before it needs the room */
  overlayTable: number
  readonly overlays = new Map<number, Code>()
  private fat: Uint8Array
  private paths = new Map<string, number>()

  constructor(private fd: number) {
    this.size = fstatSync(fd).size
    if (this.size < 0x4000) throw new Error(NOT_A_GAME)
    this.header = this.read(0, 0x200)
    this.code = String.fromCharCode(...this.header.subarray(0x0c, 0x10))
    const family = FAMILY[this.code.slice(0, 3)]
    if (!family) throw new Error(NOT_A_GAME)
    this.family = family
    this.overlayTable = u32(this.header, 0x50)
    this.fat = this.read(u32(this.header, 0x48), u32(this.header, 0x4c))
    this.readNames()
  }

  read(at: number, length: number): Uint8Array {
    if (at < 0 || length < 0 || at + length > this.size) throw new Error('The game file is incomplete or damaged.')
    const b = new Uint8Array(length)
    let done = 0
    while (done < length) {
      const n = readSync(this.fd, b, done, length - done, at + done)
      if (!n) throw new Error('The game file is incomplete or damaged.')
      done += n
    }
    return b
  }

  /** The file name table: each folder's names, with files numbered on from its first */
  private readNames(): void {
    const names = this.read(u32(this.header, 0x40), u32(this.header, 0x44))
    const walk = (folder: number, prefix: string, depth: number) => {
      if (depth > 16) return
      let o = u32(names, folder * 8)
      let id = u16(names, folder * 8 + 4)
      while (o < names.length && names[o]) {
        const length = names[o] & 0x7f
        const name = String.fromCharCode(...names.subarray(o + 1, o + 1 + length))
        const isFolder = names[o] > 0x7f
        o += 1 + length
        if (isFolder) { walk(u16(names, o) & 0xfff, `${prefix}${name}/`, depth + 1); o += 2 } else this.paths.set(prefix + name, id++)
      }
    }
    walk(0, '', 0)
  }

  byId(id: number): Region {
    const at = u32(this.fat, id * 8)
    return { at, size: u32(this.fat, id * 8 + 4) - at }
  }

  fatAt(id: number): number { return u32(this.header, 0x48) + id * 8 }

  /** The files inside a NARC archive, as places in the game file */
  narc(path: string): (Region & { data: Uint8Array })[] {
    const id = this.paths.get(path)
    if (id === undefined) throw new Error(ODD)
    const whole = this.byId(id)
    const b = this.read(whole.at, whole.size)
    const sections = new Map<string, number>()
    for (let i = 0, o = u16(b, 12); i < u16(b, 14); i++, o += u32(b, o + 4)) {
      if (o + 8 > b.length || !u32(b, o + 4)) throw new Error(ODD)
      sections.set(String.fromCharCode(...b.subarray(o, o + 4)), o)
    }
    const list = sections.get('BTAF')
    const contents = sections.get('GMIF')
    if (list === undefined || contents === undefined) throw new Error(ODD)
    return Array.from({ length: u16(b, list + 8) }, (_, i) => {
      const start = contents + 8 + u32(b, list + 12 + i * 8)
      const end = contents + 8 + u32(b, list + 16 + i * 8)
      if (end < start || end > b.length) throw new Error(ODD)
      return { at: whole.at + start, size: end - start, data: b.subarray(start, end) }
    })
  }

  /** How far a part of the file could grow before it reaches the next (`skip`: one that can move, by its place in the header) */
  roomFrom(at: number, skip = 0): number {
    const starts = [0x20, 0x30, 0x40, 0x48, 0x50, 0x58, 0x68].filter((o) => o !== skip).map((o) => u32(this.header, o))
    for (let o = 0; o < this.fat.length; o += 8) starts.push(u32(this.fat, o))
    return Math.min(this.size, ...starts.filter((s) => s > at)) - at
  }
}

/** Program code that may be compressed: read it unpacked, and turn changes to it into changes to the file */
export interface Code { data: Uint8Array; edit: (edits: Patch[]) => Patch[] | null }

/** Cached, and each round of edits includes the ones before: Platinum has two lists in one overlay */
function readOverlay(rom: Rom, number: number): Code {
  const cached = rom.overlays.get(number)
  if (cached) return cached
  const code = openOverlay(rom, number)
  const all: Patch[] = []
  const shared: Code = { data: code.data, edit: (edits) => { const patches = code.edit([...all, ...edits]); if (patches) all.push(...edits); return patches } }
  rom.overlays.set(number, shared)
  return shared
}

function openOverlay(rom: Rom, number: number): Code {
  const entry = rom.read(u32(rom.header, 0x50) + number * 32, 32)
  const id = u32(entry, 24)
  const place = rom.byId(id)
  const raw = rom.read(place.at, place.size)
  if (!(entry[31] & 1)) return { data: raw, edit: (edits) => edits.map((e) => ({ at: place.at + e.at, bytes: e.bytes })) }
  const packed = u32(entry, 28) & 0xffffff
  if (!packed || packed > raw.length) throw new Error(ODD)
  const body = raw.subarray(0, packed)
  return {
    data: blzUnpack(body),
    edit: (edits) => {
      const next = blzEdit(body, (d) => edits.forEach((e) => put(d, e.at, e.bytes)))
      if (next.length > rom.roomFrom(place.at)) return null
      return [
        { at: place.at, bytes: next },
        { at: rom.fatAt(id) + 4, bytes: w32(place.at + next.length) },
        { at: rom.overlayTable + number * 32 + 28, bytes: Uint8Array.of(next.length & 0xff, (next.length >> 8) & 0xff, next.length >> 16) },
      ]
    },
  }
}

function crc16(b: Uint8Array): number {
  let c = 0xffff
  for (const v of b) { c ^= v; for (let i = 0; i < 8; i++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1 }
  return c
}

function readArm9(rom: Rom): Code {
  const at = u32(rom.header, 0x20)
  const ram = u32(rom.header, 0x28)
  const size = u32(rom.header, 0x2c)
  const raw = rom.read(at, size)
  // The program's own notes on itself, found by the two numbers that end them, say where it ends if it's compressed
  let endAt = -1
  for (let o = 0; o + 8 <= Math.min(raw.length, 0x4000); o += 4) if (u32(raw, o) === 0xdec00621 && u32(raw, o + 4) === 0x2106c0de) { endAt = o - 8; break }
  const packedEnd = endAt >= 0 ? u32(raw, endAt) : 0
  if (!packedEnd) return { data: raw, edit: (edits) => edits.map((e) => ({ at: at + e.at, bytes: e.bytes })) }
  if (packedEnd - ram !== size) throw new Error(ODD)
  return {
    data: blzUnpack(raw),
    edit: (edits) => {
      // The console needs the first 0x4000 bytes as they are
      const next = blzEdit(raw, (d) => edits.forEach((e) => put(d, e.at, e.bytes)), 0x4000)
      put(next, endAt, w32(ram + next.length))
      // A 12-byte footer may follow the program, and moves with it
      const footer = rom.read(at + size, 12)
      const all = new Uint8Array(next.length + (u32(footer, 0) === 0xdec00621 ? 12 : 0))
      put(all, 0, next)
      if (all.length > next.length) put(all, next.length, footer)
      const patches: Patch[] = [{ at, bytes: all }]
      const header = rom.header.slice(0, 0x15e)
      put(header, 0x2c, w32(next.length))
      if (all.length > rom.roomFrom(at)) {
        // Randomizers put the list of overlays straight after the program, with some room after that: move it along
        const table = rom.read(u32(rom.header, 0x50), u32(rom.header, 0x54))
        const to = at + all.length
        if (rom.overlayTable < at || to + table.length > at + rom.roomFrom(at, 0x50)) return null
        rom.overlayTable = to
        patches.push({ at: to, bytes: table })
        put(header, 0x50, w32(to))
      }
      return [...patches, { at: 0x2c, bytes: header.slice(0x2c, 0x30) }, { at: 0x50, bytes: header.slice(0x50, 0x54) }, { at: 0x15e, bytes: w16(crc16(header)) }]
    },
  }
}

function indexOf(b: Uint8Array, bytes: number[]): number {
  for (let i = b.indexOf(bytes[0]); i >= 0; i = b.indexOf(bytes[0], i + 1)) if (bytes.every((v, k) => b[i + k] === v)) return i
  return -1
}

// ── What's found ─────────────────────────────────────────────────────────────

/** A list of moves in program code: `places` is where each one is, `also` where the same list is again */
interface MoveList { code: Code; places: number[]; also?: number[] }

type Contents = Region & { data: Uint8Array }

/** An empty plan, and the ways to add to it. `wide`: moves are a u16 each everywhere, as in Gen 5 and 6 */
export function newPlan(lastSpecies: number, wide: boolean) {
  const plan: RomPlan = { changes: [], patches: [], notes: [] }
  const add = (at: number, bytes: Uint8Array, change: Omit<MoveChange, 'from' | 'to'>, from: number, to: number) => {
    plan.patches.push({ at, bytes })
    plan.changes.push({ ...change, from: MOVE_NAMES[from], to: MOVE_NAMES[to] })
  }
  const speciesOf = (n: number) => (n <= lastSpecies ? n : 0)
  // Level-up moves are what matters most: trouble with another part is noted, and that part left as it was
  const part = (what: string, look: () => void) => {
    const [changes, patches] = [plan.changes.length, plan.patches.length]
    try { look() } catch {
      plan.changes.length = changes
      plan.patches.length = patches
      plan.notes.push(`${what} couldn't be checked in this game file.`)
    }
  }
  /** The TMs or tutors */
  const list = (what: string, where: 'tm' | 'tutor', read: () => MoveList | null) => {
    part(what, () => {
      const got = read()
      const moves = got?.places.map((o) => u16(got.code.data, o)) ?? []
      // A list of different, possible moves is what should be there
      if (!got || moves.some((m) => m < 1 || m > 1023) || new Set(moves).size < moves.length * 0.8) throw new Error(ODD)
      const edits: Patch[] = []
      const found: MoveChange[] = []
      moves.forEach((move, i) => {
        if (!isBanned(move)) return
        const to = firstNew(spares(move), moves)
        moves[i] = to
        for (const places of [got.places, got.also]) if (places) edits.push({ at: places[i], bytes: w16(to) })
        found.push({ where, ...(where === 'tm' && { tm: i + 1 }), from: MOVE_NAMES[move], to: MOVE_NAMES[to] })
      })
      if (!edits.length) return
      const patches = got.code.edit(edits)
      if (!patches) { plan.notes.push(`${what} couldn't be changed: there's no room left for them in the file.`); return }
      plan.patches.push(...patches)
      plan.changes.push(...found)
    })
  }

  const learns: Set<number>[] = []
  const knownBy = (species: number) => learns[species] ?? new Set<number>()
  /** Level-up moves. Gen 4: 9 bits of move and 7 of level; from Gen 5: a u16 each. All ones ends the list */
  const levels = (files: (Contents | null)[]) => {
    const step = wide ? 4 : 2
    if (files.length <= lastSpecies) throw new Error(ODD)
    files.forEach((file, species) => {
      // Slot 0 and those after the last species (eggs, other forms, filler) may hold anything
      const real = species >= 1 && species <= lastSpecies
      const entries: { o: number; move: number; level: number }[] = []
      let ended = false
      for (let o = 0; file && o + step <= file.size; o += step) {
        const v = u16(file.data, o)
        if (v === 0xffff) { ended = true; break }
        const [move, level] = wide ? [v, u16(file.data, o + 2)] : [v & 0x1ff, v >> 9]
        if (level > 100 || move > 1023) { if (real) throw new Error(ODD); return }
        entries.push({ o, move, level })
      }
      if (!file || !ended) { if (real) throw new Error(ODD); return }
      const known = new Set(entries.map((e) => e.move))
      learns[species] = known
      for (const { o, move, level } of entries) {
        if (!isBanned(move)) continue
        const to = replacementFor(move, speciesOf(species), known, wide)
        add(file.at + o, w16(wide ? to : to | (level << 9)), { where: 'level', species: speciesOf(species), level }, move, to)
      }
    })
  }
  /** Egg moves from Gen 5 on: a count, then the moves, per species */
  const eggs = (files: (Contents | null)[]) => files.forEach((file, species) => {
    if (!file || file.size < 2) return
    const count = u16(file.data, 0)
    if (2 + count * 2 > file.size) { if (species >= 1 && species <= lastSpecies) throw new Error(ODD); return }
    for (let i = 0; i < count; i++) {
      const move = u16(file.data, 2 + i * 2)
      if (!isBanned(move)) continue
      const to = replacementFor(move, speciesOf(species), knownBy(species), true)
      add(file.at + 2 + i * 2, w16(to), { where: 'egg', species: speciesOf(species) }, move, to)
    }
  })
  /** The four moves, at `o` in a file, of a trainer's Pokémon */
  const setMoves = (file: Contents, o: number, species: number) => {
    const moves = [0, 2, 4, 6].map((k) => u16(file.data, o + k))
    moves.forEach((move, k) => {
      if (!isBanned(move)) return
      const to = firstNew([replacementFor(move, species, knownBy(species), wide), ...spares(move)], moves)
      moves[k] = to
      add(file.at + o + k * 2, w16(to), { where: 'trainer', species: speciesOf(species) }, move, to)
    })
  }
  return { plan, add, part, list, levels, eggs, setMoves, knownBy }
}

// ── Looking through it ───────────────────────────────────────────────────────

/** Everything to change in an open game file */
export function planMoves(fd: number): RomPlan {
  const rom = new Rom(fd)
  const { family } = rom
  const gen5 = family === 'bw' || family === 'b2w2'
  const lastSpecies = gen5 ? 649 : 493
  const { plan, add, part, list, levels, eggs: eggFiles, setMoves, knownBy } = newPlan(lastSpecies, gen5)

  levels(rom.narc(FILES[family].learnsets))

  // Egg moves. Gen 4: one list, with 20000 + species before each one's moves
  const eggList = (b: Uint8Array, start: number, found: (o: number, species: number, move: number) => void) => {
    let species = 0
    let count = 0
    for (let o = start; ; o += 2) {
      if (o + 2 > b.length || count > 10000) throw new Error(ODD)
      const v = u16(b, o)
      if (v === 0xffff) break
      count++
      if (v > 20000) { species = v - 20000; if (species > 600) throw new Error(ODD) } else if (v > 1023) throw new Error(ODD)
      else if (isBanned(v)) found(o, species, v)
    }
    if (count < 100) throw new Error(ODD)
  }
  part('Egg moves', () => {
    const eggs = FILES[family].eggs
    if (!eggs) {
      // Diamond, Pearl and Platinum keep the list in a program overlay, after these bytes
      const overlay = readOverlay(rom, 5)
      const start = indexOf(overlay.data, [0x40, 0x01, 0x66, 0x01])
      if (start < 0) throw new Error(ODD)
      const edits: Patch[] = []
      const found: [number, number, number][] = []
      eggList(overlay.data, start + 4, (o, species, move) => {
        const to = replacementFor(move, species, knownBy(species), false)
        edits.push({ at: o, bytes: w16(to) })
        found.push([species, move, to])
      })
      const patches = edits.length ? overlay.edit(edits) : []
      if (!patches) plan.notes.push('The egg moves couldn\'t be changed: there\'s no room left for them in the file.')
      else {
        plan.patches.push(...patches)
        for (const [species, from, to] of found) plan.changes.push({ where: 'egg', species, from: MOVE_NAMES[from], to: MOVE_NAMES[to] })
      }
    } else if (gen5) eggFiles(rom.narc(eggs))
    else {
      const file = rom.narc(eggs)[0]
      if (!file) throw new Error(ODD)
      eggList(file.data, 0, (o, species, move) => {
        const to = replacementFor(move, species, knownBy(species), false)
        add(file.at + o, w16(to), { where: 'egg', species }, move, to)
      })
    }
  })

  // Trainers' Pokémon with set moves
  part('Trainers\' set moves', () => {
    const trainers = rom.narc(FILES[family].trainers)
    const teams = rom.narc(FILES[family].trainerMons)
    trainers.forEach((trainer, i) => {
      const team = teams[i]
      if (!i || !team || trainer.size < 4 || !(trainer.data[0] & 1)) return
      const base = gen5 ? 8 : 6
      const item = trainer.data[0] & 2
      const size = base + item + 8 + (family === 'pt' || family === 'hgss' ? 2 : 0)
      const count = trainer.data[3]
      if (count * size > team.size) throw new Error(ODD)
      for (let n = 0; n < count; n++) {
        const o = n * size
        setMoves(team, o + base + item, gen5 ? u16(team.data, o + 4) : u16(team.data, o + 4) & 0x3ff)
      }
    })
    const driftveil = FILES[family].driftveil
    // The Driftveil Tournament's 17 teams (Black 2 / White 2): one Pokémon a file, from the second
    if (driftveil) for (const file of rom.narc(driftveil).slice(1, 97)) if (file.size >= 14 && u16(file.data, 0) <= lastSpecies) setMoves(file, 2, u16(file.data, 0))
  })

  // TMs and tutors: neither has these moves in the original games, but a randomized one can.
  // TMs first: changing them can move the list of overlays, which the tutors' change is noted in
  list('TMs', 'tm', () => {
    const code = readArm9(rom)
    const before = gen5 ? [0x87, 0x03, 0x88, 0x03] : family === 'hgss' ? [0x1e, 0x00, 0x32, 0x00] : [0xd1, 0x00, 0xd2, 0x00, 0xd3, 0x00, 0xd4, 0x00]
    const start = indexOf(code.data, before)
    if (start < 0) return null
    // Gen 5: TM93 to 95 come after the six HMs
    const slots = Array.from({ length: gen5 ? 95 : 92 }, (_, i) => (i < 92 ? i : i + 6))
    return { code, places: slots.map((i) => start + before.length + i * 2) }
  })
  const tutors = TUTORS[family]
  if (tutors) {
    list('Move tutors', 'tutor', () => {
      const start = tutors.at(rom.code)
      if (start === undefined) return null
      const code = readOverlay(rom, tutors.overlay)
      if (start + tutors.count * tutors.stride > code.data.length) return null
      return { code, places: Array.from({ length: tutors.count }, (_, i) => start + i * tutors.stride) }
    })
  }
  return plan
}
