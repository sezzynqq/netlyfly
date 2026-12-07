import { ChildProcess, spawn, spawnSync } from 'child_process'
import { createConnection, createServer } from 'net'
import { existsSync, mkdirSync, readFileSync } from 'fs'
import { dirname } from 'path'
import { randomBytes } from 'crypto'
import os from 'os'
import { BrowserWindow } from 'electron'
import { tgwsBinaryPath, tgwsRuntimeDir } from '../utils/dirs'
import { getAppConfig, patchAppConfig } from '../config'
import path from 'path'

/**
 * TgWsProxy writes its own rotated log next to the binary. Keeping it on disk
 * means a launch that fails before the process prints anything still leaves a
 * readable trace we can surface in the UI.
 */
function tgwsLogPath(): string {
  const dir = tgwsRuntimeDir()
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* best effort */
  }
  return path.join(dir, 'tgws-proxy.log')
}

function readLogTail(maxLines = 6): string {
  try {
    const text = readFileSync(tgwsLogPath(), 'utf8')
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0)
    return lines.slice(-maxLines).join('\n')
  } catch {
    return ''
  }
}

// Older TgWsProxy builds (installed through the version picker) do not accept
// `--log-file`. Probe each binary once and cache the result so the launch
// never fails just because of an unsupported logging flag.
const logFileSupport = new Map<string, boolean>()
function supportsLogFile(bin: string): boolean {
  const cached = logFileSupport.get(bin)
  if (cached !== undefined) return cached
  let ok = false
  try {
    const probe = spawnSync(bin, ['--help'], {
      windowsHide: true,
      timeout: 2500,
      encoding: 'utf8'
    })
    const text = `${probe.stdout ?? ''}${probe.stderr ?? ''}`
    ok = text.includes('--log-file')
  } catch {
    ok = false
  }
  logFileSupport.set(bin, ok)
  return ok
}

// ---- module state ----------------------------------------------------------

let child: ChildProcess | null = null
let status: CoreStatus = { state: 'stopped' }
// User-initiated stop in progress — silences the "exited with code N" error
// path in `child.on('exit')` (taskkill /F yields exit code 1, not SIGTERM).
let stopRequested = false

// ---- defaults --------------------------------------------------------------

const DEFAULT_DC_IPS = ['2:149.154.167.220', '4:149.154.167.220'] as const
const COLD_BOOT_THRESHOLD_S = 180
const NETWORK_WAIT_TIMEOUT_MS = 30_000
const SECRET_HEX_LEN = 32

// ---- broadcasting helpers --------------------------------------------------

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args)
  }
}

function log(type: ControllerLog['type'], payload: string): void {
  broadcast('log', {
    time: Date.now(),
    type,
    source: 'tgws',
    payload
  } satisfies ControllerLog)
}

function setStatus(next: Partial<CoreStatus>): void {
  status = { ...status, ...next }
  broadcast('tgws:status', status)
}

export function getTgwsStatus(): CoreStatus {
  return status
}

// ---- pre-flight: secret ----------------------------------------------------

function isValidSecret(secret: string | undefined): boolean {
  return !!secret && secret.length === SECRET_HEX_LEN && /^[0-9a-fA-F]+$/.test(secret)
}

async function ensureSecret(current: string | undefined): Promise<string> {
  if (isValidSecret(current)) return current!
  const fresh = randomBytes(16).toString('hex')
  log('warn', `secret invalid (len=${current?.length ?? 0}) — regenerated and persisted`)
  const cfg = await getAppConfig()
  await patchAppConfig({ tgws: { ...cfg.tgws!, secret: fresh } })
  return fresh
}

// ---- pre-flight: port availability ----------------------------------------

function tryListen(
  host: string,
  port: number
): Promise<{ free: true } | { free: false; code: string }> {
  return new Promise((resolve) => {
    const srv = createServer()
    srv.unref()
    srv.once('error', (e: NodeJS.ErrnoException) => {
      resolve({ free: false, code: e.code || 'EUNKNOWN' })
    })
    srv.listen(port, host, () => {
      srv.close(() => resolve({ free: true }))
    })
  })
}

