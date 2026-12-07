import { app, Menu, nativeImage, Notification, Tray } from 'electron'
import { resolve, join } from 'path'
import { existsSync } from 'fs'
import { mainWindow, triggerMainWindow, showMainWindow } from '..'
import { startTgws, stopTgws, getTgwsStatus } from '../core/tgws'
import { startZapret, stopZapret, getZapretStatus } from '../core/zapret'
import { startWarp, stopWarp, restartWarp, getWarpStatus } from '../core/warp'
import { appLog } from '../utils/app-logger'
import { mainStrings } from '../utils/main-locale'

let tray: Tray | null = null
let rebuildInterval: NodeJS.Timeout | null = null
let rebuildTrayMenu: (() => Promise<void>) | null = null
let currentIconOn: boolean | null = null
let currentTooltip = ''

function loadTrayImage(on: boolean): Electron.NativeImage {
  const ico = iconPath(on)
  let image = nativeImage.createFromPath(ico)
  if (image.isEmpty()) {
    appLog('warn', `Tray image empty for ${ico}, using PNG fallback`)
    image = nativeImage.createFromPath(ico.replace(/\.ico$/i, '.png'))
  }
  return image.isEmpty() ? nativeImage.createEmpty() : image
}

export async function refreshTray(): Promise<void> {
  if (rebuildTrayMenu) await rebuildTrayMenu()
}

function iconPath(on: boolean): string {
  const ico = on ? 'icon_on.ico' : 'icon_off.ico'
  const png = on ? 'icon_on.png' : 'icon_off.png'
  const candidates: string[] = []
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, ico))
    candidates.push(join(process.resourcesPath, png))
  }
  candidates.push(resolve(app.getAppPath(), 'resources', ico))
  candidates.push(resolve(app.getAppPath(), 'resources', png))
  candidates.push(resolve(__dirname, '../../resources', ico))
  candidates.push(resolve(__dirname, '../../resources', png))

  for (const c of candidates) {
    if (existsSync(c)) {
      appLog('info', `Tray icon resolved: ${c}`)
      return c
    }
  }
  appLog('warn', `Tray icon NOT FOUND. Tried:\n  ${candidates.join('\n  ')}`)
  return candidates[0] ?? ''
}

/**
 * Notifications are delivered through the tray when it exists. A Windows
 * balloon (or a native notification elsewhere) tells the user where the
 * window went after it was hidden.
 */
export function showTrayNotification(title: string, content: string): void {
  if (!tray || tray.isDestroyed()) return
  try {
    if (process.platform === 'win32') {
      tray.displayBalloon({
        title,
        content,
        icon: loadTrayImage(false)
      })
      return
    }
    if (Notification.isSupported()) {
      new Notification({ title, body: content }).show()
    }
  } catch (e) {
    appLog('warn', `Tray notification failed: ${e}`)
  }
}

export async function createTray(): Promise<void> {
  if (tray) destroyTray()

  try {
    tray = new Tray(loadTrayImage(false))
    currentIconOn = false
  } catch (e) {
    appLog('error', `Tray creation failed: ${e}`)
    return
  }
  tray.setToolTip('Netlyfly')

  const rebuild = async (): Promise<void> => {
    if (!tray) return
    const tgws = getTgwsStatus()
    const zapret = getZapretStatus()
    const warp = getWarpStatus()
    const strings = mainStrings()

    const anyRunning =
      tgws.state === 'running' || zapret.state === 'running' || warp.state === 'running'
    if (anyRunning !== currentIconOn) {
      tray.setImage(loadTrayImage(anyRunning))
      currentIconOn = anyRunning
    }

    const tooltip = [
      strings.tray.tooltip,
      `${strings.tray.telegram}: ${strings.state[tgws.state]}`,
      `${strings.tray.zapret}: ${strings.state[zapret.state]}`,
      `${strings.tray.warp}: ${strings.state[warp.state]}`
    ].join('\n')
    if (tooltip !== currentTooltip) {
      tray.setToolTip(tooltip)
      currentTooltip = tooltip
    }

    const menu = Menu.buildFromTemplate([
      {
        label: mainWindow?.isVisible() ? strings.tray.hideWindow : strings.tray.showWindow,
        click: () => triggerMainWindow()
      },
      { type: 'separator' },
      {
        label: `${strings.tray.telegram} — ${strings.state[tgws.state]}`,
        submenu: [
          {
            label: strings.tray.start,
            enabled: tgws.state !== 'running' && tgws.state !== 'starting',
            click: () => {
              startTgws().catch(() => void 0)
            }
          },
          {
            label: strings.tray.stop,
            enabled: tgws.state === 'running',
            click: () => {
              stopTgws().catch(() => void 0)
            }
          }
        ]
      },
      {
        label: `${strings.tray.zapret} — ${strings.state[zapret.state]}`,
        submenu: [
          {
            label: strings.tray.start,
            enabled: zapret.state !== 'running' && zapret.state !== 'starting',
            click: () => {
              startZapret().catch(() => void 0)
            }
          },
          {
            label: strings.tray.stop,
            enabled: zapret.state === 'running',
            click: () => {
              stopZapret().catch(() => void 0)
            }
          }
        ]
      },
      {
        label: `${strings.tray.warp} — ${strings.state[warp.state]}`,
        submenu: [
          {
            label: strings.tray.start,
            enabled: warp.state !== 'running' && warp.state !== 'starting',
            click: () => {
              startWarp().catch(() => void 0)
            }
          },
          {
            label: strings.tray.stop,
            enabled: warp.state === 'running',
            click: () => {
              stopWarp().catch(() => void 0)
            }
          },
          { type: 'separator' },
          {
            label: strings.tray.reconnect,
            enabled: warp.state === 'running' || warp.state === 'error',
            click: () => {
              restartWarp().catch(() => void 0)
            }
          }
        ]
      },
      { type: 'separator' },
      {
        label: strings.tray.quit,
        click: () => {
          app.quit()
        }
      }
    ])
    tray.setContextMenu(menu)
  }

  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())

  rebuildTrayMenu = rebuild
  await rebuild()
  rebuildInterval = setInterval(rebuild, 2000)
}

export function destroyTray(): void {
  if (rebuildInterval) {
    clearInterval(rebuildInterval)
    rebuildInterval = null
  }
  rebuildTrayMenu = null
  currentIconOn = null
  currentTooltip = ''
  tray?.destroy()
  tray = null
}

export function isTrayActive(): boolean {
  return tray !== null && !tray.isDestroyed()
}
