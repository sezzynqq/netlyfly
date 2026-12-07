import { BrowserWindow, shell } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'path'

let adminWindow: BrowserWindow | null = null

/**
 * A separate admin window. It reuses the renderer bundle but boots straight
 * into `#/admin`, so it looks and behaves like its own small program while
 * sharing the database layer with the main app.
 */
export function openAdminWindow(): void {
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.show()
    adminWindow.focus()
    return
  }

  adminWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 920,
    minHeight: 620,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    backgroundColor: '#0b0712',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      spellcheck: false,
      sandbox: false
    }
  })

  adminWindow.once('ready-to-show', () => {
    adminWindow?.show()
    adminWindow?.focus()
  })

  adminWindow.on('closed', () => {
    adminWindow = null
  })

  adminWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    adminWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#/admin`)
  } else {
    adminWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/admin' })
  }
}

export function closeAdminWindow(): void {
  if (adminWindow && !adminWindow.isDestroyed()) adminWindow.close()
}
