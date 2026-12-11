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

// Adapters that are not your Wi-Fi or cable: WSL, Docker, Hyper-V, VirtualBox, VMware, VPNs and the like.
// A phone on your Wi-Fi can't reach them, so they are only used when nothing else is there.
const VIRTUAL = /vEthernet|WSL|Hyper-V|Default Switch|docker|^br-|veth|virbr|vmnet|VMware|VirtualBox|vboxnet|Npcap|Loopback|^tun|^tap|^utun|^wg|WireGuard|tailscale|ZeroTier|^zt|Hamachi|OpenVPN|Bluetooth|^awdl|^llw|^anpi|^bridge/i

type Ifaces = Record<string, { family: string | number; internal: boolean; address: string }[] | undefined>

/** The computer's address on the local network (Wi-Fi or cable), preferring home-network ranges and skipping virtual adapters. */
export function lanAddress(ifaces: Ifaces = networkInterfaces() as Ifaces): string {
  const all: { name: string; address: string }[] = []
  for (const [name, list] of Object.entries(ifaces))
    for (const n of list ?? []) if ((n.family === 'IPv4' || n.family === 4) && !n.internal && !/^169\.254\./.test(n.address)) all.push({ name, address: n.address })
  const rank = (a: string) => (/^192\.168\./.test(a) ? 0 : /^10\./.test(a) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3)
  const score = (x: { name: string; address: string }) => (VIRTUAL.test(x.name) ? 10 : 0) + rank(x.address)
  return all.sort((a, b) => score(a) - score(b))[0]?.address ?? '127.0.0.1'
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

