import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import windowStateKeeper from 'electron-window-state'
import { join } from 'path'
import icon from '../../resources/icon.png?asset'
import { registerIpcMainHandlers } from './utils/ipc'
import { init } from './utils/init'
import { getAppConfig, getAppConfigSync } from './config'
import { createTray, isTrayActive, refreshTray, showTrayNotification } from './resolve/tray'
import { createApplicationMenu } from './resolve/menu'
import { startTgws, stopTgws } from './core/tgws'
import { startZapret, stopZapret } from './core/zapret'
import { killWarpCoreSync, startWarp, stopWarp } from './core/warp'
import { appLog } from './utils/app-logger'
import { enableAutoRun, disableAutoRun } from './sys/autoRun'
import { isRunningAsAdmin } from './utils/elevation'
import { mainStrings, setMainLocale } from './utils/main-locale'
import { openAdminWindow } from './core/admin-window'

// Lock the userData / cache / log folder names.
app.setName(is.dev ? 'netlyfly-dev' : 'netlyfly')

// `--admin` boots a standalone admin window (same binary, separate profile) so
// the user-management panel behaves like its own small program.
const isAdminMode = process.argv.includes('--admin')
if (isAdminMode) {
  try {
    app.setPath(
      'userData',
      join(app.getPath('appData'), is.dev ? 'netlyfly-admin-dev' : 'netlyfly-admin')
    )
  } catch {
    /* noop */
  }
}

export let mainWindow: BrowserWindow | null = null

/** Legacy re-export, kept minimal. */
export function showError(title: string, message: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('showError', title, message)
  } else {
    dialog.showErrorBox(title, message)
  }
}

/* Single-instance lock (admin mode runs independently) */
if (!isAdminMode) {
  if (!app.requestSingleInstanceLock()) {
    app.quit()
  }
  app.on('second-instance', () => showMainWindow())
}

// Surface unexpected errors to the Logs page instead of silent console spam.
process.on('uncaughtException', (err) => {
  appLog('error', `uncaughtException: ${err.stack || err.message}`)
})
process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.stack || reason.message : String(reason)
  appLog('error', `unhandledRejection: ${msg}`)
})

const syncConfig = getAppConfigSync()
if (syncConfig.disableGPU) app.disableHardwareAcceleration()

