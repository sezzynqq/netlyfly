import { execFile, spawnSync } from 'node:child_process'
import path from 'node:path'
import { app } from 'electron'
import { dataDir, resourcesDir, runtimeDir, tgwsRuntimeDir, warpRuntimeDir, zapretRuntimeDir } from '../utils/dirs'
import { getTgwsStatus } from './tgws'
import { getZapretStatus } from './zapret'
import { getWarpStatus } from './warp'

/**
 * Third-party DPI-bypass / proxy / VPN detector.
 *
 * Netlyfly shares low-level Windows resources (WinDivert, WinTun, local
 * ports) with a whole family of tools. When one of those tools is already
 * running, our own tunnel or proxy can connect but silently fail to pass
 * traffic. At startup we therefore look for foreign processes once and let
 * the user decide whether to close them.
 *
 * The filter is deliberately conservative: anything that lives inside
 * Netlyfly's install/runtime directories, or is one of our own child PIDs, is
 * never reported or killed.
 */

const PROCESS_PATTERN =
  '^(winws2?|goodbyedpi|goodbyedpi-.*|zapret.*|tgwsproxy.*|tgws.*|tg-ws-proxy.*|' +
  'warp|warp-svc|cloudflare.*warp.*|incy.*|happ.*|' +
  'openvpn.*|wireguard.*|wg\\.exe|nordvpn.*|protonvpn.*|surfshark.*|expressvpn.*|' +
  'windscribe.*|vpn.*|sing-box|amnezia.*|outline.*|tun2socks|tun2proxy)\\.exe$'

interface RawProcess {
  pid?: number
  name?: string
  path?: string
}

function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n${script}`
      ],
      {
        windowsHide: true,
        timeout: 15_000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8'
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || stdout || error.message || 'PowerShell error').trim()))
          return
        }
        resolve(String(stdout ?? ''))
      }
    )
  })
}

function ownPathPrefixes(): string[] {
  const values = [
    resourcesDir(),
    runtimeDir(),
    tgwsRuntimeDir(),
    zapretRuntimeDir(),
    warpRuntimeDir(),
    dataDir(),
    app.getAppPath(),
    path.dirname(app.getPath('exe'))
  ]
  return values
    .filter(Boolean)
    .map((value) => path.resolve(value).replace(/[\\/]+$/, '').toLowerCase())
}

function isOwnPath(value: string | undefined, prefixes: string[]): boolean {
  if (!value) return false
  const clean = value.replace(/^\\\\\?\\/, '').replace(/\//g, '\\').toLowerCase()
  return prefixes.some((prefix) => clean === prefix || clean.startsWith(`${prefix}\\`))
}

function ownPids(): Set<number> {
  const pids = new Set<number>([process.pid])
  for (const status of [getTgwsStatus(), getZapretStatus(), getWarpStatus()]) {
    if (typeof status.pid === 'number' && status.pid > 0) pids.add(status.pid)
  }
  return pids
}

function categoryFor(name: string): ConflictProcessCategory {
  const value = name.toLowerCase()
  if (/winws|goodbyedpi|zapret/.test(value)) return 'zapret'
  if (/tgws|tg-ws|tgproxy|mtproto/.test(value)) return 'tgws'
  if (/warp|wireguard|^wg\.exe$/.test(value)) return 'warp'
  if (/incy/.test(value)) return 'incy'
  if (/happ/.test(value)) return 'happ'
  return 'vpn'
}

function asArray<T>(value: T[] | T | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

export async function detectForeignProcesses(): Promise<ConflictReport> {
  const empty: ConflictReport = { checkedAt: Date.now(), processes: [] }
  if (process.platform !== 'win32') return empty

  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$procs = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '${PROCESS_PATTERN}' } | ForEach-Object {
  [pscustomobject]@{ pid = $_.ProcessId; name = $_.Name; path = $_.ExecutablePath }
})
[pscustomobject]@{ processes = $procs } | ConvertTo-Json -Compress -Depth 4
`

  let raw: { processes?: RawProcess[] | RawProcess } | null = null
  try {
    const text = (await runPowerShell(script)).trim()
    raw = text ? (JSON.parse(text) as { processes?: RawProcess[] | RawProcess }) : null
  } catch {
    return empty
  }

  const prefixes = ownPathPrefixes()
  const own = ownPids()

  const processes: ConflictProcessInfo[] = []
  for (const proc of asArray(raw?.processes)) {
    const pid = Number(proc.pid ?? 0)
    const name = String(proc.name ?? '').trim()
    const procPath = proc.path?.trim() || undefined
    if (!pid || !name) continue
    if (own.has(pid)) continue
    if (isOwnPath(procPath, prefixes)) continue
    if (/^(netlyfly|electron|netlyfly-warp)\.exe$/i.test(name)) continue
    processes.push({
      pid,
      name,
      path: procPath,
      category: categoryFor(name)
    })
  }

  processes.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  return { checkedAt: Date.now(), processes }
}

