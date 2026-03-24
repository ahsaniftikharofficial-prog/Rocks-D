import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron'
import { join } from 'path'
import * as fs from 'fs'
import * as path from 'path'

// ── Debug logger ───────────────────────────────────────────────────────────────
const LOG_FILE = path.join(app.getPath('userData'), 'debug.log')

function log(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}\n`
  process.stdout.write(line)
  try { fs.appendFileSync(LOG_FILE, line) } catch {}
}

// Clear log on each launch (keep last 500 lines max)
try {
  if (fs.existsSync(LOG_FILE)) {
    const lines = fs.readFileSync(LOG_FILE, 'utf8').split('\n')
    if (lines.length > 500) fs.writeFileSync(LOG_FILE, lines.slice(-500).join('\n'))
  }
} catch {}

log('=== App starting ===')
log(`Electron: ${process.versions.electron}`)
log(`Node: ${process.versions.node}`)
log(`Platform: ${process.platform}`)
log(`Log file: ${LOG_FILE}`)

// ── Window ─────────────────────────────────────────────────────────────────────
let win: BrowserWindow | null = null

function createWindow() {
  log('Creating window...')

  win = new BrowserWindow({
    width: 1280, height: 820,
    minWidth: 960, minHeight: 680,
    frame: false,
    backgroundColor: '#0C0C0F',  // matches --c-base, prevents white flash
    show: true,                   // show immediately — no black screen
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,         // allow localhost:7433 API calls
    },
  })

  // Log all renderer errors
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`ERROR: Page failed to load — code=${code} desc=${desc} url=${url}`)
    // Retry once
    setTimeout(() => {
      log('Retrying load...')
      loadRenderer()
    }, 1000)
  })

  win.webContents.on('console-message', (_e, level, msg, line, src) => {
    if (level >= 2) log(`RENDERER [L${level}] ${msg} (${src}:${line})`)
  })

  win.webContents.on('crashed' as any, () => log('ERROR: Renderer crashed'))
  win.webContents.on('unresponsive', () => log('WARN: Renderer unresponsive'))
  win.webContents.on('responsive', () => log('INFO: Renderer responsive again'))

  win.on('maximize',   () => win?.webContents.send('window-maximized', true))
  win.on('unmaximize', () => win?.webContents.send('window-maximized', false))

  loadRenderer()
  log('Window created')
}

function loadRenderer() {
  if (!win) return
  const url = process.env['ELECTRON_RENDERER_URL']
  if (url) {
    log(`Loading dev URL: ${url}`)
    win.loadURL(url)
  } else {
    const file = join(__dirname, '../renderer/index.html')
    log(`Loading file: ${file}`)
    win.loadFile(file)
  }
}

// ── IPC handlers ───────────────────────────────────────────────────────────────
ipcMain.on('window-minimize',  () => { log('IPC: minimize'); win?.minimize() })
ipcMain.on('window-maximize',  () => {
  log('IPC: maximize')
  win?.isMaximized() ? win.restore() : win?.maximize()
})
ipcMain.on('window-close',     () => { log('IPC: close'); win?.close() })
ipcMain.handle('window-is-maximized', () => win?.isMaximized() ?? false)
ipcMain.handle('pick-folder', async () => {
  if (!win) return null
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Choose Save Folder',
  })
  return result.canceled ? null : result.filePaths[0] ?? null
})
ipcMain.on('shell-open-external', (_e, url: string)  => { log(`IPC: open-external ${url}`); shell.openExternal(url) })
ipcMain.on('shell-show-item',     (_e, p: string) => shell.showItemInFolder(p))

// ── Expose log path to renderer ───────────────────────────────────────────────
ipcMain.handle('get-log-path', () => LOG_FILE)

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  log('App ready')
  createWindow()
})

app.on('window-all-closed', () => {
  log('All windows closed')
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => log('=== App quitting ==='))

process.on('uncaughtException', (e) => log(`UNCAUGHT: ${e.stack || e.message}`))