const initPromise = init()

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.sezzynq.netlyfly')
  appLog('info', `Netlyfly запущен (v${app.getVersion()}, ${process.platform}-${process.arch})`)

  if (process.platform === 'win32' && !is.dev && !isAdminMode && !(await isRunningAsAdmin())) {
    dialog.showErrorBox(
      'Netlyfly — нужны права администратора',
      'Netlyfly должен быть запущен с правами администратора, иначе Zapret\n' +
        '(WinDivert) и автозапуск через Task Scheduler не будут работать.\n\n' +
        'Закройте приложение и запустите его через «Запустить от имени администратора».'
    )
    app.quit()
    return
  }

  try {
    await initPromise
    appLog('info', 'Инициализация завершена')
  } catch (e) {
    appLog('error', `Ошибка инициализации: ${e}`)
    dialog.showErrorBox('Netlyfly init failed', `${e}`)
    app.quit()
    return
  }

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcMainHandlers()
  const appConfig = await getAppConfig()
  setMainLocale(appConfig.language)

  if (isAdminMode) {
    openAdminWindow()
    return
  }

  if (appConfig.tgws?.autoStart) {
    appLog('info', 'Автозапуск Telegram WS — старт')
    startTgws().catch((e) => {
      appLog('error', `Автозапуск Telegram WS упал: ${e}`)
      showError('TG WS start failed', `${e}`)
    })
  }
  if (appConfig.zapret?.autoStart) {
    appLog('info', 'Автозапуск Zapret — старт')
    startZapret().catch((e) => {
      appLog('error', `Автозапуск Zapret упал: ${e}`)
      showError('Zapret start failed', `${e}`)
    })
  }
  if (appConfig.warp?.autoStart && appConfig.warp.privateKey) {
    appLog('info', 'Автозапуск Cloudflare WARP — старт')
    startWarp().catch((e) => {
      appLog('error', `Автозапуск WARP упал: ${e}`)
      showError('WARP start failed', `${e}`)
    })
  }

  // Synchronise Windows auto-launch with the saved config — keeps the toggle
  // in settings honest if the user manually edited startup outside the app.
  try {
    if (appConfig.autoLaunch) await enableAutoRun()
    else await disableAutoRun()
  } catch (e) {
    appLog('warn', `autoLaunch sync failed: ${e}`)
  }

  await createWindow(appConfig)

  // The tray is mandatory: Close always hides the window there, while the
  // minimize button keeps the window in the taskbar.
  // If tray creation ever fails, the close handler below falls back to a real
  // quit so the user can never leave a window with no recovery path.
  await createTray()

  app.on('activate', () => {
    showMainWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

let cleanupRan = false
let isQuitting = false

/**
 * Synchronous, fire-and-forget cleanup that runs when the app quits. Kills
 * every child process Netlyfly ever spawned and unloads the WinDivert kernel
 * driver from memory so its `.sys` file is no longer locked on disk.
 *
 * IMPORTANT: we deliberately do NOT `sc delete` the WinDivert service. After
 * a reboot the LogonTrigger task fires Netlyfly during winlogon (before most
 * system services finish initialising); at that moment the SCM is busy and
 * `CreateService` from a freshly-spawned winws.exe races against it. The
 * race manifests as `WinDivertOpen()` failing silently — winws.exe stays
 * alive in the process list (so the UI shows "running") but no packets are
 * intercepted, so Discord/YouTube/etc. don't work even though Netlyfly
 * claims everything is fine. Keeping the service registered across quits
 * means winws.exe only has to call `StartService` on next boot, which is
 * synchronous and immune to the SCM race.
 *
 * `sc stop` alone is enough to make the install folder deletable: stopping
 * the service unloads the driver, releasing the kernel handle on the .sys
 * file. The leftover registry entry is just a few bytes pointing at the .sys
 * path; if the user moves Netlyfly to a new folder, `verifyWinDivertService`
 * (called on every Zapret start) detects the path mismatch and forces
 * re-registration.
 *
 * Belt-and-braces: safe to call repeatedly, every step swallows its own
 * errors (services that aren't loaded, processes that no longer exist, etc.).
 */
function syncKillChildren(): void {
  if (process.platform !== 'win32') return
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawnSync } = require('child_process') as typeof import('child_process')
    const opts = { windowsHide: true, timeout: 2000 } as const

    // 1) Kill known Netlyfly child binaries by image name. /T tears down the
    //    whole process tree, so cfproxy worker pools spawned by TgWsProxy
    //    and Zapret core sub-children are caught too. Zapret 2.0 ships
    //    `winws2.exe`, so both core names are swept.
    spawnSync('taskkill.exe', ['/F', '/IM', 'TgWsProxy_windows.exe', '/T'], opts)
    spawnSync('taskkill.exe', ['/F', '/IM', 'winws.exe', '/T'], opts)
    spawnSync('taskkill.exe', ['/F', '/IM', 'winws2.exe', '/T'], opts)
    // The WARP core is bundled as netlyfly-warp.exe and its legacy
    // nexus-warp.exe image is killed too, so this can never hit an
    // unrelated sing-box installation on the same machine.
    killWarpCoreSync()

    // 2) Stop the WinDivert kernel driver — unloads it from memory so the
    //    `.sys` file is no longer locked on disk. We DO NOT delete the
    //    service registration (see function-level comment for the rationale).
    for (const svc of ['WinDivert', 'windivert', 'WinDivert64', 'windivert64']) {
      spawnSync('sc.exe', ['stop', svc], opts)
    }
  } catch {
    /* noop */
  }
}

async function cleanupServices(): Promise<void> {
  if (cleanupRan) return
  cleanupRan = true
  await Promise.race([
    Promise.all([stopTgws(), stopZapret(), stopWarp()]).catch(() => void 0),
    new Promise<void>((r) => setTimeout(r, 3000))
  ])
  syncKillChildren()
}

app.on('before-quit', async (e) => {
  // Tell `mainWindow.on('close')` that this is a real quit — it must NOT
  // intercept the close to hide-to-tray.
  isQuitting = true
  if (cleanupRan) return
  appLog('info', 'Выход из приложения, остановка всех сервисов…')
  // Hold the quit until child processes are actually dead, so Telegram
  // immediately loses its proxy.
  e.preventDefault()
  await cleanupServices()
  app.exit(0)
})

