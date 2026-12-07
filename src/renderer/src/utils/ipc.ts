interface IpcResult<T> {
  ok: boolean
  value?: T
  message?: string
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await window.electron.ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (!res || !res.ok) {
    throw new Error(res?.message ?? `IPC ${channel} failed`)
  }
  return res.value as T
}

// ---- App config -------------------------------------------------------------
export const getAppConfig = (): Promise<AppConfig> => invoke('app:getConfig')
export const patchAppConfig = (patch: Partial<AppConfig>): Promise<void> =>
  invoke('app:patchConfig', patch)
export const getAppVersion = (): Promise<string> => invoke('app:version')

// ---- Theme ------------------------------------------------------------------
export const setNativeTheme = (theme: AppTheme): Promise<void> => invoke('theme:setNative', theme)
export const applyTheme = (file: string): Promise<void> => invoke('theme:apply', file)

// ---- Utility ----------------------------------------------------------------
export const openTelegramLink = (url: string): Promise<void> =>
  invoke('shell:openTelegramLink', url)
export const writeClipboard = (text: string): Promise<void> => invoke('clipboard:writeText', text)
export const openExternal = (url: string): Promise<void> => invoke('shell:openExternal', url)

// ---- TG WS Proxy ------------------------------------------------------------
export const tgwsStatus = (): Promise<CoreStatus> => invoke('tgws:status')
export const tgwsStart = (): Promise<void> => invoke('tgws:start')
export const tgwsStop = (): Promise<void> => invoke('tgws:stop')
export const tgwsRestart = (): Promise<void> => invoke('tgws:restart')
export const tgwsGetLink = (): Promise<string> => invoke('tgws:getLink')

export interface ComponentRelease {
  version: string
  tag: string
  notes: string
  assetName?: string
  assetUrl?: string
  assetSize?: number
  publishedAt?: string
  releaseUrl?: string
}
export interface TgwsUpdateInfo {
  installed?: string
  latest?: string
  hasUpdate: boolean
  assetName?: string
  assetUrl?: string
  assetSize?: number
  releaseUrl?: string
  publishedAt?: string
  dismissed?: boolean
}
export const tgwsCheckUpdate = (force = false): Promise<TgwsUpdateInfo> =>
  invoke('tgws:checkUpdate', force)
export const tgwsInstallUpdate = (
  url: string,
  expectedVersion?: string
): Promise<{ installedVersion?: string; sizeBytes: number }> =>
  invoke('tgws:installUpdate', url, expectedVersion)
export const tgwsDismissUpdate = (tag: string): Promise<void> => invoke('tgws:dismissUpdate', tag)
export const tgwsListReleases = (force = false): Promise<ComponentRelease[]> =>
  invoke('tgws:listReleases', force)

// ---- Zapret -----------------------------------------------------------------
export const zapretStatus = (): Promise<CoreStatus> => invoke('zapret:status')
export const zapretListStrategies = (): Promise<
  { file: string; title: string; description: string }[]
> => invoke('zapret:listStrategies')
export const zapretStart = (): Promise<void> => invoke('zapret:start')
export const zapretStop = (): Promise<void> => invoke('zapret:stop')
export const zapretRestart = (): Promise<void> => invoke('zapret:restart')
export const zapretInstallBundle = (bytes: Uint8Array): Promise<{ strategies: number }> =>
  invoke('zapret:installBundle', bytes)

export interface ZapretUpdateInfo {
  installed?: string
  latest?: string
  hasUpdate: boolean
  assetName?: string
  assetUrl?: string
  assetSize?: number
  releaseUrl?: string
  publishedAt?: string
  dismissed?: boolean
}
export const zapretCheckUpdate = (force = false): Promise<ZapretUpdateInfo> =>
  invoke('zapret:checkUpdate', force)
export const zapretInstallUpdate = (
  url: string,
  expectedVersion?: string
): Promise<{ strategies: number; installedVersion?: string }> =>
  invoke('zapret:installUpdate', url, expectedVersion)
export const zapretDismissUpdate = (tag: string): Promise<void> =>
  invoke('zapret:dismissUpdate', tag)