/**
 * Only these categories may be force-killed. They are standalone copies of our
 * own tools: Zapret (winws) and TgWsProxy. Killing them cannot break a Windows
 * service. HAPP, WARP, VPN clients and INCY run background services; a hard
 * kill used to leave those services wedged, so they are closed politely and,
 * if they refuse, reported to the user instead of being terminated.
 */
const FORCE_SAFE_CATEGORIES: ReadonlySet<ConflictProcessCategory> = new Set(['zapret', 'tgws'])
const PROTECTED_CATEGORIES: ReadonlySet<ConflictProcessCategory> = new Set([
  'happ',
  'warp',
  'incy',
  'vpn'
])

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Sends WM_CLOSE (or the console equivalent) without terminating the tree. */
function requestGracefulClose(pid: number): void {
  try {
    spawnSync('taskkill.exe', ['/T', '/PID', String(pid)], {
      windowsHide: true,
      timeout: 4000,
      encoding: 'utf8'
    })
  } catch {
    /* the process may already be gone */
  }
}

function forceKill(pid: number): { ok: boolean; detail?: string } {
  const kill = spawnSync('taskkill.exe', ['/F', '/T', '/PID', String(pid)], {
    windowsHide: true,
    timeout: 5000,
    encoding: 'utf8'
  })
  if (kill.status === 0) return { ok: true }
  const detail = (kill.stdout || kill.stderr || '').trim().split(/\r?\n/)[0]
  return { ok: false, detail: detail || undefined }
}

export async function closeForeignProcesses(pids?: number[]): Promise<ConflictCloseResult> {
  const report = await detectForeignProcesses()
  const filter = Array.isArray(pids) && pids.length > 0 ? new Set(pids.map(Number)) : null
  const targets = report.processes.filter((proc) => !filter || filter.has(proc.pid))

  const result: ConflictCloseResult = {
    closed: 0,
    errors: [],
    protected: [],
    report: { checkedAt: Date.now(), processes: report.processes }
  }
  if (process.platform !== 'win32' || targets.length === 0) {
    result.report = report
    return result
  }

  // 1. Ask every target to close on its own terms first. This lets HAPP, VPN
  //    clients and WARP tear down their services and adapters cleanly.
  for (const proc of targets) requestGracefulClose(proc.pid)
  await sleep(1400)

  const afterGraceful = await detectForeignProcesses()
  const stillRunning = new Set(afterGraceful.processes.map((proc) => proc.pid))

  // 2. Force-close only the categories where that is provably safe.
  for (const proc of targets) {
    if (!stillRunning.has(proc.pid)) continue
    if (!FORCE_SAFE_CATEGORIES.has(proc.category)) continue
    const kill = forceKill(proc.pid)
    if (!kill.ok) {
      result.errors.push(
        `${proc.name} (PID ${proc.pid})${kill.detail ? `: ${kill.detail}` : ' — не удалось закрыть'}`
      )
    }
  }

  await sleep(700)

  // 3. Re-check so the UI can show what is still running (for example a
  //    service-backed process that refused to close).
  result.report = await detectForeignProcesses()
  const finalPids = new Set(result.report.processes.map((proc) => proc.pid))
  result.closed = targets.filter((proc) => !finalPids.has(proc.pid)).length
  result.protected = result.report.processes
    .filter(
      (proc) =>
        targets.some((target) => target.pid === proc.pid) &&
        PROTECTED_CATEGORIES.has(proc.category)
    )
    .map((proc) => `${proc.name} (PID ${proc.pid})`)

  return result
}
