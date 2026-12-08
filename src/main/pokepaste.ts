import { net } from 'electron'

export interface PokePaste {
  title: string
  paste: string
  notes: string
}

/**
 * Uploads a team to PokéPaste and returns its link (https://pokepast.es/<id>),
 * which Showdown's teambuilder imports.
 *
 * PokéPaste answers a new paste with a redirect to its page, and that redirect
 * is the only place its ID is given: its page doesn't show it, and Electron's
 * net.fetch leaves a followed response's URL empty. So the request stops at the
 * redirect and takes the link from it.
 */
export function createPokePaste({ title, paste, notes }: PokePaste, origin = 'https://pokepast.es'): Promise<string> {
  const body = new URLSearchParams({ title, paste, author: '', notes }).toString()
  return new Promise((resolve, reject) => {
    const req = net.request({ method: 'POST', url: `${origin}/create`, redirect: 'manual' })
    req.setHeader('Content-Type', 'application/x-www-form-urlencoded')
    let done = false
    const finish = (fn: () => void) => { if (!done) { done = true; fn() } }
    req.on('redirect', (_status, _method, redirectUrl) => {
      req.abort()
      const url = new URL(redirectUrl, origin)
      const id = /^\/([0-9a-f]{16})\/?$/.exec(url.pathname)?.[1]
      finish(() => (id
        ? resolve(`${url.origin}/${id}`)
        : reject(new Error(`PokéPaste sent the team to ${url.href} instead of its page`))))
    })
    req.on('response', (res) => {
      let text = ''
      res.on('data', (chunk) => { text += chunk.toString() })
      res.on('end', () => finish(() => reject(new Error(`PokéPaste answered ${res.statusCode}${text.trim() ? `: ${text.trim().slice(0, 200)}` : ''}`))))
      res.on('error', (e: Error) => finish(() => reject(e)))
    })
    req.on('error', (e) => finish(() => reject(e)))
    req.write(body)
    req.end()
  })
}
