import { ipcMain, app, shell, clipboard, BrowserWindow, dialog } from 'electron'
import { getAppConfig, patchAppConfig } from '../config'
import { applyTheme, setNativeTheme } from '../resolve/theme'
import { getTgwsStatus, startTgws, stopTgws, restartTgws, getTgwsLink } from '../core/tgws'
import {
  getZapretStatus,
  startZapret,
  stopZapret,
  restartZapret,
  listStrategies,
  installZapretBundle
} from '../core/zapret'
import {
  checkZapretUpdate,
  installZapretUpdate,
  dismissZapretUpdate,
  listZapretReleases
} from '../core/zapret-updater'
import {
  runStrategyTests,
  getStrategyTestResults,
  isStrategyTestRunning
} from '../core/zapret-tester'
import {
  getCuratedIpSets,
  getIpListSnapshot,
  applyIpListPatch,
  clearIpList,
  restoreIpListBackup,
  type IpListPatch
} from '../core/zapret-iplist'
import {
  checkTgwsUpdate,
  installTgwsUpdate,
  dismissTgwsUpdate,
  listTgwsReleases
} from '../core/tgws-updater'
import { checkAppUpdate, installAppUpdate, dismissAppUpdate } from '../core/app-updater'
import {
  applyBundledZapretProfile,
  defaultProfilePath,
  importZapretProfile
} from '../core/zapret-profile'
import {
  getWarpCoreInfo,
  getWarpStatus,
  importWarpConfigFromFile,
  removeWarpConfig,
  restartWarp,
  saveWarpSplitSettings,
  startWarp,
  stopWarp,
  scanWarpEndpoints,
  pingWarpEndpoint,
  applyWarpEndpoint,
  generateWarpProfile,
  exportWarpConfig
} from '../core/warp'
import { closeForeignProcesses, detectForeignProcesses } from '../core/process-conflicts'
import {
  communityDiagnostics,
  probeAccess,
  probeHost
} from '../core/community-tools'
import { openAdminWindow } from '../core/admin-window'
import {
  applyZapretRuntimeOptions,
  getZapretExclusions,
  getZapretRuntimeOptions,
  saveZapretExclusions
} from '../core/zapret-options'
import { getWarpFileIcons, listWarpTargets } from '../core/warp-targets'
import { execFile } from 'node:child_process'
import { existsSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { mainStrings, setMainLocale } from './main-locale'
import { refreshTray } from '../resolve/tray'

//
function logTgError(stage: string, err: Error | null, stderr?: string): void {
  if (!err && !stderr) return
  const msg = err?.message ?? stderr ?? 'unknown'
  console.error(`[openTelegramLink] ${stage}: ${msg.trim()}`)
}

function tryFallbackOpen(url: string): void {
  shell.openExternal(url).catch((e) => logTgError('shell.openExternal', e))
}

function openTgLinkViaScheduler(url: string, fellBack: { v: boolean }): boolean {
  try {
    const taskName = `Netlyfly_OpenTG_${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const vbsPath = path.join(app.getPath('temp'), `${taskName}.vbs`)
    const vbsSafeUrl = url.replace(/"/g, '""')
    const vbsContent =
      'On Error Resume Next\r\n' +
      `CreateObject("Shell.Application").ShellExecute "${vbsSafeUrl}"\r\n`
    writeFileSync(vbsPath, vbsContent, 'utf8')

    // Wrap the wscript invocation in a single /TR string. //B = batch
    // mode (suppress all script-engine UI), //Nologo = suppress the
    // WSH banner. Path is double-quoted to survive spaces in %TEMP%.
    const trCommand = `wscript.exe //B //Nologo "${vbsPath}"`

    const cleanup = (): void => {
      execFile('schtasks.exe', ['/Delete', '/F', '/TN', taskName], { windowsHide: true }, () => {
        try {
          unlinkSync(vbsPath)
        } catch {
          /* noop */
        }
      })
    }

    // /SC ONCE wants a future-ish time. We use the far future so the
    // task never auto-fires; we always trigger via /Run.
    execFile(
      'schtasks.exe',
      [
        '/Create',
        '/F',
        '/TN',
        taskName,
        '/TR',
        trCommand,
        '/SC',
        'ONCE',
        '/ST',
        '23:59',
        '/SD',
        '01/01/2099',
        '/IT',
        '/RL',
        'LIMITED'
      ],
      { windowsHide: true },
      (createErr, _stdout, createStderr) => {
        if (createErr) {
          logTgError('schtasks /Create', createErr, createStderr)
          if (!fellBack.v) {
            fellBack.v = true
            tryFallbackOpen(url)
          }
          try {
            unlinkSync(vbsPath)
          } catch {
            /* noop */
          }
          return
        }
        execFile(
          'schtasks.exe',
          ['/Run', '/TN', taskName],
          { windowsHide: true },
          (runErr, _so, runStderr) => {
            if (runErr) {
              logTgError('schtasks /Run', runErr, runStderr)
              if (!fellBack.v) {
                fellBack.v = true
                tryFallbackOpen(url)
              }
            }
            // Delete task + vbs 5 s later (after TG had time to launch).
            setTimeout(cleanup, 5000)
          }
        )
      }
    )
    return true
  } catch (e) {
    logTgError('openTgLinkViaScheduler sync', e as Error)
    return false
  }
}

const TG_INFLIGHT_LOCK_MS = 600
let tgInflightUntil = 0

function openTelegramLink(url: string): Promise<void> {
  const now = Date.now()
  if (now < tgInflightUntil) return Promise.resolve()
  tgInflightUntil = now + TG_INFLIGHT_LOCK_MS
  if (process.platform === 'win32') {
    const fellBack = { v: false }
    if (openTgLinkViaScheduler(url, fellBack)) return Promise.resolve()
    if (!fellBack.v) tryFallbackOpen(url)
    return Promise.resolve()
  }
  tryFallbackOpen(url)
  return Promise.resolve()
}

/**
 * Thin wrapper so any unhandled error in an IPC handler is serialised
 * back to the caller as `{ ok: false, message }` instead of crashing.
 */
function h<T>(fn: (...args: unknown[]) => Promise<T> | T) {
  return async (_event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => {
    try {
      const value = await fn(...args)
      return { ok: true, value }
    } catch (e: unknown) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  }
}

export function registerIpcMainHandlers(): void {
  // ---- App config ---------------------------------------------------------
  ipcMain.handle(
    'app:getConfig',
    h(() => getAppConfig())
  )
  ipcMain.handle(
    'app:patchConfig',
    h((patch) => patchAppConfig(patch as Partial<AppConfig>))
  )
  ipcMain.handle(
    'app:version',
    h(() => app.getVersion())
  )

  // ---- Theme --------------------------------------------------------------
  ipcMain.handle(
    'theme:setNative',
    h((theme) => setNativeTheme(theme as AppTheme))
  )
  ipcMain.handle(
    'theme:apply',
    h((file) => applyTheme(file as string))
  )

  // ---- Utility ------------------------------------------------------------
  ipcMain.handle(
    'shell:openTelegramLink',
    h((url) => openTelegramLink(url as string))
  )
  ipcMain.handle(
    'clipboard:writeText',
    h((text) => {
      clipboard.writeText(text as string)
    })
  )
  ipcMain.handle(
    'shell:openExternal',
    h((value) => {
      const url = String(value ?? '')
      let parsed: URL
      try {
        parsed = new URL(url)
      } catch {
        throw new Error('Некорректная ссылка')
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Разрешены только HTTP(S)-ссылки')
      }
      return shell.openExternal(parsed.toString())
    })
  )

  // ---- TG WS Proxy --------------------------------------------------------
  ipcMain.handle(
    'tgws:status',
    h(() => getTgwsStatus())
  )
  ipcMain.handle(
    'tgws:start',
    h(() => startTgws())
  )
  ipcMain.handle(
    'tgws:stop',
    h(() => stopTgws())
  )
  ipcMain.handle(
    'tgws:restart',
    h(() => restartTgws())
  )
  ipcMain.handle(
    'tgws:getLink',
    h(() => getTgwsLink())
  )
  ipcMain.handle(
    'tgws:checkUpdate',
    h((force) => checkTgwsUpdate(Boolean(force)))
  )
  ipcMain.handle(
    'tgws:installUpdate',
    h((url, expectedVersion) =>
      installTgwsUpdate(url as string, expectedVersion as string | undefined)
    )
  )
  ipcMain.handle(
    'tgws:dismissUpdate',
    h((tag) => dismissTgwsUpdate(tag as string))
  )
  ipcMain.handle(
    'tgws:listReleases',
    h((force) => listTgwsReleases(Boolean(force)))
  )

  // ---- Zapret -------------------------------------------------------------
  ipcMain.handle(
    'zapret:status',
    h(() => getZapretStatus())
  )
  ipcMain.handle(
    'zapret:listStrategies',
    h(() => listStrategies())
  )
  ipcMain.handle(
    'zapret:start',
    h(() => startZapret())
  )
  ipcMain.handle(
    'zapret:stop',
    h(() => stopZapret())
  )
  ipcMain.handle(
    'zapret:restart',
    h(() => restartZapret())
  )
  ipcMain.handle(
    'zapret:installBundle',
    h((bytes) => installZapretBundle(bytes as Uint8Array))
  )
  ipcMain.handle(
    'zapret:checkUpdate',
    h((force) => checkZapretUpdate(Boolean(force)))
  )
  ipcMain.handle(
    'zapret:installUpdate',
    h((url, expectedVersion) =>
      installZapretUpdate(url as string, expectedVersion as string | undefined)
    )
  )
  ipcMain.handle(
    'zapret:dismissUpdate',
    h((tag) => dismissZapretUpdate(tag as string))
  )
  ipcMain.handle(
    'zapret:listReleases',
    h((force) => listZapretReleases(Boolean(force)))
  )
  ipcMain.handle(
    'zapret:pickProfileFolder',
    h(async () => {
      const preferred = defaultProfilePath()
      const result = await dialog.showOpenDialog({
        title: mainStrings().profile.dialogTitle,
        defaultPath: existsSync(preferred) ? preferred : app.getPath('documents'),
        properties: ['openDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) return null
      return result.filePaths[0]
    })
  )
  ipcMain.handle(
    'zapret:importProfile',
    h((folder) => importZapretProfile(String(folder ?? '')))
  )
  ipcMain.handle(
    'zapret:applyBundledProfile',
    h(() => applyBundledZapretProfile())
  )

  // ---- Zapret strategy tester --------------------------------------------
  ipcMain.handle(
    'zapret:runStrategyTest',
    h(() => runStrategyTests())
  )
  ipcMain.handle(
    'zapret:getStrategyTestResults',
    h(() => getStrategyTestResults())
  )
  ipcMain.handle(
    'zapret:isStrategyTestRunning',
    h(() => isStrategyTestRunning())
  )

  // ---- Zapret IP list (ipset-all.txt) ------------------------------------
  ipcMain.handle(
    'zapret:getCuratedIpSets',
    h(() => getCuratedIpSets())
  )
  ipcMain.handle(
    'zapret:getIpList',
    h(() => getIpListSnapshot())
  )
  ipcMain.handle(
    'zapret:applyIpListPatch',
    h((patch) => applyIpListPatch((patch ?? {}) as IpListPatch))
  )
  ipcMain.handle(
    'zapret:clearIpList',
    h(() => clearIpList())
  )
  ipcMain.handle(
    'zapret:restoreIpListBackup',
    h(() => restoreIpListBackup())
  )
  ipcMain.handle(
    'zapret:runtimeOptions',
    h(() => getZapretRuntimeOptions())
  )
  ipcMain.handle(
    'zapret:setRuntimeOptions',
    h(async (input) => {
      const options = (input ?? {}) as {
        gameFilter?: boolean
        ipsetMode?: 'none' | 'loaded' | 'any'
      }
      const wasRunning = getZapretStatus().state === 'running'
      const result = applyZapretRuntimeOptions(options)
      const cfg = await getAppConfig()
      if (cfg.zapret) {
        await patchAppConfig({
          zapret: {
            ...cfg.zapret,
            gameFilter: result.gameFilter,
            ipsetMode: result.ipsetMode
          }
        })
      }
      if (wasRunning) {
        try {
          await restartZapret()
        } catch {
          /* surfaced through status */
        }
      }
      return { ...result, restarted: wasRunning }
    })
  )
  ipcMain.handle(
    'zapret:getExclusions',
    h(() => getZapretExclusions())
  )
  ipcMain.handle(
    'zapret:saveExclusions',
    h(async (input, restart) => {
      const saved = saveZapretExclusions((input ?? {}) as { domains?: string[]; ips?: string[] })
      let restarted = false
      if (Boolean(restart) && getZapretStatus().state === 'running') {
        try {
          await restartZapret()
          restarted = true
        } catch {
          /* surfaced through status */
        }
      }
      return { ...saved, restarted }
    })
  )

  // ---- Cloudflare WARP ----------------------------------------------------
  ipcMain.handle(
    'warp:status',
    h(() => getWarpStatus())
  )
  ipcMain.handle(
    'warp:start',
    h(() => startWarp())
  )
  ipcMain.handle(
    'warp:stop',
    h(() => stopWarp())
  )
  ipcMain.handle(
    'warp:restart',
    h(() => restartWarp())
  )
  ipcMain.handle(
    'warp:coreInfo',
    h(() => getWarpCoreInfo())
  )
  ipcMain.handle(
    'warp:pickConfig',
    h(async () => {
      const result = await dialog.showOpenDialog({
        title: mainStrings().warp.configDialogTitle,
        defaultPath: app.getPath('downloads'),
        properties: ['openFile'],
        filters: [
          { name: 'WireGuard / AmneziaWG', extensions: ['conf', 'json', 'txt'] },
          { name: 'All files', extensions: ['*'] }
        ]
      })
      if (result.canceled || result.filePaths.length === 0) return null
      return result.filePaths[0]
    })
  )
  ipcMain.handle(
    'warp:importConfig',
    h((filePath) => importWarpConfigFromFile(String(filePath ?? '')))
  )
  ipcMain.handle(
    'warp:pickApps',
    h(async () => {
      const result = await dialog.showOpenDialog({
        title: mainStrings().warp.appsDialogTitle,
        defaultPath: app.getPath('home'),
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Windows', extensions: ['exe'] }]
      })
      if (result.canceled || result.filePaths.length === 0) return []
      return result.filePaths
    })
  )
  ipcMain.handle(
    'warp:saveSplit',
    h((input) =>
      saveWarpSplitSettings((input ?? {}) as Parameters<typeof saveWarpSplitSettings>[0])
    )
  )
  ipcMain.handle(
    'warp:listTargets',
    h((force) => listWarpTargets(Boolean(force)))
  )
  ipcMain.handle(
    'warp:fileIcons',
    h((files) => getWarpFileIcons(Array.isArray(files) ? (files as string[]) : []))
  )
  ipcMain.handle(
    'warp:removeConfig',
    h(() => removeWarpConfig())
  )
  ipcMain.handle(
    'warp:scanEndpoints',
    h(() => scanWarpEndpoints())
  )
  ipcMain.handle(
    'warp:pingEndpoint',
    h(() => pingWarpEndpoint())
  )
  ipcMain.handle(
    'warp:applyEndpoint',
    h((host, port) => applyWarpEndpoint(String(host ?? ''), Number(port ?? 2408)))
  )
  ipcMain.handle(
    'warp:generateProfile',
    h(() => generateWarpProfile())
  )
  ipcMain.handle(
    'warp:exportConfig',
    h(() => exportWarpConfig())
  )

  // ---- Community ---------------------------------------------------------
  ipcMain.handle(
    'community:openAdmin',
    h(() => {
      openAdminWindow()
      return true
    })
  )
  ipcMain.handle(
    'community:probe',
    h(() => probeAccess())
  )
  ipcMain.handle(
    'community:probeHost',
    h((host, port) => probeHost(String(host ?? ''), Number(port ?? 443)))
  )
  ipcMain.handle(
    'community:diagnostics',
    h(() => communityDiagnostics())
  )

  // ---- Startup process conflicts -----------------------------------------
  ipcMain.handle(
    'conflicts:check',
    h(() => detectForeignProcesses())
  )
  ipcMain.handle(
    'conflicts:close',
    h((pids) => closeForeignProcesses(Array.isArray(pids) ? (pids as number[]) : undefined))
  )

  // ---- Netlyfly self-update ----------------------------------------------
  ipcMain.handle(
    'app:checkUpdate',
    h((force) => checkAppUpdate(Boolean(force)))
  )
  ipcMain.handle(
    'app:installUpdate',
    h((url, expectedVersion) =>
      installAppUpdate(url as string, expectedVersion as string | undefined)
    )
  )
  ipcMain.handle(
    'app:dismissUpdate',
    h((tag) => dismissAppUpdate(tag as string))
  )

  // ---- Quit / restart -----------------------------------------------------
  ipcMain.handle(
    'app:quit',
    h(() => app.quit())
  )
  ipcMain.handle(
    'app:relaunch',
    h(() => {
      app.relaunch()
      app.exit(0)
    })
  )

  // ---- Window controls (called from window-controls.tsx & i18n.ts) -------
  ipcMain.handle('setLanguage', async (_e, value: unknown) => {
    const lang = String(value ?? '')
    if (!['ru-RU', 'en-US', 'uk-UA', 'zh-CN'].includes(lang)) return
    setMainLocale(lang)
    try {
      const cfg = await getAppConfig()
      if (cfg.language !== lang) {
        await patchAppConfig({ language: lang as AppConfig['language'] })
      }
    } catch {
      /* config write is best-effort */
    }
    try {
      await refreshTray()
    } catch {
      /* tray may not exist yet during boot */
    }
  })
  ipcMain.handle('windowIsMaximized', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return win?.isMaximized() ?? false
  })
  ipcMain.handle('windowMinimize', (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize()
  })
  ipcMain.handle('windowMaximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.handle('windowClose', (e) => {
    BrowserWindow.fromWebContents(e.sender)?.close()
  })
}

/** Legacy export kept so old call-sites compile during transition. */
export function setupIpc(): void {
  registerIpcMainHandlers()
}
