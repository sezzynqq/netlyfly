import { connect } from 'node:net'
import { generateKeyPairSync } from 'node:crypto'

/**
 * Cloudflare WARP edge scanner and free-profile generator.
 *
 * The scanner measures TCP reachability to the Cloudflare edge (port 443)
 * because the WARP WireGuard service itself is UDP-only and cannot be probed
 * without performing a full handshake. The measured host is then combined with
 * the WireGuard port from the current profile (or 2408 by default), which is
 * exactly what all known WARP endpoint scanners do in practice.
 */

const SCAN_TIMEOUT_MS = 1100
const SCAN_CONCURRENCY = 10
const PROBE_PORT = 443
const DEFAULT_WARP_PORT = 2408

const ENDPOINT_RANGES: string[] = [
  '162.159.192',
  '162.159.193',
  '162.159.195',
  '162.159.204',
  '188.114.96',
  '188.114.97',
  '188.114.98',
  '188.114.99',
  '8.6.112'
]

const ENDPOINT_HOSTS: string[] = ENDPOINT_RANGES.flatMap((prefix) =>
  Array.from({ length: 8 }, (_, index) => `${prefix}.${index + 1}`)
)

export interface EndpointCandidate {
  host: string
  port: number
}

export interface EndpointProbe extends WarpEndpointResult {
  candidates: EndpointCandidate[]
}

function probeTcp(host: string, port: number, timeoutMs = SCAN_TIMEOUT_MS): Promise<number | null> {
  return new Promise((resolve) => {
    const startedAt = performance.now()
    let settled = false
    const socket = connect({ host, port })
    const finish = (latency: number | null): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(latency)
    }
    socket.setTimeout(timeoutMs, () => finish(null))
    socket.once('connect', () => finish(Math.max(1, Math.round(performance.now() - startedAt))))
    socket.once('error', () => finish(null))
    socket.once('close', () => finish(null))
  })
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const output = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      output[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return output
}

function uniqueHosts(hosts: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const host of hosts) {
    const value = host.trim().toLowerCase()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

export async function scanCloudflareEndpoints(
  current?: EndpointCandidate,
  extraHosts: string[] = []
): Promise<WarpScanReport> {
  const port =
    current?.port && Number.isFinite(current.port) && current.port > 0
      ? current.port
      : DEFAULT_WARP_PORT
  const hosts = uniqueHosts([
    ...(current?.host ? [current.host] : []),
    ...extraHosts,
    ...ENDPOINT_HOSTS
  ])

  const checked = await mapLimit(hosts, SCAN_CONCURRENCY, async (host) => {
    const latency = await probeTcp(host, PROBE_PORT)
    return {
      host,
      port,
      latencyMs: latency,
      reachable: latency !== null,
      source: current?.host?.toLowerCase() === host ? ('profile' as const) : ('cloudflare' as const)
    } satisfies WarpEndpointResult
  })

  const reachable = checked
    .filter((item) => item.reachable)
    .sort((a, b) => (a.latencyMs ?? Number.MAX_SAFE_INTEGER) - (b.latencyMs ?? Number.MAX_SAFE_INTEGER))

  const currentResult = current?.host
    ? checked.find((item) => item.host === current.host.toLowerCase())
    : undefined

  return {
    checkedAt: Date.now(),
    tested: checked.length,
    alive: reachable.length,
    current: currentResult,
    currentReachable: currentResult?.reachable ?? false,
    best: reachable[0],
    results: checked
  }
}

/**
 * Single-endpoint health probe used by the ping card and the automatic
 * endpoint watchdog. Returns latency in ms when the edge answers, otherwise
 * `reachable: false` with `latencyMs: null`.
 */
export async function probeWarpEndpoint(
  host: string,
  port?: number
): Promise<WarpEndpointResult> {
  const cleanHost = String(host ?? '').trim()
  const cleanPort =
    port && Number.isInteger(port) && port > 0 && port <= 65535 ? port : DEFAULT_WARP_PORT
  const latency = cleanHost ? await probeTcp(cleanHost, PROBE_PORT) : null
  return {
    host: cleanHost,
    port: cleanPort,
    latencyMs: latency,
    reachable: latency !== null,
    source: 'profile'
  }
}

export interface GeneratedWarpProfile {
  sourceName: string
  importedAt: number
  privateKey: string
  address: string[]
  dns: string[]
  mtu: number
  peerPublicKey: string
  peerPresharedKey?: string
  endpointHost: string
  endpointPort: number
  reserved: number[]
  allowedIps: string[]
  persistentKeepalive: number
  warnings: string[]
}

interface CloudflareRegisterResponse {
  id?: string
  token?: string
  config?: {
    client_id?: string
    interface?: {
      addresses?: {
        v4?: string
        v6?: string
      }
    }
    peers?: Array<{
      public_key?: string
      endpoint?: {
        host?: string
      }
    }>
  }
  account?: { license?: string }
  error?: string
}

/**
 * Cloudflare wraps every successful response in `{ result: … }` and every
 * failure in `{ success: false, errors: [{ message }] }`. Older revisions of
 * the client API returned the registration object at the top level, so the
 * parser has to accept both shapes.
 */
interface CloudflareEnvelope extends CloudflareRegisterResponse {
  success?: boolean
  errors?: Array<{ code?: number; message?: string }>
  result?: CloudflareRegisterResponse
}

function parseEndpoint(value: string | undefined): { host: string; port: number } {
  const raw = (value ?? '').trim()
  if (!raw) return { host: 'engage.cloudflareclient.com', port: DEFAULT_WARP_PORT }
  const bracket = raw.match(/^\[([^\]]+)\]:(\d+)$/)
  if (bracket) return { host: bracket[1], port: Number(bracket[2]) }
  const colon = raw.lastIndexOf(':')
  if (colon > 0) {
    const port = Number(raw.slice(colon + 1))
    if (Number.isInteger(port) && port > 0 && port <= 65535) {
      return { host: raw.slice(0, colon), port }
    }
  }
  return { host: raw, port: DEFAULT_WARP_PORT }
}

