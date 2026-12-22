import { app, shell, BrowserWindow, session, ipcMain, net } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc'
import { getDb } from './db'
import { UpdateService } from './updater'

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    backgroundColor: '#13152a',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.soullink.tracker')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Inject Referer header for img.nuzlocke.app so trainer images load correctly
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://img.nuzlocke.app/*'] },
    (details, callback) => {
      details.requestHeaders['Referer'] = 'https://nuzlocke.vercel.app/'
      callback({ requestHeaders: details.requestHeaders })
    }
  )

  // Initialize DB
  getDb()

  // Register IPC handlers
  registerIpcHandlers()

  createWindow()

  // Updates from the GitHub releases: checked in the background, installed on "Restart to update"
  const updater = new UpdateService({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    appPath: app.getAppPath(),
    packaged: app.isPackaged,
    pid: process.pid,
    fetch: (url, init) => net.fetch(url, init),
    quit: () => app.quit(),
    onState: (state) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.send('update:state', state) },
  })
  ipcMain.handle('update:getState', () => updater.getState())
  ipcMain.handle('update:check', () => updater.check(true))
  ipcMain.handle('update:install', () => updater.install())
  ipcMain.handle('update:openPage', () => shell.openExternal(updater.getState().releaseUrl))
  updater.startSchedule()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
