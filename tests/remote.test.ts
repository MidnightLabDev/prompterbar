import { suite } from './check'
import { createServer } from 'http'
import { handle, setKey, lanAddress } from '../src/main/remoteCore'

export default async function (): Promise<number> {
  const { check, failed } = suite()
  const sent: string[] = []
  setKey('secret')
  const srv = createServer(handle((ch, a) => sent.push(`${ch}:${a}`)))
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()))
  const base = `http://127.0.0.1:${(srv.address() as any).port}`

  check('no key is refused', (await fetch(base + '/')).status === 403)
  check('wrong key is refused', (await fetch(base + '/?k=nope')).status === 403)
  const page = await fetch(base + '/?k=secret')
  check('page loads with the key', page.status === 200 && (await page.text()).includes('PrompterBar remote'))
  check('play command reaches the app', (await fetch(base + '/cmd?a=toggle-play&k=secret', { method: 'POST' })).ok && sent.includes('shortcut:toggle-play'))
  check('unknown command is refused', (await fetch(base + '/cmd?a=quit&k=secret', { method: 'POST' })).status === 400 && !sent.some((x) => x.endsWith(':quit')))
  check('GET cannot send commands', (await fetch(base + '/cmd?a=restart&k=secret')).status === 404)
  await fetch(base + '/message?k=secret', { method: 'POST', body: '  وقت السؤال  ' })
  check('notes reach the screen, trimmed', sent.includes('remote-message:وقت السؤال'))
  check('LAN address looks like IPv4', /^\d+\.\d+\.\d+\.\d+$/.test(lanAddress()))
  srv.close()
  return failed()
}
