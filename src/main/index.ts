import { app, BrowserWindow, globalShortcut, ipcMain, screen, session } from 'electron'
import { join } from 'path'
import { registerModelIpc, registerModelScheme, serveModels } from './models'

registerModelScheme()

// Sizes of the bar in its two modes.
const PROMPT_SIZE = { width: 640, height: 150 }
const EDIT_SIZE = { width: 640, height: 480 }

let win: BrowserWindow | null = null

function topCenter(width: number): { x: number; y: number } {
  // Sit right under the webcam: top-centre of the main screen.
  const area = screen.getPrimaryDisplay().workArea
  return { x: Math.round(area.x + (area.width - width) / 2), y: area.y }
}

function createWindow(): void {
  const pos = topCenter(EDIT_SIZE.width)
  win = new BrowserWindow({
    ...EDIT_SIZE,
    ...pos,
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
      sandbox: false
    }
  })

  // Float above full-screen apps such as Zoom and Teams.
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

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

function registerShortcuts(): void {
  const keys: Record<string, string> = {
    'CommandOrControl+Alt+Space': 'toggle-play',
    'CommandOrControl+Alt+Up': 'faster',
    'CommandOrControl+Alt+Down': 'slower',
    'CommandOrControl+Alt+R': 'restart',
    'CommandOrControl+Alt+E': 'toggle-edit',
    'CommandOrControl+Alt+V': 'toggle-voice'
  }
  for (const [key, action] of Object.entries(keys)) globalShortcut.register(key, () => send(action))
  globalShortcut.register('CommandOrControl+Alt+H', () => {
    if (!win) return
    win.isVisible() ? win.hide() : win.show()
  })
}

ipcMain.on('set-mode', (_e, mode: 'edit' | 'prompt') => {
  if (!win) return
  const size = mode === 'edit' ? EDIT_SIZE : PROMPT_SIZE
  const [, currentY] = win.getPosition()
  const [currentW] = win.getSize()
  const width = Math.max(currentW, 360)
  const { x } = topCenter(width)
  win.setBounds({ x, y: currentY, width, height: size.height })
})

ipcMain.on('set-protection', (_e, on: boolean) => win?.setContentProtection(on))
ipcMain.on('set-click-through', (_e, on: boolean) => win?.setIgnoreMouseEvents(on, { forward: true }))
ipcMain.on('recenter', () => {
  if (!win) return
  const [w] = win.getSize()
  const { x, y } = topCenter(w)
  win.setPosition(x, y)
})
ipcMain.on('quit', () => app.quit())

app.whenReady().then(() => {
  // Allow the microphone (used only for voice-follow, processed on this computer).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'))
  serveModels()
  registerModelIpc(() => win)
  createWindow()
  registerShortcuts()
})

app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => app.quit())