async function killStaleTgws(): Promise<boolean> {
  // Kill any leftover TgWsProxy_windows.exe — typically a previous Netlyfly
  // process that crashed without releasing the port. This is safe because the
  // binary is unique to our app; users normally don't run it standalone.
  if (process.platform !== 'win32') return false
  try {
    await new Promise<void>((resolve) => {
      const p = spawn('taskkill.exe', ['/F', '/IM', 'TgWsProxy_windows.exe', '/T'], {
        windowsHide: true
      })
      p.on('exit', () => resolve())
      p.on('error', () => resolve())
    })
    log('info', 'stale TgWsProxy_windows.exe instances killed')
    // Give Windows time to release the port.
    await new Promise((r) => setTimeout(r, 500))
    return true
  } catch {
    return false
  }
}

async function ensurePortFree(host: string, port: number): Promise<void> {
  let probe = await tryListen(host, port)
  if (probe.free === true) {
    log('info', `port ${port} is free`)
    return
  }
  if (probe.code !== 'EADDRINUSE') {
    log('warn', `unexpected listen error on :${port} → ${probe.code}, continuing`)
    return
  }
  log('warn', `port ${port} is busy, attempting to free it`)
  await killStaleTgws()
  probe = await tryListen(host, port)
  if (probe.free === true) {
    log('info', `port ${port} freed after cleanup`)
    return
  }
  throw new Error(
    `Порт ${port} занят другим приложением. Закройте сторонний прокси/Telegram-клиент и повторите.`
  )
}

/** Host that can actually be dialled from this machine. */
function dialHost(host: string): string {
  const clean = String(host ?? '').trim()
  if (!clean || clean === '0.0.0.0' || clean === '::' || clean === '[::]') return '127.0.0.1'
  return clean
}

/** Wait until TgWsProxy has actually opened its listening socket. */
async function waitForProxyPort(host: string, port: number, timeoutMs = 30_000): Promise<boolean> {
  const target = dialHost(host)
  const deadline = Date.now() + timeoutMs
  let lastLog = 0
  while (Date.now() < deadline) {
    if (await tcpPing(target, port, 400)) return true
    if (Date.now() - lastLog > 3000) {
      lastLog = Date.now()
      log('info', `waiting for ${target}:${port} to open…`)
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}

// ---- pre-flight: cold-boot network wait -----------------------------------

function isColdBoot(): boolean {
  try {
    return os.uptime() < COLD_BOOT_THRESHOLD_S
  } catch {
    return false
  }
}

function tcpPing(ip: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = createConnection({ host: ip, port })
    let done = false
    const finish = (ok: boolean): void => {
      if (done) return
      done = true
      try {
        sock.destroy()
      } catch {
        /* noop */
      }
      resolve(ok)
    }
    sock.setTimeout(timeoutMs)
    sock.once('connect', () => finish(true))
    sock.once('error', () => finish(false))
    sock.once('timeout', () => finish(false))
  })
}

function dcIpsToTargets(dcList: string[] | undefined): string[] {
  const ips: string[] = []
  for (const entry of dcList ?? []) {
    if (typeof entry === 'string' && entry.includes(':')) {
      const ip = entry.split(':', 2)[1].trim()
      if (ip) ips.push(ip)
    }
  }
  return ips.length ? ips : ['149.154.167.220']
}

async function waitForNetwork(targets: string[]): Promise<boolean> {
  const deadline = Date.now() + NETWORK_WAIT_TIMEOUT_MS
  let delay = 500
  let attempt = 0
  while (Date.now() < deadline) {
    attempt++
    for (const ip of targets) {
      if (await tcpPing(ip, 443, 2000)) {
        log('info', `network ready: ${ip}:443 reachable (attempt ${attempt})`)
        return true
      }
    }
    log('info', `network not ready (attempt ${attempt}), retrying in ${delay}ms`)
    await new Promise((r) => setTimeout(r, delay))
    delay = Math.min(delay * 1.5, 4000)
  }
  log('warn', 'network readiness check timed out — starting anyway')
  return false
}

// ---- main API

let opLock: Promise<void> = Promise.resolve()
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = opLock.then(fn, fn)
  // Make sure a rejected operation never poisons the chain for the next one.
  opLock = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

export function startTgws(): Promise<void> {
  return withLock(() => startTgwsImpl())
}
export function stopTgws(): Promise<void> {
  return withLock(() => stopTgwsImpl())
}

