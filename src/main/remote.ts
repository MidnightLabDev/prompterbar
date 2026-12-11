import { BrowserWindow, ipcMain } from 'electron'
import { createServer, Server } from 'http'
import { randomBytes } from 'crypto'
import QRCode from 'qrcode'
import { handle, lanAddress, setKey, setState } from './remoteCore'

// Phone remote: a small web page on your own Wi-Fi. Off until you turn it on.
// Anyone who opens it needs the secret key in the link (the QR code carries it).

const PORT = 47820
let server: Server | null = null
let url = ''

async function start(getWin: () => BrowserWindow | null): Promise<{ url: string; qr: string }> {
  if (!server) {
    const key = randomBytes(12).toString('hex')
    setKey(key)
    server = createServer(handle((ch, arg) => getWin()?.webContents.send(ch, arg)))
    const port = await new Promise<number>((resolve, reject) => {
      server!.once('error', (e: any) => {
        // The usual port is busy: take any free one.
        if (e.code === 'EADDRINUSE') server!.listen(0, '0.0.0.0', () => resolve((server!.address() as any).port))
        else reject(e)
      })
      server!.listen(PORT, '0.0.0.0', () => resolve(PORT))
    })
    url = `http://${lanAddress()}:${port}/?k=${key}`
  }
  return { url, qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }) }
}

function stop(): void {
  server?.close()
  server = null
  setKey('')
  url = ''
}

export function registerRemoteIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('remote-start', async () => {
    try {
      return await start(getWin)
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  })
  ipcMain.handle('remote-stop', () => stop())
  ipcMain.on('remote-state', (_e, s: Record<string, unknown>) => {
    setState(s)
  })
}

