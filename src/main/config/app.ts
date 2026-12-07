import { readFile, writeFile, rename, copyFile, unlink } from 'fs/promises'
import { appConfigPath } from '../utils/dirs'
import { parseYaml, stringifyYaml } from '../utils/yaml'
import { deepMerge } from '../utils/merge'
import { defaultConfig, CONFIG_VERSION } from '../utils/template'
import { randomBytes } from 'crypto'
import { readFileSync, existsSync } from 'fs'
import { enableAutoRun, disableAutoRun } from '../sys/autoRun'

let appConfig: AppConfig | undefined
let writePromise: Promise<void> = Promise.resolve()

const PALETTES: AppPalette[] = [
  'pearl',
  'porcelain',
  'paper',
  'ash',
  'graphite',
  'slate',
  'stone',
  'noir',
  'sand',
  'sage',
  'clay',
  'mauve',
  'mist',
  'ocean',
  'forest'
]
const BACKDROPS: AppBackdrop[] = ['pure', 'soft', 'grid']
const HOME_LAYOUTS: HomeLayout[] = ['classic', 'list', 'solo']
const SIDEBAR_POSITIONS: SidebarPosition[] = ['left', 'right', 'top', 'bottom']
const HOME_CARDS: HomeCardKey[] = ['telegram', 'zapret', 'warp']

function isValidConfig(c: unknown): c is AppConfig {
  return !!c && typeof c === 'object' && 'appTheme' in (c as object)
}

async function safeWriteConfig(content: string): Promise<void> {
  const configPath = appConfigPath()
  const tmpPath = `${configPath}.tmp`
  const backupPath = `${configPath}.backup`
  try {
    await writeFile(tmpPath, content, 'utf-8')
    if (existsSync(configPath)) {
      await copyFile(configPath, backupPath)
      if (process.platform === 'win32') {
        await unlink(configPath)
      }
    }
    if (existsSync(tmpPath)) {
      await rename(tmpPath, configPath)
    }
  } catch (e) {
    if (existsSync(tmpPath)) {
      try {
        await unlink(tmpPath)
      } catch {
        /* noop */
      }
    }
    throw e
  }
}

