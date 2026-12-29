import { GEN4, GEN5, type PkmFormat } from './pk4'

/**
 * Which game is running, from the cartridge header the DS copies into main
 * RAM at boot (0x027FFE00, which with 4 MB of RAM is the same as 0x023FFE00).
 * The game code is at +0x0C: three letters for the game, then the region.
 */
export const HEADER_GAME_CODE = 0x023ffe0c

export interface GameInfo {
  /** The 4-letter game code, e.g. IREO (3DS: the title ID in hex) */
  code: string
  /** The tracker's id for the game (games.ts), e.g. black2 */
  id: string
  name: string
  generation: 4 | 5 | 6
}

const GAMES: Record<string, { id: string; name: string; generation: 4 | 5 }> = {
  ADA: { id: 'diamond', name: 'Pokémon Diamond', generation: 4 },
  APA: { id: 'pearl', name: 'Pokémon Pearl', generation: 4 },
  CPU: { id: 'platinum', name: 'Pokémon Platinum', generation: 4 },
  IPK: { id: 'heartgold', name: 'Pokémon HeartGold', generation: 4 },
  IPG: { id: 'soulsilver', name: 'Pokémon SoulSilver', generation: 4 },
  IRB: { id: 'black', name: 'Pokémon Black', generation: 5 },
  IRA: { id: 'white', name: 'Pokémon White', generation: 5 },
  IRE: { id: 'black2', name: 'Pokémon Black 2', generation: 5 },
  IRD: { id: 'white2', name: 'Pokémon White 2', generation: 5 },
}

/** The game whose code is in `ram` (main RAM from 0x02000000), or null if it isn't one we know */
export function detectGame(ram: Uint8Array, base: number): GameInfo | null {
  const o = HEADER_GAME_CODE - base
  if (o < 0 || o + 4 > ram.length) return null
  const code = String.fromCharCode(...ram.subarray(o, o + 4))
  const game = GAMES[code.slice(0, 3)]
  return game ? { code, ...game } : null
}

/** The 3DS games, by the low part of their title ID (0004000000xxxxxx) */
export const GEN6_GAMES: Record<number, { id: string; name: string; series: 'xy' | 'oras' }> = {
  0x055d00: { id: 'x', name: 'Pokémon X', series: 'xy' },
  0x055e00: { id: 'y', name: 'Pokémon Y', series: 'xy' },
  0x11c400: { id: 'omega-ruby', name: 'Pokémon Omega Ruby', series: 'oras' },
  0x11c500: { id: 'alpha-sapphire', name: 'Pokémon Alpha Sapphire', series: 'oras' },
}

/** The game a Gen 6 title ID belongs to, or null */
export function gen6Game(titleId: bigint): GameInfo | null {
  if (titleId >> 32n !== 0x00040000n) return null
  const game = GEN6_GAMES[Number(titleId & 0xffffffffn)]
  return game ? { code: titleId.toString(16).toUpperCase().padStart(16, '0'), id: game.id, name: game.name, generation: 6 } : null
}

export function formatFor(game: GameInfo | null): PkmFormat {
  return game?.generation === 5 ? GEN5 : GEN4
}

/** HeartGold / SoulSilver, which have more places than the other Gen 4 games */
export function isJohto(game: GameInfo | null): boolean {
  return game?.id === 'heartgold' || game?.id === 'soulsilver'
}

/** Black / White */
export function isBW(game: GameInfo | null): boolean {
  return game?.id === 'black' || game?.id === 'white'
}

/** Black 2 / White 2, whose battle and zone layouts the Gen 5 reader knows */
export function isB2W2(game: GameInfo | null): boolean {
  return game?.id === 'black2' || game?.id === 'white2'
}
