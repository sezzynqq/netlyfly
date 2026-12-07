import {
  appConfigPath,
  dataDir,
  isPortable,
  logDir,
  runtimeDir,
  themesDir,
  tgwsRuntimeDir,
  zapretRuntimeDir
} from './dirs'
import { defaultConfig } from './template'
import { stringifyYaml } from './yaml'
import { cp, mkdir, writeFile } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { app } from 'electron'
import { is } from '@electron-toolkit/utils'

/**
 * One-time move from the old NEXUS userData folder to the Netlyfly one.
 * The app name (and therefore Electron's userData path) changed with the
 * rebrand, so an in-place upgrade must carry the config and window state
 * across instead of silently starting from scratch.
 */
async function migrateLegacyUserData(): Promise<void> {
  if (isPortable()) return
  const legacyName = is.dev ? 'nexus-dev' : 'nexus'
  const currentName = is.dev ? 'netlyfly-dev' : 'netlyfly'
  const appData = app.getPath('appData')
  const legacyDir = path.join(appData, legacyName)
  const currentDir = path.join(appData, currentName)
  if (!existsSync(legacyDir)) return
  try {
    if (!existsSync(currentDir)) {
      await cp(legacyDir, currentDir, { recursive: true })
      return
    }
    for (const file of ['config.yaml', 'config.yaml.backup', 'window-state.json']) {
      const source = path.join(legacyDir, file)
      const target = path.join(currentDir, file)
      if (existsSync(source) && !existsSync(target)) await cp(source, target)
    }
  } catch {
    /* best-effort migration; the old install keeps working */
  }
}

async function initDirs(): Promise<void> {
  if (!existsSync(dataDir())) {
    await mkdir(dataDir(), { recursive: true })
  }
  const dirs = [themesDir(), logDir(), runtimeDir(), tgwsRuntimeDir(), zapretRuntimeDir()]
  await Promise.all(
    dirs.map(async (dir) => {
      if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true })
      }
    })
  )
}

async function initConfig(): Promise<void> {
  if (!existsSync(appConfigPath())) {
    await writeFile(appConfigPath(), stringifyYaml(defaultConfig))
  }
}

function initDeeplink(): void {
  // Drop the pre-rebrand protocol registration; the new one is registered below.
  try {
    app.removeAsDefaultProtocolClient('nexus')
  } catch {
    /* noop */
  }
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('netlyfly', process.execPath, [path.resolve(process.argv[1])])
      app.setAsDefaultProtocolClient('tg-ws', process.execPath, [path.resolve(process.argv[1])])
    }
  } else {
    app.setAsDefaultProtocolClient('netlyfly')
    app.setAsDefaultProtocolClient('tg-ws')
  }
}

export async function init(): Promise<void> {
  await migrateLegacyUserData()
  await initDirs()
  await initConfig()
  initDeeplink()
}