async function startTgwsImpl(): Promise<void> {
  if (child) {
    log('warn', 'startTgws ignored: already running')
    return
  }

  const cfg0 = await getAppConfig()
  if (!cfg0.tgws) throw new Error('tgws config missing')

  // A stale `binaryPath` from an older install must never shadow the binary
  // that actually ships with this build. Only honour an override when the
  // file really exists.
  const configuredBin = cfg0.tgws.binaryPath?.trim()
  const bin = configuredBin && existsSync(configuredBin) ? configuredBin : tgwsBinaryPath()
  if (!existsSync(bin)) {
    setStatus({ state: 'error', lastError: `TgWsProxy binary not found: ${bin}` })
    log('error', `binary missing: ${bin}`)
    throw new Error(`TgWsProxy binary not found: ${bin}`)
  }

  setStatus({ state: 'starting', startedAt: Date.now(), lastError: undefined })
  log('info', '═══ TG WS PROXY STARTUP ═══')

  try {
    // 1) Secret validation/regeneration ------------------------------------
    const secret = await ensureSecret(cfg0.tgws.secret)
    log('info', `secret OK (len=${secret.length}, prefix=${secret.slice(0, 8)}…)`)

    // Reload config in case secret was regenerated.
    const cfg = await getAppConfig()
    const t = cfg.tgws!

    // 2) DC IP defaults ----------------------------------------------------
    const dcIp = t.dcIp && t.dcIp.length > 0 ? t.dcIp : [...DEFAULT_DC_IPS]
    log('info', `dc ip list: ${dcIp.join(', ')}`)

    // 3) Port pre-check (kill stale instance if needed)
    await ensurePortFree(t.host, t.port)

    // 4) Cold-boot network sanity check — fire & forget. Even if upstream
    if (isColdBoot()) {
      void waitForNetwork(dcIpsToTargets(dcIp))
        .then(() => log('info', 'upstream DC reachable'))
        .catch(() =>
          log('warn', 'upstream DC sanity check timed out — proxy still serving locally')
        )
    }

    // 5) Spawn binary ------------------------------------------------------
    const args: string[] = ['--host', t.host, '--port', String(t.port), '--secret', secret]
    if (supportsLogFile(bin)) {
      args.push('--log-file', tgwsLogPath(), '--log-max-mb', '5', '--log-backups', '2')
    } else {
      log('info', 'binary does not support --log-file, using stdout only')
    }
    for (const d of dcIp) args.push('--dc-ip', d)
    if (t.bufKb) args.push('--buf-kb', String(t.bufKb))
    if (t.poolSize) args.push('--pool-size', String(t.poolSize))
    if (t.verbose) args.push('-v')
    if (t.cfproxy === false) args.push('--no-cfproxy')
    if (t.cfproxyUserDomain) args.push('--cfproxy-domain', t.cfproxyUserDomain)
    if (t.fakeTlsDomain) args.push('--fake-tls-domain', t.fakeTlsDomain)

    // Cold start of the PyInstaller binary can take several seconds on a busy
    // machine (antivirus scan, first-run unpacking). One failed port wait is
    // retried once with a fresh process before surfacing an error.
    let lastStderr = ''
    let started = false
    for (let attempt = 1; attempt <= 2 && !started; attempt++) {
      log('info', `spawning (attempt ${attempt}): ${bin} ${args.join(' ')}`)
      const proc = spawn(bin, args, { windowsHide: true, cwd: dirname(bin) })
      child = proc

      proc.stdout?.on('data', (buf) => log('info', buf.toString().trimEnd()))
      proc.stderr?.on('data', (buf) => {
        const text = buf.toString().trimEnd()
        const line = text.split(/\r?\n/).filter(Boolean).pop()
        if (line) lastStderr = line
        log('warn', text)
      })
      proc.on('error', (err) => {
        log('error', `child error: ${err.message}`)
        setStatus({ state: 'error', lastError: err.message, pid: undefined })
        if (child === proc) child = null
      })
      proc.on('exit', (code, signal) => {
        log('info', `exited code=${code} signal=${signal ?? 'none'}`)
        // Any exit that happens while the user explicitly asked us to stop is
        // a clean stop, regardless of the OS-level exit code (`taskkill /F`
        // returns code=1, not signal=SIGTERM, on Windows).
        const wasGraceful = stopRequested || code === 0 || signal === 'SIGTERM'
        if (child === proc) child = null
        setStatus({
          state: wasGraceful ? 'stopped' : 'error',
          pid: undefined,
          lastError: wasGraceful ? undefined : code != null ? `exited with code ${code}` : undefined
        })
      })

      // Verify the process didn't immediately die and that it actually opened
      // the listening socket. Marking the UI "running" before this check was
      // the reason a failed launch could look healthy while Telegram had
      // nothing to connect to.
      await new Promise((r) => setTimeout(r, 200))
      if (proc.exitCode != null) {
        log('warn', `attempt ${attempt}: process exited before opening the port`)
        continue
      }
      if (await waitForProxyPort(t.host, t.port)) {
        started = true
        break
      }
      log('warn', `attempt ${attempt}: port ${t.port} did not open, restarting the binary`)
      try {
        proc.kill('SIGKILL')
      } catch {
        /* noop */
      }
      if (child === proc) child = null
      await new Promise((r) => setTimeout(r, 400))
    }

    if (!started) {
      const tail = readLogTail() || lastStderr
      throw new Error(
        tail
          ? `TgWsProxy не открыл порт ${t.host}:${t.port}. ${tail}`
          : `TgWsProxy не открыл порт ${t.host}:${t.port}. Проверьте антивирус и повторите запуск.`
      )
    }
    if (!child) {
      throw new Error('TgWsProxy завершился сразу после запуска')
    }

    setStatus({ state: 'running', pid: child.pid })
    log('info', `✓ running (pid=${child.pid}) — secret persists across restarts`)

    const current = await getAppConfig()
    if (current.tgws && current.tgws.enabled !== true) {
      await patchAppConfig({ tgws: { ...current.tgws, enabled: true } })
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log('error', `startup failed: ${msg}`)
    setStatus({ state: 'error', lastError: msg, pid: undefined })
    if (child) {
      try {
        child.kill('SIGKILL')
      } catch {
        /* noop */
      }
      child = null
    }
    throw e
  }
}

async function stopTgwsImpl(): Promise<void> {
  if (!child) {
    setStatus({ state: 'stopped', pid: undefined, lastError: undefined })
    return
  }
  stopRequested = true
  setStatus({ state: 'stopping', lastError: undefined })
  log('info', 'stopping TG WS Proxy…')
  const proc = child
  const pid = proc.pid

  try {
    if (process.platform === 'win32' && pid) {
      await new Promise<void>((resolve) => {
        const p = spawn('taskkill.exe', ['/F', '/T', '/PID', String(pid)], { windowsHide: true })
        p.on('exit', () => resolve())
        p.on('error', () => resolve())
      })
    } else {
      proc.kill('SIGTERM')
    }
  } catch (e) {
    log('warn', `kill failed: ${e}`)
  }

  // Wait for the process to actually exit. `taskkill /F /T` is synchronous on
  // the OS side — by the time the spawn above returns, the process tree is
  // already gone and the 'exit' event is queued; a tight 500 ms cap is plenty.
  await Promise.race([
    new Promise<void>((resolve) => proc.once('exit', () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 500))
  ])

  if (process.platform !== 'win32' && proc.exitCode == null && !proc.killed) {
    log('warn', 'graceful stop timed out, sending SIGKILL')
    try {
      proc.kill('SIGKILL')
    } catch {
      /* noop */
    }
  }

  // Ensure UI status reflects reality even if the exit event was swallowed
  // (e.g. the process was already reaped by taskkill before node noticed).
  child = null
  setStatus({ state: 'stopped', pid: undefined, lastError: undefined })
  stopRequested = false
}

export async function restartTgws(): Promise<void> {
  log('info', 'restart requested')
  await stopTgws()
  // Small delay to let the OS release the port.
  await new Promise((r) => setTimeout(r, 250))
  await startTgws()
}

export async function getTgwsLink(): Promise<string> {
  const cfg = await getAppConfig()
  const t = cfg.tgws
  if (!t) return ''
  const secret = isValidSecret(t.secret) ? t.secret : await ensureSecret(t.secret)

  // MTProto proxy secrets use a two-byte mode prefix. TgWsProxy always runs
  // in padded/random-padding mode, so Telegram expects `dd` + the 32-hex
  // secret. Without this prefix the link looks valid but the handshake dies.
  const linkSecret = /^(dd|ee)/i.test(secret) ? secret : `dd${secret}`
  const host = dialHost(t.host)

  return `tg://proxy?server=${encodeURIComponent(host)}&port=${t.port}&secret=${encodeURIComponent(linkSecret)}`
}
