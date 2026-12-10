// "Call started in Zoom — Record?": a gentle nudge when a call app starts using the microphone.
// Windows only for now: every few seconds PrompterBar reads which apps have the microphone open
// (the same list Windows uses for its microphone privacy icon). Nothing is recorded unless you press Record.
import { BrowserWindow, ipcMain, Notification } from 'electron'
import { execFile } from 'child_process'
import { activeCallApps, CallApp, changes, MIC_KEY, parseRegQuery } from './callDetectCore'

type Reader = () => Promise<string>

let reader: Reader = () =>
  new Promise((resolve, reject) =>
    execFile('reg', ['query', MIC_KEY, '/s'], { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)))
  )

/** For tests: read from somewhere other than the Windows registry. */
let forced = false
export function setMicReader(r: Reader): void {
  reader = r
  forced = true
}

let enabled = false
let muted = new Set<string>()
let active: CallApp[] = []
let timer: NodeJS.Timeout | null = null
let busy = false

export function callDetectSupported(): boolean {
  return process.platform === 'win32' || forced
}

async function poll(getWin: () => BrowserWindow | null): Promise<void> {
  if (busy) return
  busy = true
  try {
    const now = activeCallApps(parseRegQuery(await reader()), process.execPath)
    const { started, ended } = changes(active, now)
    active = now
    const win = getWin()
    for (const a of started) {
      if (muted.has(a.id)) continue
      win?.webContents.send('call-detected', a)
      // When the bar is hidden or minimised, also show a system notification.
      if (win && (!win.isVisible() || win.isMinimized()) && Notification.isSupported()) {
        const n = new Notification({ title: `Call started in ${a.label.replace(/ \(.*\)$/, '')}`, body: 'Record it with PrompterBar? Click to open the bar.', silent: true })
        n.on('click', () => {
          win.show()
          win.focus()
        })
        n.show()
      }
    }
    for (const a of ended) win?.webContents.send('call-ended', a)
  } catch {
    /* the list can't be read right now; try again next time */
  } finally {
    busy = false
  }
}

function restart(getWin: () => BrowserWindow | null): void {
  if (timer) clearInterval(timer)
  timer = null
  active = []
  if (!enabled || !callDetectSupported()) return
  // Learn what is already using the microphone without nudging, so an app open before PrompterBar doesn't pop up.
  reader()
    .then((out) => (active = activeCallApps(parseRegQuery(out), process.execPath)))
    .catch(() => {})
    .finally(() => {
      if (enabled && !timer) timer = setInterval(() => poll(getWin), 4000)
    })
}

export function registerCallDetectIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('calldetect-config', (_e, on: boolean, mutedApps: string[]) => {
    const was = enabled
    enabled = !!on
    muted = new Set(Array.isArray(mutedApps) ? mutedApps : [])
    if (was !== enabled || (enabled && !timer)) restart(getWin)
    return { supported: callDetectSupported(), active: active.map((a) => a.id) }
  })
}
