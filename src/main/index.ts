import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, Rectangle, screen, session, shell, systemPreferences } from 'electron'
import { autoUpdater } from 'electron-updater'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { registerSpeechIpc } from './models'
import { registerAiIpc } from './ai'
import { registerRecapIpc } from './recaps'
import { registerPeopleIpc } from './people'
import { registerCalendarIpc } from './calendar'
import { registerCallDetectIpc } from './callDetect'
import { registerSpeakerIpc } from './speakers'
import { registerIntegrationIpc } from './integrations'
import { registerRemoteIpc } from './remote'

// Sizes of the bar in its two modes.
const PROMPT_SIZE = { width: 640, height: 150 }
const EDIT_SIZE = { width: 700, height: 600 }

// Linux: see-through windows need this switch, or the bar shows a black box around it.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-transparent-visuals')

let win: BrowserWindow | null = null
let currentMode: 'edit' | 'prompt' = 'edit'

// Remember where the bar was placed and how big it was, separately for each mode.
type Saved = Partial<Record<'edit' | 'prompt', Rectangle>>
const boundsFile = (): string => join(app.getPath('userData'), 'window.json')
function readBounds(): Saved {
  try {
    return existsSync(boundsFile()) ? JSON.parse(readFileSync(boundsFile(), 'utf8')) : {}
  } catch {
    return {}
  }
}
function writeBounds(b: Saved): void {
  try {
    writeFileSync(boundsFile(), JSON.stringify(b))
  } catch {
    /* not critical */
  }
}
function onScreen(r: Rectangle): boolean {
  const area = screen.getDisplayMatching(r).workArea
  return r.x + 40 < area.x + area.width && r.x + r.width - 40 > area.x && r.y >= area.y - 10 && r.y + 20 < area.y + area.height
}
function boundsFor(mode: 'edit' | 'prompt'): Rectangle {
  const saved = readBounds()[mode]
  if (saved && onScreen(saved)) return saved
  const size = mode === 'edit' ? EDIT_SIZE : PROMPT_SIZE
  return { ...size, ...topCenter(size.width) }
}
let saveTimer: NodeJS.Timeout | null = null
function rememberBounds(): void {
  if (!win) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (!win) return
    writeBounds({ ...readBounds(), [currentMode]: win.getBounds() })
  }, 400)
}

function topCenter(width: number): { x: number; y: number } {
  // Sit right under the webcam: top-centre of the main screen.
  const area = screen.getPrimaryDisplay().workArea
  return { x: Math.round(area.x + (area.width - width) / 2), y: area.y }
}

function createWindow(): void {
  win = new BrowserWindow({
    ...boundsFor('edit'),
    minWidth: 320,
    minHeight: 90,
    frame: false,
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    title: 'PrompterBar',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      // Keep recording a call even while the bar is hidden.
      backgroundThrottling: false
    }
  })

  // Float above full-screen apps such as Zoom and Teams.
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  win.on('moved', () => !studio && rememberBounds())
  win.on('resized', () => !studio && rememberBounds())

  // Hide this window from screen share and recordings (Windows 10 2004+ / macOS).
  win.setContentProtection(true)

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function send(action: string): void {
  win?.webContents.send('shortcut', action)
}

