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
  const v4 = (address: string) => [{ family: 'IPv4', internal: false, address }]
  // A Windows PC with WSL, Docker and a VPN next to its Wi-Fi.
  check(
    'Wi-Fi wins over WSL, Docker and Hyper-V adapters',
    lanAddress({ 'vEthernet (WSL)': v4('172.28.48.1'), 'vEthernet (Default Switch)': v4('192.168.208.1'), 'Wi-Fi': v4('10.0.0.23'), Loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }] }) === '10.0.0.23'
  )
  check('VirtualBox host-only does not beat the real network', lanAddress({ 'VirtualBox Host-Only Network': v4('192.168.56.1'), Ethernet: v4('192.168.1.40') }) === '192.168.1.40')
  check('Linux docker0 and a self-assigned address are skipped', lanAddress({ docker0: v4('172.17.0.1'), eth0: v4('169.254.10.2'), wlan0: v4('192.168.0.12') }) === '192.168.0.12')
  check('Mac utun VPN is skipped', lanAddress({ utun3: v4('10.8.0.2'), en0: v4('172.20.10.3') }) === '172.20.10.3')
  check('only a virtual adapter: still gives an address', lanAddress({ 'vEthernet (WSL)': v4('172.28.48.1') }) === '172.28.48.1')
  check('nothing at all: falls back to this computer', lanAddress({}) === '127.0.0.1')
  srv.close()
  return failed()
}