function generateWireGuardKeyPair(): { privateKey: string; publicKey: string } {
  const pair = generateKeyPairSync('x25519')
  const priv = pair.privateKey.export({ format: 'der', type: 'pkcs8' })
  const pub = pair.publicKey.export({ format: 'der', type: 'spki' })
  return {
    privateKey: priv.subarray(priv.length - 32).toString('base64'),
    publicKey: pub.subarray(pub.length - 32).toString('base64')
  }
}

/**
 * Cloudflare has changed the client API path several times. A fresh install
 * can land on a version that is already retired, which surfaced in the UI as
 * "Cloudflare не вернул идентификатор устройства". We therefore try the
 * known live bases in order instead of hard-coding a single one.
 */
const API_BASES = [
  'https://api.cloudflareclient.com/v0i1909051800',
  'https://api.cloudflareclient.com/v0a2158',
  'https://api.cloudflareclient.com/v0a1922',
  'https://zero-trust-client.cloudflareclient.com/v0i1909051800'
] as const

async function cloudflareRequest(
  base: string,
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  token?: string
): Promise<CloudflareRegisterResponse> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'okhttp/3.12.1',
        'CF-Client-Version': 'a-6.30-3596',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const text = await response.text()
    let parsed: CloudflareEnvelope = {}
    try {
      parsed = text ? (JSON.parse(text) as CloudflareEnvelope) : {}
    } catch {
      /* non-JSON body handled below */
    }

    const apiError =
      parsed.errors?.find((entry) => typeof entry?.message === 'string')?.message ??
      parsed.error
    if (!response.ok || parsed.success === false) {
      const detail =
        apiError ||
        text
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180)
      throw new Error(
        detail
          ? `Cloudflare API ${response.status}: ${detail}`
          : `Cloudflare API вернул ${response.status}`
      )
    }

    // Newer revisions wrap the payload in `result`; keep accepting the old
    // flat shape so the generator works on both API generations.
    return parsed.result ?? parsed
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new Error('Cloudflare API не ответил за 15 секунд')
    }
    throw e
  } finally {
    clearTimeout(timeout)
  }
}