// Shortcuts another app already holds (for example Cmd+Option+Space opens Finder search on a Mac).
// Shown in ⚙ so a key that does nothing is never a mystery.
const busyShortcuts: string[] = []
function claim(key: string, fn: () => void): void {
  let ok = false
  try {
    ok = globalShortcut.register(key, fn)
  } catch {
    ok = false
  }
  if (!ok && !busyShortcuts.includes(key)) busyShortcuts.push(key)
}
ipcMain.handle('shortcuts-busy', () => busyShortcuts.map((k) => k.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl').replace('Alt', process.platform === 'darwin' ? 'Option' : 'Alt')))

function registerShortcuts(): void {
  const keys: Record<string, string> = {
    'CommandOrControl+Alt+Space': 'toggle-play',
    'CommandOrControl+Alt+Up': 'faster',
    'CommandOrControl+Alt+Down': 'slower',
    'CommandOrControl+Alt+R': 'restart',
    'CommandOrControl+Alt+E': 'toggle-edit',
    'CommandOrControl+Alt+V': 'toggle-voice',
    'CommandOrControl+Alt+Right': 'next-mark',
    'CommandOrControl+Alt+Left': 'prev-mark',
    'CommandOrControl+Alt+L': 'toggle-line'
  }
  for (const [key, action] of Object.entries(keys)) claim(key, () => send(action))
  // Starting a recording asks for the call audio, which needs a "user gesture", so run it as one.
  claim('CommandOrControl+Alt+C', () => {
    win?.webContents.executeJavaScript("window.__barShortcut && window.__barShortcut('toggle-record')", true).catch(() => {})
  })
  claim('CommandOrControl+Alt+H', () => {
    if (!win) return
    win.isVisible() ? win.hide() : win.show()
  })
}

// Studio mode: the prompter fills a whole screen (for teleprompter glass or a second monitor).
let studio = false
ipcMain.on('set-mode', (_e, mode: 'edit' | 'prompt', displayId?: number) => {
  if (!win) return
  currentMode = mode
  const display = mode === 'prompt' && displayId ? screen.getAllDisplays().find((d) => d.id === displayId) : undefined
  if (display) {
    studio = true
    win.setResizable(false)
    win.setBounds(display.bounds)
    return
  }
  if (studio) {
    studio = false
    win.setResizable(true)
  }
  win.setBounds(boundsFor(mode))
})
ipcMain.handle('displays', () => {
  const primary = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Screen ${i + 1}${d.id === primary ? ' (main)' : ''} · ${d.size.width}×${d.size.height}`, primary: d.id === primary }))
})
// Presentation clickers and foot pedals send Page Up / Page Down. Only listened for while prompting.
ipcMain.on('clicker-keys', (_e, on: boolean) => {
  for (const k of ['PageDown', 'PageUp']) if (globalShortcut.isRegistered(k)) globalShortcut.unregister(k)
  if (!on) return
  globalShortcut.register('PageDown', () => send('clicker-next'))
  globalShortcut.register('PageUp', () => send('clicker-prev'))
})

ipcMain.on('set-protection', (_e, on: boolean) => win?.setContentProtection(on))
ipcMain.on('set-click-through', (_e, on: boolean) => win?.setIgnoreMouseEvents(on, { forward: true }))
ipcMain.on('recenter', () => {
  if (!win) return
  const saved = readBounds()
  delete saved[currentMode]
  writeBounds(saved)
  win.setBounds(boundsFor(currentMode))
})
ipcMain.on('quit', () => app.quit())
// Open a meeting's join link (or a page you sent a recap to) in your browser. Web links only.
ipcMain.on('open-external', (_e, url: string) => {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url).catch(() => {})
})

app.whenReady().then(() => {
  // Allow the microphone (voice-follow and call recaps, processed on this computer).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'display-capture'))
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media')
  registerSpeechIpc(() => win)
  registerAiIpc(() => win)
  registerRecapIpc(() => win)
  registerPeopleIpc(() => win)
  registerCalendarIpc(() => win)
  registerCallDetectIpc(() => win)
  registerSpeakerIpc(() => win)
  registerIntegrationIpc()
  registerRemoteIpc(() => win)
  // Call recaps on Windows: capture the sound of the call (system audio) without showing a picker.
  // The screen picture is dropped straight away; only the audio is kept.
  if (process.platform === 'win32') {
    session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => cb(sources[0] ? { video: sources[0], audio: 'loopback' } : {}))
        .catch(() => cb({}))
    })
  }
  // macOS asks the user once before any app may use the microphone.
  if (process.platform === 'darwin') systemPreferences.askForMediaAccess('microphone').catch(() => {})
  createWindow()
  checkForUpdates()
  registerShortcuts()
})

// Updates come from GitHub Releases. New versions download quietly and install when you quit.
// Windows installer and Linux AppImage only. Mac updates need a signed app, the portable .exe can't
// replace itself, and the .deb is updated by downloading the new one, so those get new versions from the website.
function canAutoUpdate(): boolean {
  if (!app.isPackaged) return false
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR
  if (process.platform === 'linux') return !!process.env.APPIMAGE
  return false
}
function checkForUpdates(): void {
  if (!canAutoUpdate()) return
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-downloaded', (info) => win?.webContents.send('update-ready', info.version))
  autoUpdater.on('error', () => {
    /* offline or GitHub unreachable: try again next launch */
  })
  autoUpdater.checkForUpdates().catch(() => {})
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000)
}
ipcMain.handle('app-version', () => app.getVersion())
ipcMain.on('install-update', () => autoUpdater.quitAndInstall())

app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => app.quit())
