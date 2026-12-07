interface AppVersion {
  version: string
  changelog: string
}

interface AppConfig {
  // ---- Migration marker
  configVersion?: number
  // BUILD_ID baked into the main bundle that last wrote this config. When a
  // freshly-installed build sees a different value here it regenerates the
  // TG WS secret + URL so two installs never share credentials.
  lastBuildId?: string

  // ---- Appearance & locale
  appTheme: AppTheme
  // Colour palette layered over the pearl/graphite material. The palette
  // changes the ambient tint and the primary accent without introducing
  // saturated or neon colours.
  appPalette?: AppPalette
  // Single accent colour for the ambient aurora field (#rrggbb). The aurora
  // uses only this hue, so the background always reads as one calm colour.
  auroraColor?: string
  // Background treatment: pure white/grey/black, a soft light field, or a
  // barely visible grid. Kept separate from the palette so users can mix a
  // neutral background with a tinted accent.
  appBackdrop?: AppBackdrop
  // Home screen card treatment and order. `focus` is the compact card with a
  // round power button and the name/uptime above it; `tile` is the narrow
  // vertical card with the round button, timer and version.
  homeLayout?: HomeLayout
  homeOrder?: HomeCardKey[]
  // Where the navigation lives. Top/bottom render a horizontal bar; left and
  // right use the regular collapsible sidebar.
  sidebarPosition?: SidebarPosition
  customTheme?: string
  autoLaunch?: boolean
  silentStart?: boolean
  // After Netlyfly starts and proxies are warmed up, launch these apps.
  // Lets the user disable Telegram/Discord native autostart and let
  // Netlyfly orchestrate the order: proxy first, app second.
  launchTelegram?: boolean
  launchDiscord?: boolean
  language?: 'en-US' | 'ru-RU' | 'uk-UA' | 'zh-CN'

  // ---- Ambient appearance
  // Light snowfall over the control-deck background. Purely cosmetic and
  // rendered on a canvas, so it can be disabled without touching the theme.
  snow?: boolean
  snowIntensity?: number // 0..100

  // ---- Updates
  autoCheckUpdate: boolean
  // Tag the user explicitly dismissed via the "Later" button on the
  // full-screen Netlyfly-update overlay. The overlay stays hidden until
  // GitHub publishes a release with a different tag.
  dismissedAppUpdateTag?: string

  // ---- Logs
  maxLogDays: number

  // ---- GPU / low-level
  disableGPU: boolean

  // ---- Feature-specific sub-configs
  tgws?: TgwsConfig
  zapret?: ZapretConfig
  warp?: WarpConfig
}

interface TgwsConfig {
  enabled: boolean
  autoStart?: boolean
  host: string // default 127.0.0.1
  port: number // default 1443
  secret: string // 32-hex MTProto secret
  dcIp?: string[] // e.g. ['2:149.154.167.220']
  bufKb?: number // default 256
  poolSize?: number // default 4
  verbose?: boolean
  cfproxy?: boolean
  cfproxyPriority?: boolean
  cfproxyUserDomain?: string
  fakeTlsDomain?: string
  binaryPath?: string // override path to TgWsProxy_windows.exe
  // Version of the TgWsProxy_windows.exe currently installed in
  // runtime/tgws/. Set by the auto-updater. Used to decide whether a
  // newer Flowseal/tg-ws-proxy release is available.
  installedVersion?: string
  // Tag the user explicitly dismissed via "Later"; updater stays quiet
  // for that exact tag until upstream ships a fresher one.
  dismissedUpdateTag?: string
}

interface ZapretConfig {
  enabled: boolean
  autoStart?: boolean
  activeStrategy?: string // file name of the .bat strategy
  // Apply DPI bypass to every connection instead of only the hosts in the
  // strategy's hostlist/ipset files. Defaults to true when unset.
  allTraffic?: boolean
  gameFilter?: boolean // enable UDP/TCP >1023 filter
  ipsetMode?: 'none' | 'loaded' | 'any'
  // Apply the highest-scoring strategy automatically after a test sweep.
  autoBestStrategy?: boolean
  bundlePath?: string // override path to unpacked zapret folder
  useService?: boolean // installed as Windows service
  // Version of the unpacked Flowseal/zapret-discord-youtube bundle in
  // runtime/zapret. Set when the user installs/updates from the auto-
  // updater. Used to decide whether a newer GitHub release exists.
  installedVersion?: string
  // ISO timestamp + tag the user explicitly dismissed via "Later". The
  // updater will stay quiet for that exact tag until a newer one ships.
  dismissedUpdateTag?: string
  // The Flowseal safety notice can be dismissed for this installation. The
  // X button only hides it for the current session; this flag is persistent.
  hideSafetyNotice?: boolean
}