interface ParsedRegistration {
  deviceId: string
  token: string
  payload: CloudflareRegisterResponse
  base: string
}

/**
 * Registers a free WARP device. Tries every known API base and accepts both
 * the flat and the `{ result: … }` response shapes. A response without an
 * `id` but with a usable `config` is accepted too: the device id is only
 * needed for the follow-up PATCH, not for the tunnel itself.
 */
async function registerWarpDevice(body: Record<string, unknown>): Promise<ParsedRegistration> {
  const errors: string[] = []
  for (const base of API_BASES) {
    try {
      const payload = await cloudflareRequest(base, '/reg', 'POST', body)
      const deviceId = String(payload.id ?? payload.config?.client_id ?? '').trim()
      const token = String(payload.token ?? '').trim()
      const config = payload.config
      if (!token && !config) {
        errors.push(`${base}: пустой ответ регистрации`)
        continue
      }
      return { deviceId, token, payload, base }
    } catch (e) {
      errors.push(`${base}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  throw new Error(
    `Cloudflare не принял регистрацию. ${errors.slice(-1)[0] ?? 'Сервис недоступен.'}`
  )
}

/**
 * Creates a free WARP registration through the official Cloudflare client API
 * and converts it into the same credential shape Netlyfly uses for imported
 * .conf files.
 */
export async function generateCloudflareWarpProfile(): Promise<GeneratedWarpProfile> {
  const keys = generateWireGuardKeyPair()
  const body = {
    key: keys.publicKey,
    install_id: '',
    fcm_token: '',
    tos: new Date().toISOString(),
    model: 'PC',
    type: 'Windows',
    locale: 'en_US',
    warp_enabled: true
  }

  const registration = await registerWarpDevice(body)
  const deviceId = registration.deviceId
  const token = registration.token

  let config = registration.payload
  if (deviceId && token) {
    try {
      config = await cloudflareRequest(registration.base, `/reg/${deviceId}`, 'PATCH', {
        warp_enabled: true
      }, token)
    } catch {
      // Some API revisions return the usable peer config already in the
      // registration response. Keep it instead of failing the whole flow.
      config = registration.payload
    }
  }

  const configBody = config.config ?? registration.payload.config
  const peer = configBody?.peers?.[0]
  const iface = configBody?.interface
  const peerPublicKey = (peer?.public_key ?? '').trim()
  if (!peerPublicKey) {
    throw new Error(
      'Cloudflare вернул профиль без публичного ключа сервера. Попробуйте создать конфигурацию вручную на warp-generation.github.io и импортировать её.'
    )
  }

  const v4 = (iface?.addresses?.v4 ?? '').trim()
  if (!v4) {
    throw new Error(
      'Cloudflare не вернул адрес интерфейса WARP. Создайте конфигурацию вручную на warp-generation.github.io и импортируйте .conf-файл.'
    )
  }

  const { host, port } = parseEndpoint(peer?.endpoint?.host)
  const clientId = (configBody?.client_id ?? registration.payload.config?.client_id ?? '').trim()
  let reserved: number[] = []
  if (clientId) {
    try {
      reserved = Array.from(Buffer.from(clientId, 'base64')).slice(0, 3)
      if (reserved.some((byte) => !Number.isInteger(byte))) reserved = []
    } catch {
      reserved = []
    }
  }

  const warnings: string[] = []

  // The Cloudflare API returns bare addresses (`172.16.0.2`), while the
  // WireGuard core expects CIDR notation. Add the host mask when missing.
  const withHostMask = (value: string, bits: number): string =>
    value.includes('/') ? value : `${value}/${bits}`

  return {
    sourceName: 'Netlyfly WARP.conf',
    importedAt: Date.now(),
    privateKey: keys.privateKey,
    address: [withHostMask(v4, 32)],
    dns: ['1.1.1.1', '1.0.0.1'],
    mtu: 1280,
    peerPublicKey,
    endpointHost: host,
    endpointPort: port,
    reserved,
    allowedIps: ['0.0.0.0/0'],
    persistentKeepalive: 25,
    warnings
  }
}

export function cloudflareCandidateHosts(): string[] {
  return ENDPOINT_HOSTS
}