export async function getAppConfig(force = false): Promise<AppConfig> {
  if (force || !appConfig) {
    try {
      const data = await readFile(appConfigPath(), 'utf-8')
      const parsed = parseYaml<AppConfig>(data)
      if (!parsed || !isValidConfig(parsed)) {
        const backup = await readFile(`${appConfigPath()}.backup`, 'utf-8')
        appConfig = parseYaml<AppConfig>(backup)
      } else {
        appConfig = parsed
      }
    } catch {
      appConfig = defaultConfig
    }
  }
  if (!appConfig || typeof appConfig !== 'object') appConfig = defaultConfig

  const persistedVersion: number =
    typeof appConfig.configVersion === 'number' ? appConfig.configVersion : 0

  const persistedBuildId = typeof appConfig.lastBuildId === 'string' ? appConfig.lastBuildId : ''

  // Backfill any missing fields (e.g. tgws/zapret sections from older configs)
  // by merging persisted values *over* the default template.
  appConfig = deepMerge(defaultConfig, appConfig) as AppConfig

  if (
    (appConfig.appTheme as string) !== 'system' &&
    (appConfig.appTheme as string) !== 'light' &&
    (appConfig.appTheme as string) !== 'dark'
  ) {
    appConfig = { ...appConfig, appTheme: 'system' }
  }

  if (!PALETTES.includes(appConfig.appPalette as AppPalette)) {
    appConfig = { ...appConfig, appPalette: 'pearl' }
  }

  if (
    typeof appConfig.auroraColor !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(appConfig.auroraColor)
  ) {
    appConfig = { ...appConfig, auroraColor: '#ffffff' }
  }

  if (!BACKDROPS.includes(appConfig.appBackdrop as AppBackdrop)) {
    appConfig = { ...appConfig, appBackdrop: 'soft' }
  }

  if (!HOME_LAYOUTS.includes(appConfig.homeLayout as HomeLayout)) {
    appConfig = { ...appConfig, homeLayout: 'classic' }
  }

  if (!SIDEBAR_POSITIONS.includes(appConfig.sidebarPosition as SidebarPosition)) {
    appConfig = { ...appConfig, sidebarPosition: 'left' }
  }

  // Keep the home order valid and complete even if the YAML was edited by
  // hand or an older build wrote a partial array.
  const existingOrder = appConfig.homeOrder ?? []
  const order = Array.isArray(existingOrder) ? existingOrder : []
  const cleanOrder = order.filter(
    (key, index): key is HomeCardKey => HOME_CARDS.includes(key) && order.indexOf(key) === index
  )
  for (const key of HOME_CARDS) {
    if (!cleanOrder.includes(key)) cleanOrder.push(key)
  }
  if (
    cleanOrder.length !== existingOrder.length ||
    cleanOrder.some((key, index) => key !== existingOrder[index])
  ) {
    appConfig = { ...appConfig, homeOrder: cleanOrder }
  }

  // ---- Per-build "fresh install" reset
  if (persistedBuildId !== __BUILD_ID__) {
    appConfig = {
      ...appConfig,
      lastBuildId: __BUILD_ID__,
      // Behaviour toggles — forced back to template defaults.
      autoLaunch: false,
      silentStart: false,
      tgws: {
        ...(appConfig.tgws ?? defaultConfig.tgws!),
        enabled: false,
        autoStart: false,
        // Random per-install secret. Evaluated NOW on the end-user's machine,
        // so every install gets a unique key.
        secret: randomBytes(16).toString('hex')
      },
      zapret: {
        ...(appConfig.zapret ?? defaultConfig.zapret!),
        enabled: false,
        autoStart: false,
        // All-traffic bypass is opt-in. Reset it alongside the other
        // behaviour toggles so every release starts list-scoped.
        allTraffic: false,
        // Force the user to consciously pick a strategy in the UI rather
        // than silently inheriting whatever was last used in dev.
        activeStrategy: undefined
      }
    }
    try {
      await safeWriteConfig(stringifyYaml(appConfig))
    } catch {
      /* noop — best-effort, will retry on next patch */
    }
    // Tear down any auto-launch task / registry entry left over from a
    // prior install so the freshly-reset `autoLaunch: false` actually
    // takes effect on the next login.
    try {
      await disableAutoRun()
    } catch {
      /* noop */
    }
  }

  // ---- One-shot migration
  if (persistedVersion < CONFIG_VERSION) {
    appConfig = {
      ...appConfig,
      configVersion: CONFIG_VERSION,
      // The 2026 identity is pearl-white and calm. Follow the OS theme by
      // default and keep the neutral pearl palette until the user picks one.
      appTheme: 'system',
      appPalette: 'pearl',
      snow: false,
      // Wipe every "behaviour" toggle so production builds always start
      // identically regardless of what dev runs left behind.
      autoLaunch: false,
      silentStart: false, // ← critical: stale `true` left the window invisible on launch
      tgws: {
        ...(appConfig.tgws ?? defaultConfig.tgws!),
        enabled: false,
        autoStart: false,
        // Regenerate a fresh secret + URL on first production launch so the
        // user can't accidentally publish a dev-time secret.
        secret: randomBytes(16).toString('hex')
      },
      zapret: {
        ...(appConfig.zapret ?? defaultConfig.zapret!),
        enabled: false,
        autoStart: false,
        // Force the user to consciously pick a strategy in the UI rather
        // than inheriting a dev-time `general.bat` they may not want.
        activeStrategy: undefined
      }
    }
    // Persist the migrated config immediately so a crash before the next
    // patchAppConfig call doesn't roll back the migration.
    try {
      await safeWriteConfig(stringifyYaml(appConfig))
    } catch {
      /* noop — migration is best-effort */
    }
    // Also tear down any auto-launch task/registry left over from a prior
    // build so Netlyfly isn't relaunched on next login against the user's
    // (now-clean) preference.
    try {
      await disableAutoRun()
    } catch {
      /* noop */
    }
  }

  return appConfig
}

export async function patchAppConfig(patch: Partial<AppConfig>): Promise<void> {
  const previous = writePromise
  const prevAutoLaunch = appConfig?.autoLaunch
  writePromise = (async () => {
    await previous
    appConfig = deepMerge(appConfig ?? defaultConfig, patch)
    await safeWriteConfig(stringifyYaml(appConfig))
  })()
  await writePromise
  if (patch.autoLaunch !== undefined && patch.autoLaunch !== prevAutoLaunch) {
    try {
      if (patch.autoLaunch) await enableAutoRun()
      else await disableAutoRun()
    } catch {
      /* noop */
    }
  }
}

export function getAppConfigSync(): AppConfig {
  try {
    const raw = readFileSync(appConfigPath(), 'utf-8')
    const data = parseYaml<AppConfig>(raw)
    if (data && typeof data === 'object') return deepMerge(defaultConfig, data) as AppConfig
    return defaultConfig
  } catch {
    return defaultConfig
  }
}