type WarpMode = 'all' | 'include' | 'exclude'

/**
 * AmneziaWG obfuscation parameters from an imported .conf. When at least one
 * field is present the WARP core uses an AmneziaWG endpoint instead of plain
 * WireGuard. HeaderProtectionKey is stored in canonical base64 form.
 */
interface WarpAwgConfig {
  jc?: number
  jmin?: number
  jmax?: number
  s1?: number
  s2?: number
  s3?: number
  s4?: number
  h1?: string
  h2?: string
  h3?: string
  h4?: string
  i1?: string
  i2?: string
  i3?: string
  i4?: string
  i5?: string
  headerProtectionKey?: string
  contentPaddingAddition?: string
  rekeyAfterTime?: string
  rekeyTimeout?: string
  rejectAfterTime?: string
  keepaliveTimeout?: string
  maxHandshakeAttempts?: string
  randomTrailers?: boolean
  disableCookies?: boolean
}

/**
 * WARP-compatible tunnel imported from a WireGuard or AmneziaWG .conf.
 * The credentials are stored locally in config.yaml; they never leave the PC
 * except as part of the tunnel handshake with the configured server.
 */
interface WarpConfig {
  enabled: boolean
  autoStart?: boolean

  // ---- imported WireGuard / AmneziaWG credentials
  sourceName?: string
  importedAt?: number
  privateKey?: string
  address?: string[] // interface addresses, e.g. 172.16.0.2/32
  dns?: string[] // DNS servers from the .conf
  mtu?: number // WireGuard MTU, WARP uses 1280
  peerPublicKey?: string
  peerPresharedKey?: string
  endpointHost?: string // hostname or IP without the port
  endpointPort?: number
  reserved?: number[] // Cloudflare WARP reserved bytes
  allowedIps?: string[] // usually 0.0.0.0/0, ::/0
  persistentKeepalive?: number // seconds; defaults to 25
  awg?: WarpAwgConfig // AmneziaWG-only obfuscation parameters
  // Watch the current endpoint while the tunnel is running and switch to the
  // best reachable Cloudflare edge when it stops answering.
  autoEndpoint?: boolean

  // ---- split tunnelling
  mode?: WarpMode // all | include | exclude
  addresses?: string[] // IP, CIDR or domain
  apps?: string[] // absolute paths to .exe files
  processes?: string[] // process names, e.g. chrome.exe
}

type CoreStatusState = 'stopped' | 'starting' | 'running' | 'stopping' | 'error'

interface CoreStatus {
  state: CoreStatusState
  pid?: number
  startedAt?: number
  lastError?: string
}

// ---- WARP endpoint scanner / generator ------------------------------------

interface WarpEndpointResult {
  host: string
  port: number
  latencyMs: number | null
  reachable: boolean
  source?: 'profile' | 'cloudflare'
}

interface WarpScanReport {
  checkedAt: number
  tested: number
  alive: number
  current?: WarpEndpointResult
  currentReachable: boolean
  best?: WarpEndpointResult
  results: WarpEndpointResult[]
}

interface WarpGenerateResult {
  sourceName: string
  endpoint: string
  address: string[]
  warnings: string[]
  restartError?: string
}

interface WarpEndpointSwitchResult {
  endpoint: string
  restarted: boolean
  restartError?: string
}

// ---- Startup process conflicts --------------------------------------------

type ConflictProcessCategory = 'zapret' | 'tgws' | 'warp' | 'incy' | 'happ' | 'vpn'

interface ConflictProcessInfo {
  pid: number
  name: string
  path?: string
  category: ConflictProcessCategory
}

interface ConflictReport {
  checkedAt: number
  processes: ConflictProcessInfo[]
}

interface ConflictCloseResult {
  closed: number
  errors: string[]
  /** Service-backed processes that were left running on purpose. */
  protected: string[]
  report: ConflictReport
}

interface ZapretExclusions {
  domains: string[]
  ips: string[]
  domainsPath: string
  ipsPath: string
}

interface ZapretRuntimeOptions {
  gameFilter: boolean
  ipsetMode: 'none' | 'loaded' | 'any'
  restarted: boolean
}
