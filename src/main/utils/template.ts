import { randomBytes } from 'crypto'

/**
 * Bump this any time we want to force a partial reset of fields that older
 * (dev / stale) configs may have polluted. The migration in `config/app.ts`
 * compares the saved version against this and resets the relevant subset
 * back to defaults — fresh secret, no preselected zapret strategy, all
 * autoStart switches off, etc.
 */
export const CONFIG_VERSION = 6

/**
 * Default config written on first launch.
 * Production builds ship with EVERYTHING off — no autostart, no tray, no
 * silent start, no auto-launch. The user opts into each feature manually
 * from Settings. Keeps a clean blank-slate UX for first-time installs and
 * prevents dev/QA settings leaking into shipped builds.
 */
export const defaultConfig: AppConfig = {
  configVersion: CONFIG_VERSION,
  // The shipped identity is a deep monochrome night: true-black surfaces,
  // white active states and a white aurora. The user can still pick another
  // mode or palette in Settings.
  appTheme: 'dark',
  appPalette: 'noir',
  auroraColor: '#ffffff',
  appBackdrop: 'soft',
  homeLayout: 'classic',
  homeOrder: ['telegram', 'zapret', 'warp'],
  sidebarPosition: 'left',
  autoLaunch: false,
  // Window MUST be visible on first launch so the user can configure it.
  silentStart: false,
  language: 'ru-RU',
  // Snow is an opt-in extra; the monochrome aurora is always present.
  snow: false,
  snowIntensity: 55,
  autoCheckUpdate: true,
  maxLogDays: 7,
  disableGPU: false,
  tgws: {
    enabled: false,
    autoStart: false,
    host: '127.0.0.1',
    port: 1443,
    secret: randomBytes(16).toString('hex'),
    dcIp: [],
    bufKb: 256,
    poolSize: 4,
    verbose: false,
    cfproxy: true,
    cfproxyPriority: true,
    cfproxyUserDomain: '',
    fakeTlsDomain: ''
  },
  zapret: {
    enabled: false,
    autoStart: false,
    // Intentionally undefined — UI prompts the user to pick a strategy on
    // first run instead of silently committing them to one (general.bat).
    activeStrategy: undefined,
    // Default is list-scoped: the strategy keeps its bundled host/ip lists so
    // bypass only touches the domains it was tuned for. Unrestricted
    // "all traffic" mode is opt-in from the Zapret page.
    allTraffic: false,
    gameFilter: false,
    ipsetMode: 'loaded',
    autoBestStrategy: true,
    useService: false
  },
  warp: {
    enabled: false,
    autoStart: false,
    mode: 'all',
    addresses: [],
    apps: [],
    processes: [],
    mtu: 1280,
    persistentKeepalive: 25,
    autoEndpoint: false
  }
}
