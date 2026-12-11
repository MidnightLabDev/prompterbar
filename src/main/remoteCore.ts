import { IncomingMessage, ServerResponse } from 'http'
import { networkInterfaces } from 'os'
import { remotePage } from './remotePage'

// Phone remote: the part that answers the phone. No Electron here, so it can be tested.
// What a phone may ask for. Everything else is refused.
export const REMOTE_ACTIONS = ['toggle-play', 'faster', 'slower', 'restart', 'next-mark', 'prev-mark', 'font-up', 'font-down', 'nudge-up', 'nudge-down', 'start'] as const

let key = ''
let state: Record<string, unknown> = {}
export const setKey = (k: string): void => {
  key = k
}
export const setState = (s: Record<string, unknown>): void => {
  state = s
}

/** The computer's address on the local network (Wi-Fi or cable), preferring home-network ranges. */
export function lanAddress(): string {
  const all: string[] = []
  for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) all.push(n.address)
  return all.find((a) => /^192\.168\./.test(a)) ?? all.find((a) => /^10\./.test(a)) ?? all.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a)) ?? all[0] ?? '127.0.0.1'
}

function json(res: ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 4000) req.destroy()
    })
    req.on('end', () => resolve(data))
  })
}

export function handle(send: (channel: string, arg: string) => void) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (!key || u.searchParams.get('k') !== key) return json(res, 403, { error: 'Scan the QR code in PrompterBar again.' })
    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      return void res.end(remotePage)
    }
    if (req.method === 'GET' && u.pathname === '/state') return json(res, 200, state)
    if (req.method === 'POST' && u.pathname === '/cmd') {
      const a = u.searchParams.get('a') ?? ''
      if (!(REMOTE_ACTIONS as readonly string[]).includes(a)) return json(res, 400, { error: 'Unknown action' })
      send('shortcut', a)
      return json(res, 200, { ok: true })
    }
    if (req.method === 'POST' && u.pathname === '/message') {
      const text = (await readBody(req)).trim().slice(0, 280)
      if (text) send('remote-message', text)
      return json(res, 200, { ok: true })
    }
    json(res, 404, { error: 'Not found' })
  }
}

