import { is } from '@electron-toolkit/utils'
import { existsSync, mkdirSync } from 'fs'
import { app } from 'electron'
import path from 'path'

export const homeDir = app.getPath('home')

export function isPortable(): boolean {
  return existsSync(path.join(exeDir(), 'PORTABLE'))
}

export function dataDir(): string {
  if (isPortable()) {
    return path.join(exeDir(), 'data')
  }
  return app.getPath('userData')
}

export function taskDir(): string {
  const dir = path.join(app.getPath('userData'), 'tasks')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  return dir
}

export function exeDir(): string {
  return path.dirname(exePath())
}

export function exePath(): string {
  return app.getPath('exe')
}

export function resourcesDir(): string {
  if (is.dev) {
    // In dev __dirname is <project>/out/main, so ../.. resolves to the
    // project root which contains the `resources/` folder with all
    // Netlyfly runtime binaries (tgws/, zapret/, icon files).
    const root = path.join(__dirname, '../..')
    return path.join(root, 'resources')
  }
  if (app.getAppPath().endsWith('asar')) {
    return process.resourcesPath
  }
  return path.join(app.getAppPath(), 'resources')
}

export function resourcesFilesDir(): string {
  return path.join(resourcesDir(), 'files')
}

export function themesDir(): string {
  return path.join(dataDir(), 'themes')
}

export function appConfigPath(): string {
  return path.join(dataDir(), 'config.yaml')
}

export function logDir(): string {
  return path.join(dataDir(), 'logs')
}

export function logPath(): string {
  const date = new Date()
  const name = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  return path.join(logDir(), `${name}.log`)
}

export function runtimeDir(): string {
  return path.join(dataDir(), 'runtime')
}

export function tgwsRuntimeDir(): string {
  return path.join(runtimeDir(), 'tgws')
}

export function tgwsBinaryPath(): string {
  // Check runtime dir first (downloaded updates), fall back to bundled resources/.
  const rt = path.join(tgwsRuntimeDir(), 'TgWsProxy_windows.exe')
  if (existsSync(rt)) return rt
  return path.join(resourcesDir(), 'tgws', 'TgWsProxy_windows.exe')
}

export function zapretRuntimeDir(): string {
  return path.join(runtimeDir(), 'zapret')
}

export function zapretBundleDir(): string {
  const rt = zapretRuntimeDir()
  if (existsSync(path.join(rt, 'general.bat'))) return rt
  return path.join(resourcesDir(), 'zapret')
}

/**
 * Zapret core binary names, newest first. Zapret 2.0 renamed the core to
 * `winws2.exe`, while 1.x still ships `winws.exe`. Every lookup and every
 * process sweep must speak both names so a 2.0 bundle works out of the box.
 */
export const ZAPRET_BINARY_NAMES = ['winws2.exe', 'winws.exe'] as const

export function zapretBinaryPath(): string {
  const dir = zapretBundleDir()
  for (const name of ZAPRET_BINARY_NAMES) {
    const candidate = path.join(dir, 'bin', name)
    if (existsSync(candidate)) return candidate
  }
  // Fall back to the legacy name so callers always get a concrete path.
  return path.join(dir, 'bin', 'winws.exe')
}

export function warpCoreDir(): string {
  return path.join(resourcesDir(), 'warp')
}

export function warpBinaryPath(): string {
  // The binary is shipped as `netlyfly-warp.exe` (a renamed amnezia-box build) so
  // stale-process cleanup can target it by image name without ever touching
  // an unrelated sing-box installation on the same machine.
  return path.join(warpCoreDir(), 'netlyfly-warp.exe')
}

export function warpWintunPath(): string {
  return path.join(warpCoreDir(), 'wintun.dll')
}

export function warpRuntimeDir(): string {
  return path.join(runtimeDir(), 'warp')
}

export function warpConfigPath(): string {
  return path.join(warpRuntimeDir(), 'config.json')
}
