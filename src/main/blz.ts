/**
 * blz.ts — the "backward LZ" compression of DS program code (the ARM9
 * program and overlays): unpacking, and changing a few bytes of the unpacked
 * data while keeping the rest of the compressed stream as it is.
 *
 * The stream is read from its end to its start, and unpacks over itself from
 * the end of memory down, with a header at the very end:
 *   u24 compressed length (header included), u8 header length, u32 how much longer it is unpacked
 * What comes before the compressed part is stored as is.
 */

/** One step of unpacking, in the order it happens: a byte, or a copy of what was just unpacked */
type Token = { byte: number } | { length: number; back: number }

const u24 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
const u32 = (b: Uint8Array, o: number) => (u24(b, o) | (b[o + 3] << 24)) >>> 0

interface Unpacked { data: Uint8Array; /** How much at the start is stored as is */ plain: number }

/** `each` is called with every step, for packing it again */
function unpack(b: Uint8Array, each?: (t: Token) => void): Unpacked {
  const bad = () => new Error('Part of the game file couldn\'t be unpacked.')
  const n = b.length
  if (n < 8) throw bad()
  const packed = u24(b, n - 8)
  const header = b[n - 5]
  const longer = u32(b, n - 4)
  if (header < 8 || header > 0xb || packed < header || packed > n || longer > 0x1000000) throw bad()
  const plain = n - packed
  const data = new Uint8Array(n + longer)
  data.set(b.subarray(0, plain))
  let from = n - header
  let to = data.length
  while (to > plain) {
    if (from <= plain) throw bad()
    const flags = b[--from]
    for (let bit = 0x80; bit && to > plain; bit >>= 1) {
      if (!(flags & bit)) {
        if (from <= plain) throw bad()
        const byte = b[--from]
        data[--to] = byte
        each?.({ byte })
      } else {
        if (from - 2 < plain) throw bad()
        const v = (b[from - 1] << 8) | b[from - 2]
        from -= 2
        const length = (v >> 12) + 3
        const back = (v & 0xfff) + 3
        if (to + back > data.length || to - length < plain) throw bad()
        for (let i = 0; i < length; i++) { to--; data[to] = data[to + back] }
        each?.({ length, back })
      }
    }
  }
  return { data, plain }
}

export const blzUnpack = (b: Uint8Array): Uint8Array => unpack(b).data

/** The compressed form of `b` with changes made to its unpacked data (which stays the same length) */
export function blzEdit(b: Uint8Array, change: (data: Uint8Array) => void, minPlain = 0): Uint8Array {
  const tokens: Token[] = []
  const { data: was, plain } = unpack(b, (t) => tokens.push(t))
  const data = Uint8Array.from(was)
  change(data)

  // The same steps, except where a copy would no longer give the right bytes: those are written out
  const steps: Token[] = []
  let to = data.length
  for (const t of tokens) {
    if ('byte' in t) { steps.push({ byte: data[--to] }); continue }
    let left = t.length
    while (left) {
      let run = 0
      while (run < left && data[to - 1 - run] === data[to - 1 - run + t.back]) run++
      if (run >= 3) { steps.push({ length: run, back: t.back }); to -= run; left -= run } else {
        for (let i = 0; i < Math.max(1, run); i++) { steps.push({ byte: data[--to] }); left-- }
      }
    }
  }

  // Written in order (it's turned around at the end). Where it's shortest to stop and store the
  // rest as is, it also can't overtake itself while it unpacks in place.
  const out: number[] = []
  let flagsAt = 0
  let best = { total: Infinity, length: 0, to: data.length }
  to = data.length
  steps.forEach((t, i) => {
    if (i % 8 === 0) { flagsAt = out.length; out.push(0) }
    if ('byte' in t) { out.push(t.byte); to-- } else {
      out[flagsAt] |= 0x80 >> (i % 8)
      const v = ((t.length - 3) << 12) | (t.back - 3)
      out.push(v >> 8, v & 0xff)
      to -= t.length
    }
    if (to >= Math.max(plain, minPlain) && out.length + to < best.total) best = { total: out.length + to, length: out.length, to }
  })
  const body = out.slice(0, best.length).reverse()
  const pad = (4 - ((best.to + body.length) % 4)) % 4
  const result = new Uint8Array(best.to + body.length + pad + 8)
  result.set(data.subarray(0, best.to))
  result.set(body, best.to)
  result.fill(0xff, best.to + body.length, best.to + body.length + pad)
  const view = new DataView(result.buffer)
  view.setUint32(result.length - 8, (body.length + pad + 8) | ((pad + 8) << 24), true)
  view.setUint32(result.length - 4, data.length - result.length, true)
  // Better to stop here than to write a game that won't start
  const check = blzUnpack(result)
  if (check.length !== data.length || check.some((v, i) => v !== data[i])) throw new Error('Part of the game file couldn\'t be packed again.')
  return result
}