export const zapretListReleases = (force = false): Promise<ComponentRelease[]> =>
  invoke('zapret:listReleases', force)

export interface ZapretProfileImportResult {
  folder: string
  destination: string
  files: string[]
  lines: number
  backup?: string
}
export const zapretPickProfileFolder = (): Promise<string | null> =>
  invoke('zapret:pickProfileFolder')
export const zapretImportProfile = (folder: string): Promise<ZapretProfileImportResult> =>
  invoke('zapret:importProfile', folder)
export const zapretApplyBundledProfile = (): Promise<ZapretProfileImportResult> =>
  invoke('zapret:applyBundledProfile')

// ---- Zapret strategy tester -------------------------------------------------
export interface StrategyTestResult {
  passed: boolean
  okCount: number
  totalCount: number
  score: number
  tested: true
}
export interface StrategyTestReport {
  ranAt: number
  durationMs: number
  bundleVersion?: string
  results: Record<string, StrategyTestResult>
  bestStrategy?: string
  autoApplied?: boolean
}
export interface StrategyTestProgress {
  phase: 'starting' | 'testing' | 'completed' | 'error' | 'idle'
  current?: number
  total?: number
  strategy?: string
  report?: StrategyTestReport
  message?: string
}
export const zapretRunStrategyTest = (): Promise<StrategyTestReport> =>
  invoke('zapret:runStrategyTest')
export const zapretGetStrategyTestResults = (): Promise<StrategyTestReport | null> =>
  invoke('zapret:getStrategyTestResults')
export const zapretIsStrategyTestRunning = (): Promise<boolean> =>
  invoke('zapret:isStrategyTestRunning')

// ---- Zapret IP list (ipset-all.txt) ----------------------------------------
export interface CuratedIpSet {
  id: string
  name: string
  description: string
  cidrs: string[]
}
export interface IpListSnapshot {
  total: number
  preview: string[]
  hasBackup: boolean
  filePath: string
}
export interface IpListPatch {
  setIds?: string[]
  customCidrs?: string[]
  replace?: boolean
}
export const zapretGetCuratedIpSets = (): Promise<CuratedIpSet[]> =>
  invoke('zapret:getCuratedIpSets')
export const zapretGetIpList = (): Promise<IpListSnapshot> => invoke('zapret:getIpList')
export const zapretApplyIpListPatch = (patch: IpListPatch): Promise<IpListSnapshot> =>
  invoke('zapret:applyIpListPatch', patch)
export const zapretClearIpList = (): Promise<IpListSnapshot> => invoke('zapret:clearIpList')
export const zapretRestoreIpListBackup = (): Promise<IpListSnapshot> =>
  invoke('zapret:restoreIpListBackup')

// ---- Cloudflare WARP --------------------------------------------------------
export interface WarpImportResult {
  sourceName: string
  endpoint: string
  address: string[]
  warnings: string[]
  restartError?: string
}
export interface WarpSplitSettings {
  mode: WarpMode
  addresses: string[]
  apps: string[]
  processes: string[]
}
export interface WarpCoreInfo {
  available: boolean
  wintun: boolean
  version?: string
}
export interface WarpTarget {
  id: string
  kind: 'app' | 'process'
  name: string
  category: string
  path?: string
  process?: string
  icon?: string
  running?: boolean
}
export interface WarpTargetList {
  apps: WarpTarget[]
  processes: WarpTarget[]
}
export const warpStatus = (): Promise<CoreStatus> => invoke('warp:status')
export const warpStart = (): Promise<void> => invoke('warp:start')
export const warpStop = (): Promise<void> => invoke('warp:stop')
export const warpRestart = (): Promise<void> => invoke('warp:restart')
export const warpCoreInfo = (): Promise<WarpCoreInfo> => invoke('warp:coreInfo')
export const warpPickConfig = (): Promise<string | null> => invoke('warp:pickConfig')
export const warpImportConfig = (filePath: string): Promise<WarpImportResult> =>
  invoke('warp:importConfig', filePath)
export const warpPickApps = (): Promise<string[]> => invoke('warp:pickApps')
export const warpSaveSplit = (input: WarpSplitSettings): Promise<WarpSplitSettings> =>
  invoke('warp:saveSplit', input)
