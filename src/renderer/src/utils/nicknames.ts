const plain = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase()

/** Whether two nicknames are the same to a player: capitals, spacing and curly quotes aside */
export function sameNickname(a: string | null | undefined, b: string | null | undefined): boolean {
  return plain(a ?? '') === plain(b ?? '')
}