// Last-resort synchronous kill: if Electron is force-killed (cmd window
// closed, Task Manager, system shutdown), `before-quit` may not run. Issue
// a blocking `taskkill /F /IM ... /T` so the proxy never outlives Netlyfly.
process.on('exit', () => syncKillChildren())
process.on('SIGINT', () => {
  syncKillChildren()
  process.exit(0)
})
process.on('SIGTERM', () => {
  syncKillChildren()
  process.exit(0)
})

let lastHideNotificationAt = 0

/**
 * Hide the window into the tray and remove its taskbar entry. Close and the
 * "hide" tray action both end up here. Minimize deliberately does NOT: the
 * minimize button must keep the app in the taskbar, only closing hides it.
 */
function hideToTray(reason: 'close' | 'silent'): void {
  const w = mainWindow
  if (!w || w.isDestroyed()) return

  w.setSkipTaskbar(true)
  w.hide()

  if (reason === 'silent') return

  appLog('info', `Окно скрыто в трей (${reason})`)

  // Keep a tiny throttle so a close-then-minimize race cannot stack balloons.
  const now = Date.now()
  if (now - lastHideNotificationAt < 1500) return
  lastHideNotificationAt = now

  const strings = mainStrings()
  showTrayNotification(strings.notify.hiddenTitle, strings.notify.hiddenBody)
}

export async function createWindow(appConfig?: AppConfig): Promise<void> {
  const config = appConfig ?? (await getAppConfig())
  const { silentStart = false } = config

  const mainWindowState = windowStateKeeper({
    defaultWidth: 1000,
    defaultHeight: 720,
    file: 'window-state.json'
  })

  if (process.platform === 'darwin') {
    await createApplicationMenu()
  } else {
    Menu.setApplicationMenu(null)
  }

  mainWindow = new BrowserWindow({
    minWidth: 860,
    minHeight: 600,
    width: mainWindowState.width,
    height: mainWindowState.height,
    x: mainWindowState.x,
    y: mainWindowState.y,
    show: false,
    // Netlyfly ships with a custom in-app titlebar (see WindowControls), so
    // the native OS frame is always disabled — there is no user-facing
    // option to re-enable it.
    frame: false,
    fullscreenable: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    skipTaskbar: false,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      spellcheck: false,
      sandbox: false
    }
  })
  mainWindowState.manage(mainWindow)

  mainWindow.on('ready-to-show', () => {
    // Silent start is only honoured while the tray exists, because that is the
    // only way back to the window. Otherwise show normally.
    if (silentStart && isTrayActive()) {
      hideToTray('silent')
      return
    }
    mainWindow?.setSkipTaskbar(false)
    mainWindow?.show()
    mainWindow?.focus()
  })

  mainWindow.on('close', (e) => {
    if (isQuitting) return
    if (!isTrayActive()) return
    e.preventDefault()
    hideToTray('close')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const onWindowVisibilityChange = (kind: string): void => {
    refreshTray().catch(() => void 0)
    try {
      mainWindow?.webContents.send('window:visibility', kind)
    } catch {
      /* noop */
    }
  }
  mainWindow.on('show', () => onWindowVisibilityChange('show'))
  mainWindow.on('hide', () => onWindowVisibilityChange('hide'))
  mainWindow.on('minimize', () => onWindowVisibilityChange('minimize'))
  mainWindow.on('restore', () => onWindowVisibilityChange('restore'))
  mainWindow.on('focus', () => onWindowVisibilityChange('focus'))
  mainWindow.on('blur', () => onWindowVisibilityChange('blur'))

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

export async function showMainWindow(): Promise<void> {
  if (!mainWindow) await createWindow()
  const w = mainWindow as BrowserWindow | null
  if (!w) return
  w.setSkipTaskbar(false)
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
}

export function closeMainWindow(): void {
  mainWindow?.close()
}

export async function triggerMainWindow(): Promise<void> {
  if (mainWindow && mainWindow.isVisible()) {
    mainWindow.setSkipTaskbar(true)
    mainWindow.hide()
  } else {
    await showMainWindow()
  }
}