export const warpListTargets = (force = false): Promise<WarpTargetList> =>
  invoke('warp:listTargets', force)
export const warpFileIcons = (files: string[]): Promise<Record<string, string>> =>
  invoke('warp:fileIcons', files)
export const warpRemoveConfig = (): Promise<void> => invoke('warp:removeConfig')
export const warpScanEndpoints = (): Promise<WarpScanReport> => invoke('warp:scanEndpoints')
export const warpPingEndpoint = (): Promise<WarpEndpointResult | null> =>
  invoke('warp:pingEndpoint')
export const warpApplyEndpoint = (host: string, port?: number): Promise<WarpEndpointSwitchResult> =>
  invoke('warp:applyEndpoint', host, port)
export const warpGenerateProfile = (): Promise<WarpGenerateResult> => invoke('warp:generateProfile')
export const warpExportConfig = (): Promise<{ saved: boolean; filePath?: string }> =>
  invoke('warp:exportConfig')

// ---- Community --------------------------------------------------------------
export interface AccessProbeResult {
  id: string
  label: string
  host: string
  ok: boolean
  ms: number
  status?: number
  error?: string
}

export interface HostProbeResult {
  host: string
  port: number
  ok: boolean
  ms: number
  error?: string
}

export interface CommunityDiagnostics {
  version: string
  os: string
  platform: string
  arch: string
  activeModule: string
  modules: Record<string, string>
}

export const communityOpenAdmin = (): Promise<boolean> => invoke('community:openAdmin')
export const communityProbe = (): Promise<AccessProbeResult[]> => invoke('community:probe')
export const communityProbeHost = (host: string, port = 443): Promise<HostProbeResult> =>
  invoke('community:probeHost', host, port)
export const communityDiagnostics = (): Promise<CommunityDiagnostics> =>
  invoke('community:diagnostics')

// ---- Startup process conflicts ---------------------------------------------
export const conflictsCheck = (): Promise<ConflictReport> => invoke('conflicts:check')
export const conflictsClose = (pids?: number[]): Promise<ConflictCloseResult> =>
  invoke('conflicts:close', pids)

// ---- Zapret runtime options / exclusions ------------------------------------
export const zapretRuntimeOptions = (): Promise<ZapretRuntimeOptions> =>
  invoke('zapret:runtimeOptions')
export const zapretSetRuntimeOptions = (input: {
  gameFilter?: boolean
  ipsetMode?: 'none' | 'loaded' | 'any'
}): Promise<ZapretRuntimeOptions> => invoke('zapret:setRuntimeOptions', input)
export const zapretGetExclusions = (): Promise<ZapretExclusions> => invoke('zapret:getExclusions')
export const zapretSaveExclusions = (
  input: { domains: string[]; ips: string[] },
  restart = false
): Promise<ZapretExclusions & { restarted: boolean }> =>
  invoke('zapret:saveExclusions', input, restart)

// ---- Netlyfly self-update ------------------------------------------------
export interface AppUpdateInfo {
  installed: string
  latest?: string
  hasUpdate: boolean
  tag?: string
  assetName?: string
  assetUrl?: string
  assetSize?: number
  releaseUrl?: string
  releaseNotes?: string
  publishedAt?: string
  dismissed?: boolean
}
export const appCheckUpdate = (force = false): Promise<AppUpdateInfo> =>
  invoke('app:checkUpdate', force)
export const appInstallUpdate = (
  url: string,
  expectedVersion?: string
): Promise<{ scheduled: true }> => invoke('app:installUpdate', url, expectedVersion)
export const appDismissUpdate = (tag: string): Promise<void> => invoke('app:dismissUpdate', tag)

// ---- App control ------------------------------------------------------------
export const appQuit = (): Promise<void> => invoke('app:quit')
export const appRelaunch = (): Promise<void> => invoke('app:relaunch')

// Deprecated legacy stubs used by components we haven't pruned yet.
export const needsFirstRunAdmin = async (): Promise<boolean> => false
export const restartAsAdmin = async (): Promise<void> => {
  await appRelaunch()
}
