import { spawn, spawnSync, execFile, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import path from 'node:path'
import { BrowserWindow, app, dialog } from 'electron'
import { getAppConfig, patchAppConfig } from '../config'
import {
  warpBinaryPath,
  warpConfigPath,
  warpCoreDir,
  warpRuntimeDir,
  warpWintunPath
} from '../utils/dirs'
import {
  generateCloudflareWarpProfile,
  probeWarpEndpoint,
  scanCloudflareEndpoints
} from './warp-endpoints'
import { WARP_AWG_PARAMS, isIpv4 } from './warp-awg'

// ---- public result shapes --------------------------------------------------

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

// ---- module state ----------------------------------------------------------

let child: ChildProcess | null = null
let status: CoreStatus = { state: 'stopped' }
let stopRequested = false

const MAX_ADDRESSES = 500
const MAX_APPS = 200
const MAX_PROCESSES = 200

const START_TIMEOUT_MS = 8000

// ---- broadcasting ----------------------------------------------------------

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args)
  }
}

function log(type: ControllerLog['type'], payload: string): void {
  broadcast('log', {
    time: Date.now(),
    type,
    source: 'warp',
    payload
  } satisfies ControllerLog)
}

function setStatus(next: Partial<CoreStatus>): void {
  status = { ...status, ...next }
  broadcast('warp:status', status)
}

export function getWarpStatus(): CoreStatus {
  return status
}

// ---- helpers ---------------------------------------------------------------

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
}

/**
 * WireGuard exports use standard base64, but some Amnezia builds emit URL-safe
 * base64 without padding and a few tools use hex. Normalise all of them to the
 * canonical padded base64 expected by sing-box.
 */
function normalizeBase64Key(value: string | undefined): string | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex').toString('base64')
  }
  const normalized = raw.replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  try {
    const decoded = Buffer.from(padded, 'base64')
    return decoded.length === 32 ? decoded.toString('base64') : null
  } catch {
    return null
  }
}

function hasUsableKey(value: string | undefined): value is string {
  return normalizeBase64Key(value) !== null
}

function normalizeMtu(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return 1280
  return Math.min(1500, Math.max(576, Math.round(value)))
}

function normalizeKeepalive(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 25
  return Math.min(65535, Math.max(0, Math.round(value)))
}

function hasAwgParams(awg: WarpAwgConfig | undefined): awg is WarpAwgConfig {
  return !!awg && Object.keys(awg).length > 0
}

const AWG_JSON_KEYS: Record<keyof WarpAwgConfig, string> = {
  jc: 'jc',
  jmin: 'jmin',
  jmax: 'jmax',
  s1: 's1',
  s2: 's2',
  s3: 's3',
  s4: 's4',
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  h4: 'h4',
  i1: 'i1',
  i2: 'i2',
  i3: 'i3',
  i4: 'i4',
  i5: 'i5',
  headerProtectionKey: 'header_protection_key',
  contentPaddingAddition: 'content_padding_addition',
  rekeyAfterTime: 'rekey_after_time',
  rekeyTimeout: 'rekey_timeout',
  rejectAfterTime: 'reject_after_time',
  keepaliveTimeout: 'keepalive_timeout',
  maxHandshakeAttempts: 'max_handshake_attempts',
  randomTrailers: 'random_trailers',
  disableCookies: 'disable_cookies'
}

function awgJsonOptions(awg: WarpAwgConfig): Record<string, unknown> {
  const options: Record<string, unknown> = {}
  for (const key of Object.keys(AWG_JSON_KEYS) as (keyof WarpAwgConfig)[]) {
    const value = awg[key]
    if (value === undefined) continue
    if (typeof value === 'string' && !value.trim()) continue
    options[AWG_JSON_KEYS[key]] = value
  }
  return options
}

function splitConfigList(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter(Boolean)
}

function normalizeCidr(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  const slash = value.lastIndexOf('/')
  if (slash === -1) {
    const family = isIP(value)
    if (!family) return null
    return `${value}/${family === 4 ? 32 : 128}`
  }
  const address = value.slice(0, slash).trim()
  const prefix = value.slice(slash + 1).trim()
  const family = isIP(address)
  if (!family) return null
  const max = family === 4 ? 32 : 128
  if (!/^\d+$/.test(prefix)) return null
  const bits = Number(prefix)
  if (!Number.isInteger(bits) || bits < 0 || bits > max) return null
  return `${address}/${bits}`
}

function normalizeDomain(raw: string): string | null {
  let value = raw.trim().toLowerCase()
  if (!value) return null
  if (value.startsWith('*.')) value = value.slice(2)
  if (value.startsWith('.')) value = value.slice(1)
  if (value.endsWith('.')) value = value.slice(0, -1)
  const ascii = domainToASCII(value)
  if (!ascii) return null
  if (ascii.length > 253) return null
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
  if (!new RegExp(`^(?:${label})(?:\\.(?:${label}))*$`).test(ascii)) return null
  return ascii
}

function parseEndpoint(value: string): { host: string; port: number } {
  const raw = value.trim()
  if (!raw) throw new Error('Endpoint не указан')
  if (raw.startsWith('[')) {
    const close = raw.indexOf(']')
    if (close === -1) throw new Error(`Некорректный Endpoint: ${raw}`)
    const host = raw.slice(1, close)
    const rest = raw.slice(close + 1)
    if (!rest.startsWith(':')) throw new Error(`Endpoint без порта: ${raw}`)
    const port = Number(rest.slice(1))
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Некорректный порт Endpoint: ${raw}`)
    }
    return { host, port }
  }
  const colon = raw.lastIndexOf(':')
  if (colon <= 0) throw new Error(`Endpoint без порта: ${raw}`)
  const host = raw.slice(0, colon).trim()
  const port = Number(raw.slice(colon + 1))
  if (!host) throw new Error(`Некорректный Endpoint: ${raw}`)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Некорректный порт Endpoint: ${raw}`)
  }
  return { host, port }
}

// ---- .conf parser ----------------------------------------------------------

type IniSections = Record<string, Record<string, string[]>>

function normalizeIniKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

// Amnezia exports sometimes put comments after quoted values. Strip comments
// only outside single/double quotes so base64 and I1-I5 payloads stay intact.
function stripInlineComment(line: string): string {
  let quote: '"' | "'" | null = null
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (quote) {
      if (char === '\\') {
        index++
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '#' || char === ';') {
      return line.slice(0, index)
    }
  }
  return line
}

function unquoteValue(raw: string): string {
  let value = raw.trim()
  if (value.length >= 2) {
    const quote = value[0]
    if ((quote === '"' || quote === "'") && value[value.length - 1] === quote) {
      value = value.slice(1, -1)
      value = value.replace(quote === '"' ? /\\(["\\])/g : /\\(['\\])/g, '$1')
    }
  }
  return value.trim()
}

function parseIni(text: string): IniSections {
  const sections: IniSections = {}
  let current = ''
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = stripInlineComment(rawLine).trim()
    if (!line) continue
    const section = line.match(/^\[([^\]]+)\]/)
    if (section) {
      current = normalizeIniKey(section[1])
      if (!sections[current]) sections[current] = {}
      continue
    }
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = normalizeIniKey(line.slice(0, eq))
    const value = unquoteValue(line.slice(eq + 1))
    if (!key) continue
    const sectionData = (sections[current] ??= {})
    ;(sectionData[key] ??= []).push(value)
  }
  return sections
}

function jsonRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function jsonSection(value: unknown): Record<string, string[]> | null {
  const record = jsonRecord(value)
  if (!record) return null
  const section: Record<string, string[]> = {}
  for (const [rawKey, rawValue] of Object.entries(record)) {
    const key = normalizeIniKey(rawKey)
    if (!key) continue
    const values = Array.isArray(rawValue) ? rawValue : [rawValue]
    for (const item of values) {
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
        ;(section[key] ??= []).push(unquoteValue(String(item)))
      }
    }
  }
  return Object.keys(section).length > 0 ? section : null
}

/**
 * Accept both a normal .conf and the JSON wrapper some Amnezia exports use:
 * { "config": "[Interface]..." } or { "Interface": {...}, "Peer": {...} }.
 */
function parseConfSections(text: string): IniSections {
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const root = jsonRecord(parsed)
      if (root) {
        const lowered = new Map<string, unknown>()
        for (const [key, value] of Object.entries(root)) {
          lowered.set(normalizeIniKey(key), value)
        }
        for (const wrapperKey of [
          'config',
          'conf',
          'wireguard',
          'wireguardconfig',
          'awg',
          'amneziawg'
        ]) {
          const wrapped = lowered.get(wrapperKey)
          if (typeof wrapped === 'string' && wrapped.includes('[Interface]')) {
            return parseIni(wrapped)
          }
          const wrappedRecord = jsonRecord(wrapped)
          if (wrappedRecord && (wrappedRecord.Interface || wrappedRecord.interface)) {
            const iface = jsonSection(wrappedRecord.Interface ?? wrappedRecord.interface)
            const peerRaw = wrappedRecord.Peer ?? wrappedRecord.peer
            const peer = jsonSection(Array.isArray(peerRaw) ? peerRaw[0] : peerRaw)
            if (iface) return { interface: iface, peer: peer ?? {} }
          }
        }
        const iface = jsonSection(lowered.get('interface'))
        const peerRaw = lowered.get('peer')
        const peer = jsonSection(Array.isArray(peerRaw) ? peerRaw[0] : peerRaw)
        if (iface) return { interface: iface, peer: peer ?? {} }
      }
    } catch {
      /* fall through to the INI parser for a clearer error message */
    }
  }
  return parseIni(text)
}

export interface ParsedWarpConf {
  privateKey: string
  address: string[]
  dns: string[]
  mtu: number
  peerPublicKey: string
  peerPresharedKey?: string
  endpointHost: string
  endpointPort: number
  reserved?: number[]
  allowedIps: string[]
  persistentKeepalive: number
  awg?: WarpAwgConfig
  warnings: string[]
}

function parseAwgParams(
  iface: Record<string, string[]>,
  first: (map: Record<string, string[]>, key: string) => string | undefined,
  warnings: string[]
): WarpAwgConfig | undefined {
  const result: WarpAwgConfig = {}
  const numberKeys = ['jc', 'jmin', 'jmax', 's1', 's2', 's3', 's4'] as const
  for (const key of numberKeys) {
    const raw = first(iface, key)
    if (raw === undefined) continue
    const value = Number(raw)
    if (!Number.isInteger(value) || value < 0) {
      warnings.push(`Параметр AmneziaWG ${key} имеет неверное значение и был пропущен.`)
      continue
    }
    result[key] = value
  }

  for (const key of ['h1', 'h2', 'h3', 'h4', 'i1', 'i2', 'i3', 'i4', 'i5'] as const) {
    const raw = first(iface, key)
    if (raw !== undefined) result[key] = raw
  }

  const headerKey = first(iface, 'headerprotectionkey')
  if (headerKey !== undefined) {
    const normalized = normalizeBase64Key(headerKey)
    if (normalized) result.headerProtectionKey = normalized
    else warnings.push('HeaderProtectionKey имеет неверный формат и был пропущен.')
  }

  for (const key of [
    'contentpaddingaddition',
    'rekeyaftertime',
    'rekeytimeout',
    'rejectaftertime',
    'keepalivetimeout',
    'maxhandshakeattempts'
  ] as const) {
    const raw = first(iface, key)
    if (raw === undefined) continue
    const normalized = raw.replace(/\s*-\s*/g, '-')
    if (!/^\d+(?:-\d+)?$/.test(normalized)) {
      warnings.push(`Параметр AmneziaWG ${key} имеет неверный формат и был пропущен.`)
      continue
    }
    const mapped =
      key === 'contentpaddingaddition'
        ? 'contentPaddingAddition'
        : key === 'rekeyaftertime'
          ? 'rekeyAfterTime'
          : key === 'rekeytimeout'
            ? 'rekeyTimeout'
            : key === 'rejectaftertime'
              ? 'rejectAfterTime'
              : key === 'keepalivetimeout'
                ? 'keepaliveTimeout'
                : 'maxHandshakeAttempts'
    result[mapped] = normalized
  }

  const parseBoolean = (raw: string): boolean | null => {
    if (/^(1|true|yes|on)$/i.test(raw)) return true
    if (/^(0|false|no|off)$/i.test(raw)) return false
    return null
  }

  for (const key of ['randomtrailers', 'disablecookies'] as const) {
    const raw = first(iface, key)
    if (raw === undefined) continue
    const value = parseBoolean(raw)
    if (value === null) {
      warnings.push(`Параметр AmneziaWG ${key} имеет неверное значение и был пропущен.`)
      continue
    }
    if (key === 'randomtrailers') result.randomTrailers = value
    else result.disableCookies = value
  }

  return Object.keys(result).length > 0 ? result : undefined
}

export function parseWarpConf(text: string): ParsedWarpConf {
  const ini = parseConfSections(text)
  const iface = ini['interface'] ?? {}
  const peer = ini['peer'] ?? {}

  const first = (map: Record<string, string[]>, key: string): string | undefined =>
    map[key]?.[0]?.trim() || undefined

  const warnings: string[] = []

  const privateKey = normalizeBase64Key(first(iface, 'privatekey')) ?? ''
  if (!hasUsableKey(privateKey)) {
    throw new Error('В конфигурации нет корректного PrivateKey (32 байта, base64)')
  }

  const rawAddress = (iface['address'] ?? []).flatMap(splitConfigList)
  const address = Array.from(new Set(rawAddress.map(normalizeCidr).filter((v): v is string => !!v)))
  if (address.length === 0) {
    throw new Error('В конфигурации нет корректного Address (например 172.16.0.2/32)')
  }

  const dns = (iface['dns'] ?? []).flatMap(splitConfigList).filter((v) => isIP(v) !== 0)
  const mtu = normalizeMtu(Number(first(iface, 'mtu') ?? '1280'))

  const peerPublicKey = normalizeBase64Key(first(peer, 'publickey')) ?? ''
  if (!hasUsableKey(peerPublicKey)) {
    throw new Error('В конфигурации нет корректного PublicKey сервера (32 байта, base64)')
  }
  const presharedRaw = first(peer, 'presharedkey')
  const peerPresharedKey = presharedRaw
    ? (normalizeBase64Key(presharedRaw) ?? undefined)
    : undefined
  if (presharedRaw && !peerPresharedKey) {
    throw new Error('PresharedKey в конфигурации некорректен')
  }

  const endpoint = parseEndpoint(first(peer, 'endpoint') ?? '')
  const rawAllowed = (peer['allowedips'] ?? []).flatMap(splitConfigList)
  const allowedIps = Array.from(
    new Set(rawAllowed.map(normalizeCidr).filter((v): v is string => !!v))
  )

  let reserved: number[] | undefined
  const reservedRaw = first(peer, 'reserved')
  if (reservedRaw) {
    const parts = reservedRaw.split(',').map((v) => Number(v.trim()))
    if (parts.length === 3 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
      reserved = parts
    } else {
      warnings.push('Поле Reserved имеет неверный формат и было пропущено.')
    }
  }

  const keepaliveRaw = first(peer, 'persistentkeepalive')
  let persistentKeepalive = 25
  if (keepaliveRaw !== undefined) {
    const value = Number(keepaliveRaw)
    if (Number.isInteger(value) && value >= 0 && value <= 65535) {
      persistentKeepalive = value
    } else {
      warnings.push('Поле PersistentKeepalive имеет неверный формат и было пропущено.')
    }
  }

  const awg = parseAwgParams(iface, first, warnings)

  // IPv6 is intentionally dropped: mixed IPv4/IPv6 WARP profiles spend a long
  // time in the handshake on Windows and then fall back anyway.
  const addressV4 = address.filter(isIpv4)
  const dnsV4 = dns.filter(isIpv4)
  const allowedV4 = allowedIps.filter(isIpv4)

  return {
    privateKey,
    address: addressV4,
    dns: dnsV4.length ? dnsV4 : ['1.1.1.1', '1.0.0.1'],
    mtu,
    peerPublicKey,
    peerPresharedKey,
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    reserved,
    allowedIps: allowedV4.length ? allowedV4 : ['0.0.0.0/0'],
    persistentKeepalive,
    awg,
    warnings
  }
}

// ---- split-tunnel normalisation -------------------------------------------

function normalizeProcessName(raw: string): string | null {
  let value = raw.trim()
  if (!value) return null
  value = value.replace(/^.*[\\/]/, '')
  if (!value) return null
  if (!/\.exe$/i.test(value)) value += '.exe'
  if (value.length > 260) return null
  return value
}

export function normalizeWarpSplit(input: {
  mode?: string
  addresses?: string[]
  apps?: string[]
  processes?: string[]
}): WarpSplitSettings {
  const mode: WarpMode = input.mode === 'include' || input.mode === 'exclude' ? input.mode : 'all'

  const addresses: string[] = []
  const seenAddresses = new Set<string>()
  for (const raw of input.addresses ?? []) {
    const value = String(raw ?? '').trim()
    if (!value || value.startsWith('#') || value.startsWith('//')) continue
    const cidr = normalizeCidr(value)
    const domain = cidr ? null : normalizeDomain(value)
    const normalized = cidr ?? domain
    if (!normalized) throw new Error(`Некорректный адрес или домен: ${value}`)
    const key = normalized.toLowerCase()
    if (seenAddresses.has(key)) continue
    seenAddresses.add(key)
    addresses.push(normalized)
  }
  if (addresses.length > MAX_ADDRESSES) {
    throw new Error(`Слишком много адресов (максимум ${MAX_ADDRESSES})`)
  }

  const apps: string[] = []
  const seenApps = new Set<string>()
  for (const raw of input.apps ?? []) {
    const value = String(raw ?? '').trim()
    if (!value) continue
    if (!path.win32.isAbsolute(value) || !/\.exe$/i.test(value)) {
      throw new Error(`Нужен полный путь к .exe: ${value}`)
    }
    const normalized = path.win32.normalize(value)
    const key = normalized.toLowerCase()
    if (seenApps.has(key)) continue
    seenApps.add(key)
    apps.push(normalized)
  }
  if (apps.length > MAX_APPS) {
    throw new Error(`Слишком много программ (максимум ${MAX_APPS})`)
  }

  const processes: string[] = []
  const seenProcesses = new Set<string>()
  for (const raw of input.processes ?? []) {
    const normalized = normalizeProcessName(String(raw ?? ''))
    if (!normalized) {
      if (String(raw ?? '').trim()) {
        throw new Error(`Некорректное имя процесса: ${String(raw).trim()}`)
      }
      continue
    }
    const key = normalized.toLowerCase()
    if (seenProcesses.has(key)) continue
    seenProcesses.add(key)
    processes.push(normalized)
  }
  if (processes.length > MAX_PROCESSES) {
    throw new Error(`Слишком много процессов (максимум ${MAX_PROCESSES})`)
  }

  return { mode, addresses, apps, processes }
}

// ---- sing-box config generation -------------------------------------------

async function resolveEndpoint(host: string): Promise<string> {
  if (isIP(host)) return host
  try {
    const ipv4 = await lookup(host, { family: 4 })
    if (ipv4.address) return ipv4.address
  } catch {
    /* try IPv6 below */
  }
  try {
    const ipv6 = await lookup(host, { family: 6 })
    if (ipv6.address) return ipv6.address
  } catch {
    /* keep the hostname: sing-box will resolve it through system DNS */
  }
  return host
}

function buildSingBoxConfig(
  warp: ParsedWarpConf,
  split: WarpSplitSettings,
  endpointAddress: string
): Record<string, unknown> {
  const domains = split.addresses.filter((value) => isIP(value.split('/')[0]) === 0)
  const ips = split.addresses.filter((value) => isIP(value.split('/')[0]) !== 0)
  const selected = split.mode === 'exclude' ? 'direct' : 'warp'
  const dnsTarget = split.mode === 'include' ? 'dns-local' : 'dns-warp'
  const warpDns = warp.dns.find((value) => isIP(value) === 4) ?? warp.dns[0] ?? '1.1.1.1'

  const rules: Record<string, unknown>[] = [
    { action: 'sniff' },
    { protocol: 'dns', action: 'hijack-dns' },
    // LAN and link-local destinations stay outside the tunnel. This keeps
    // printers, NAS boxes and the router reachable in every mode.
    { ip_is_private: true, outbound: 'direct' }
  ]

  if (split.mode !== 'all') {
    if (split.apps.length > 0) {
      rules.push({ process_path: split.apps, outbound: selected })
    }
    if (split.processes.length > 0) {
      rules.push({ process_name: split.processes, outbound: selected })
    }
    if (domains.length > 0) {
      rules.push({ domain_suffix: domains, outbound: selected })
    }
    if (ips.length > 0) {
      rules.push({ ip_cidr: ips, outbound: selected })
    }
  }

  const dnsRules: Record<string, unknown>[] = []
  if (split.mode !== 'all' && domains.length > 0) {
    dnsRules.push({ domain_suffix: domains, server: dnsTarget })
  }

  // A Cloudflare WARP profile can be IPv4-only. Advertising an IPv6 TUN
  // address in that case makes Windows install an IPv6 default route into a
  // tunnel that cannot carry it: browsers prefer AAAA records, every request
  // stalls until the IPv6 attempt times out, and the app looks "connected but
  // nothing loads". Only enable IPv6 when the profile actually carries it.
  const hasIpv6 =
    warp.address.some((value) => isIP(value.split('/')[0]) === 6) &&
    warp.allowedIps.some((value) => isIP(value.split('/')[0]) === 6)
  const fullTunnel = split.mode !== 'include'

  if (!hasIpv6 && fullTunnel) {
    // Fail IPv6 fast instead of black-holing it in an IPv4-only tunnel.
    rules.push({ ip_version: 6, action: 'reject' })
  }

  const awg = hasAwgParams(warp.awg) ? warp.awg : undefined
  // Netlyfly always runs a full tunnel when the profile is the default route.
  // The peer must be allowed to carry every destination; a stale/partial
  // AllowedIPs list from an imported file used to silently drop traffic.
  const peerAllowedIps = hasIpv6 ? ['0.0.0.0/0', '::/0'] : ['0.0.0.0/0']
  const peer: Record<string, unknown> = {
    address: endpointAddress,
    port: warp.endpointPort,
    public_key: warp.peerPublicKey,
    allowed_ips: peerAllowedIps,
    persistent_keepalive_interval: warp.persistentKeepalive
  }
  if (warp.peerPresharedKey) peer.pre_shared_key = warp.peerPresharedKey
  // Reserved is a Cloudflare WARP extension of the plain WireGuard endpoint.
  // The AmneziaWG endpoint rejects the field, so it is only emitted for
  // plain WireGuard profiles.
  if (warp.reserved && !awg) peer.reserved = warp.reserved

  const endpoint: Record<string, unknown> = awg
    ? {
        type: 'awg',
        tag: 'warp',
        mtu: warp.mtu,
        address: warp.address,
        private_key: warp.privateKey,
        ...awgJsonOptions(awg),
        peers: [peer]
      }
    : {
        type: 'wireguard',
        tag: 'warp',
        system: false,
        mtu: warp.mtu,
        address: warp.address,
        private_key: warp.privateKey,
        peers: [peer]
      }

  const tunAddress = hasIpv6
    ? ['172.19.0.1/30', 'fdfe:dcba:9876::1/126']
    : ['172.19.0.1/30']
  // The TUN must never advertise a larger MTU than the WireGuard tunnel.
  // 1500 over a 1280-byte tunnel silently black-holes every full-size packet:
  // the handshake succeeds, the UI says "running", but no page loads.
  const tunMtu = Math.max(576, Math.min(1500, warp.mtu))

  return {
    log: {
      level: 'info',
      timestamp: true
    },
    dns: {
      servers: [
        {
          type: 'udp',
          tag: 'dns-warp',
          server: warpDns,
          detour: 'warp'
        },
        {
          type: 'local',
          tag: 'dns-local'
        }
      ],
      ...(dnsRules.length > 0 ? { rules: dnsRules } : {}),
      final: split.mode === 'include' ? 'dns-local' : 'dns-warp'
    },
    inbounds: [
      {
        type: 'tun',
        tag: 'tun-in',
        interface_name: 'Netlyfly WARP',
        address: tunAddress,
        mtu: tunMtu,
        auto_route: true,
        strict_route: false,
        stack: 'gvisor'
      }
    ],
    endpoints: [endpoint],
    outbounds: [
      {
        type: 'direct',
        tag: 'direct'
      }
    ],
    route: {
      auto_detect_interface: true,
      default_domain_resolver: 'dns-local',
      rules,
      final: split.mode === 'include' ? 'direct' : 'warp'
    }
  }
}

function parsedFromStored(warp: WarpConfig): ParsedWarpConf {
  if (!hasUsableKey(warp.privateKey)) {
    throw new Error('WARP не настроен: импортируйте конфигурацию WireGuard / AmneziaWG.')
  }
  if (!hasUsableKey(warp.peerPublicKey)) {
    throw new Error('В конфигурации WARP нет корректного публичного ключа сервера.')
  }
  if (!warp.endpointHost || !warp.endpointPort) {
    throw new Error('В конфигурации WARP не указан сервер.')
  }
  if (!warp.address || warp.address.length === 0) {
    throw new Error('В конфигурации WARP не указан адрес интерфейса.')
  }
  return {
    privateKey: normalizeBase64Key(warp.privateKey) ?? warp.privateKey,
    address: warp.address,
    dns: warp.dns?.length ? warp.dns : ['1.1.1.1'],
    mtu: normalizeMtu(warp.mtu),
    peerPublicKey: normalizeBase64Key(warp.peerPublicKey) ?? warp.peerPublicKey,
    peerPresharedKey: warp.peerPresharedKey
      ? (normalizeBase64Key(warp.peerPresharedKey) ?? warp.peerPresharedKey)
      : undefined,
    endpointHost: warp.endpointHost,
    endpointPort: warp.endpointPort,
    reserved: warp.reserved,
    allowedIps: warp.allowedIps?.length ? warp.allowedIps : ['0.0.0.0/0', '::/0'],
    persistentKeepalive: normalizeKeepalive(warp.persistentKeepalive),
    awg: hasAwgParams(warp.awg) ? warp.awg : undefined,
    warnings: []
  }
}

function writeSingBoxConfig(config: Record<string, unknown>): string {
  mkdirSync(warpRuntimeDir(), { recursive: true })
  const file = warpConfigPath()
  writeFileSync(file, JSON.stringify(config, null, 2), 'utf-8')
  return file
}

function validateSingBoxConfig(binary: string, configPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      ['check', '-c', configPath],
      { windowsHide: true, timeout: 10_000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve()
          return
        }
        const detail = stripAnsi(`${stderr || ''}\n${stdout || ''}`)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(-3)
          .join(' ')
        reject(new Error(detail || error.message))
      }
    )
  })
}

// ---- process lifecycle -----------------------------------------------------

let opLock: Promise<void> = Promise.resolve()
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = opLock.then(fn, fn)
  opLock = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

function killStaleWarp(): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve()
      return
    }
    // Kill both the current image and the legacy NEXUS image so an in-place
    // upgrade never leaves an old tunnel process running.
    const names = ['netlyfly-warp.exe', 'nexus-warp.exe']
    let pending = names.length
    for (const name of names) {
      const done = (): void => {
        pending -= 1
        if (pending === 0) resolve()
      }
      const proc = spawn('taskkill.exe', ['/F', '/IM', name, '/T'], {
        windowsHide: true
      })
      proc.on('exit', done)
      proc.on('error', done)
    }
  })
}

export function killWarpCoreSync(): void {
  if (process.platform !== 'win32') return
  for (const name of ['netlyfly-warp.exe', 'nexus-warp.exe']) {
    try {
      spawnSync('taskkill.exe', ['/F', '/IM', name, '/T'], {
        windowsHide: true,
        timeout: 3000
      })
    } catch {
      /* best effort on quit */
    }
  }
}

export function getWarpCoreInfo(): WarpCoreInfo {
  const binary = warpBinaryPath()
  const wintun = warpWintunPath()
  let version: string | undefined
  try {
    const file = path.join(warpCoreDir(), 'VERSION.txt')
    if (existsSync(file)) {
      const first = readFileSync(file, 'utf-8').split(/\r?\n/)[0]?.trim()
      if (first) version = first
    }
  } catch {
    /* version is cosmetic */
  }
  return {
    available: existsSync(binary),
    wintun: existsSync(wintun),
    version
  }
}

export function startWarp(): Promise<void> {
  return withLock(() => startWarpImpl())
}

export function stopWarp(): Promise<void> {
  return withLock(() => stopWarpImpl())
}

export function restartWarp(): Promise<void> {
  return withLock(async () => {
    await stopWarpImpl()
    await startWarpImpl()
  })
}

// ---- endpoint scanner / generator -----------------------------------------

export interface WarpEndpointSwitchResult {
  endpoint: string
  restarted: boolean
  restartError?: string
}

export async function scanWarpEndpoints(): Promise<WarpScanReport> {
  const cfg = await getAppConfig()
  const warp = cfg.warp
  return scanCloudflareEndpoints(
    warp?.endpointHost
      ? { host: warp.endpointHost, port: warp.endpointPort ?? 2408 }
      : undefined
  )
}

export function pingWarpEndpoint(): Promise<WarpEndpointResult | null> {
  return (async () => {
    const cfg = await getAppConfig()
    const warp = cfg.warp
    if (!warp?.endpointHost) return null
    return probeWarpEndpoint(warp.endpointHost, warp.endpointPort ?? 2408)
  })()
}

export function applyWarpEndpoint(host: string, port?: number): Promise<WarpEndpointSwitchResult> {
  return withLock(async () => {
    const cleanHost = String(host ?? '').trim()
    if (!cleanHost || /[\s/\\]/.test(cleanHost)) {
      throw new Error('Некорректный адрес сервера WARP')
    }
    const cleanPort =
      port && Number.isInteger(port) && port > 0 && port <= 65535
        ? port
        : 2408
    const current = await getAppConfig()
    if (!current.warp?.privateKey) {
      throw new Error('Сначала создайте или импортируйте профиль WARP.')
    }
    const wasRunning = status.state === 'running' || status.state === 'starting'
    if (wasRunning) await stopWarpImpl()
    await patchAppConfig({
      warp: {
        ...current.warp,
        endpointHost: cleanHost,
        endpointPort: cleanPort
      }
    })
    log('info', `endpoint switched to ${cleanHost}:${cleanPort}`)
    let restartError: string | undefined
    if (wasRunning) {
      try {
        await startWarpImpl()
      } catch (e) {
        restartError = e instanceof Error ? e.message : String(e)
      }
    }
    return {
      endpoint: `${cleanHost}:${cleanPort}`,
      restarted: wasRunning && !restartError,
      restartError
    }
  })
}

export function generateWarpProfile(): Promise<WarpGenerateResult> {
  return withLock(async () => {
    const generated = await generateCloudflareWarpProfile()
    const current = await getAppConfig()
    const wasRunning = status.state === 'running' || status.state === 'starting'
    if (wasRunning) await stopWarpImpl()

    const previous = current.warp
    const next: WarpConfig = {
      ...(previous ?? { enabled: false }),
      enabled: true,
      sourceName: generated.sourceName,
      importedAt: generated.importedAt,
      privateKey: generated.privateKey,
      address: generated.address,
      dns: generated.dns,
      mtu: generated.mtu,
      peerPublicKey: generated.peerPublicKey,
      peerPresharedKey: generated.peerPresharedKey,
      endpointHost: generated.endpointHost,
      endpointPort: generated.endpointPort,
      reserved: generated.reserved,
      allowedIps: generated.allowedIps,
      persistentKeepalive: generated.persistentKeepalive,
      awg: WARP_AWG_PARAMS,
      mode: previous?.mode ?? 'all',
      addresses: previous?.addresses ?? [],
      apps: previous?.apps ?? [],
      processes: previous?.processes ?? [],
      autoEndpoint: false
    }
    await patchAppConfig({ warp: next })
    log('info', `free WARP profile generated → ${generated.endpointHost}:${generated.endpointPort}`)

    let restartError: string | undefined
    if (wasRunning) {
      try {
        await startWarpImpl()
      } catch (e) {
        restartError = e instanceof Error ? e.message : String(e)
      }
    }

    return {
      sourceName: generated.sourceName,
      endpoint: `${generated.endpointHost}:${generated.endpointPort}`,
      address: generated.address,
      warnings: generated.warnings,
      restartError
    }
  })
}

// ---- .conf export ----------------------------------------------------------

export interface WarpExportResult {
  saved: boolean
  filePath?: string
}

function awgConfLines(awg: WarpAwgConfig | undefined): string[] {
  if (!awg) return []
  const lines: string[] = []
  const push = (key: string, value: string | number | undefined): void => {
    if (value === undefined || value === '') return
    lines.push(`${key} = ${value}`)
  }
  push('S1', awg.s1)
  push('S2', awg.s2)
  push('S3', awg.s3)
  push('S4', awg.s4)
  push('Jc', awg.jc)
  push('Jmin', awg.jmin)
  push('Jmax', awg.jmax)
  push('H1', awg.h1)
  push('H2', awg.h2)
  push('H3', awg.h3)
  push('H4', awg.h4)
  push('I1', awg.i1)
  push('I2', awg.i2)
  push('I3', awg.i3)
  push('I4', awg.i4)
  push('I5', awg.i5)
  return lines
}

export function buildWarpConf(warp: WarpConfig): string {
  const address = (warp.address ?? []).filter(isIpv4)
  const dns = (warp.dns ?? []).filter(isIpv4)
  const allowed = (warp.allowedIps ?? []).filter(isIpv4)
  const lines: string[] = [
    '[Interface]',
    `PrivateKey = ${warp.privateKey ?? ''}`,
    `Address = ${address.length ? address.join(', ') : '172.16.0.2/32'}`,
    `DNS = ${dns.length ? dns.join(', ') : '1.1.1.1, 1.0.0.1'}`,
    `MTU = ${warp.mtu ?? 1280}`
  ]

  lines.push(...awgConfLines(warp.awg))
  lines.push('', '[Peer]', `PublicKey = ${warp.peerPublicKey ?? ''}`)
  if (warp.peerPresharedKey) lines.push(`PresharedKey = ${warp.peerPresharedKey}`)
  lines.push(
    `AllowedIPs = ${allowed.length ? allowed.join(', ') : '0.0.0.0/0'}`,
    `Endpoint = ${warp.endpointHost ?? ''}:${warp.endpointPort ?? 2408}`,
    `PersistentKeepalive = ${warp.persistentKeepalive ?? 25}`
  )

  return `${lines.join('\n')}\n`
}

export async function exportWarpConfig(): Promise<WarpExportResult> {
  const config = await getAppConfig()
  const warp = config.warp
  if (!warp?.privateKey || !warp.peerPublicKey) {
    throw new Error('Сначала создайте или импортируйте профиль WARP.')
  }

  const result = await dialog.showSaveDialog({
    title: 'Netlyfly · WARP',
    defaultPath: path.join(app.getPath('downloads'), 'Netlyfly-WARP.conf'),
    filters: [{ name: 'WireGuard / AmneziaWG', extensions: ['conf'] }]
  })
  if (result.canceled || !result.filePath) return { saved: false }

  writeFileSync(result.filePath, buildWarpConf(warp), 'utf8')
  log('info', `WARP profile exported → ${result.filePath}`)
  return { saved: true, filePath: result.filePath }
}

// ---- automatic endpoint fallback ------------------------------------------

let endpointTimer: NodeJS.Timeout | null = null

function stopEndpointWatch(): void {
  if (endpointTimer) {
    clearInterval(endpointTimer)
    endpointTimer = null
  }
}

async function startWarpImpl(): Promise<void> {
  if (child) {
    log('warn', 'startWarp ignored: already running')
    return
  }

  const cfg = await getAppConfig()
  const warp = cfg.warp
  if (!warp || !hasUsableKey(warp.privateKey)) {
    throw new Error('Сначала импортируйте конфигурацию WireGuard / AmneziaWG.')
  }

  const binary = warpBinaryPath()
  if (!existsSync(binary)) {
    const message = `Ядро WARP не найдено: ${binary}`
    setStatus({ state: 'error', lastError: message, pid: undefined })
    throw new Error('Ядро WARP не найдено. Переустановите Netlyfly.')
  }
  if (!existsSync(warpWintunPath())) {
    const message = `wintun.dll не найден: ${warpWintunPath()}`
    setStatus({ state: 'error', lastError: message, pid: undefined })
    throw new Error('wintun.dll не найден рядом с ядром WARP. Переустановите Netlyfly.')
  }

  setStatus({ state: 'starting', startedAt: Date.now(), lastError: undefined })
  log('info', '═══ WARP / AMNEZIAWG STARTUP ═══')
  stopRequested = false

  try {
    const parsed = parsedFromStored(warp)
    const baseSplit = normalizeWarpSplit({
      mode: warp.mode,
      addresses: warp.addresses,
      apps: warp.apps,
      processes: warp.processes
    })
    const split = baseSplit
    const endpoint = await resolveEndpoint(parsed.endpointHost)
    const config = buildSingBoxConfig(parsed, split, endpoint)
    const configPath = writeSingBoxConfig(config)
    log('info', `config: ${configPath}`)
    const tun = (config.inbounds as Record<string, unknown>[])[0]
    log(
      'info',
      `mode: ${split.mode} · protocol: ${hasAwgParams(parsed.awg) ? 'AmneziaWG' : 'WireGuard'} · ` +
        `endpoint: ${endpoint}:${parsed.endpointPort} · ` +
        `tun mtu: ${tun.mtu} · tun address: ${(tun.address as string[]).join(', ')} · ` +
        `addresses: ${split.addresses.length} · apps: ${split.apps.length} · ` +
        `processes: ${split.processes.length}`
    )

    await validateSingBoxConfig(binary, configPath)
    log('info', 'amnezia-box config check passed')

    await killStaleWarp()
    await new Promise((resolve) => setTimeout(resolve, 200))

    log('info', `spawning: ${binary} run -c ${configPath}`)
    child = spawn(binary, ['run', '-c', configPath], {
      cwd: warpCoreDir(),
      windowsHide: true,
      detached: false,
      env: {
        ...process.env,
        // Keep sing-box from trying to write its cache into the read-only
        // resources directory under Program Files.
        SING_BOX_CACHE_PATH: path.join(warpRuntimeDir(), 'cache.db')
      }
    })

    let sawStarted = false
    let fatalError: string | null = null

    const ingest = (buf: Buffer, fallback: ControllerLog['type']): void => {
      const text = stripAnsi(buf.toString())
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) continue
        // The core logs through logrus, which writes INFO/WARN/... to stderr.
        // Read the level from the line instead of painting everything yellow.
        let type = fallback
        const level = trimmed
          .match(/^(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|PANIC)\b/i)?.[1]
          .toUpperCase()
        if (level === 'TRACE' || level === 'DEBUG') type = 'debug'
        else if (level === 'INFO') type = 'info'
        else if (level === 'WARN' || level === 'WARNING') type = 'warn'
        else if (level) type = 'error'
        log(type, trimmed)
        if (/(?:sing|amnezia)-box started/i.test(trimmed)) sawStarted = true
        if (/\b(FATAL|panic:)\b/i.test(trimmed)) fatalError = trimmed
      }
    }

    child.stdout?.on('data', (buf) => ingest(buf, 'info'))
    child.stderr?.on('data', (buf) => ingest(buf, 'info'))

    child.on('error', (err) => {
      log('error', `child error: ${err.message}`)
      setStatus({ state: 'error', lastError: err.message, pid: undefined })
      child = null
    })

    child.on('exit', (code, signal) => {
      log('info', `warp core exited code=${code} signal=${signal ?? 'none'}`)
      const wasGraceful = stopRequested || code === 0 || signal === 'SIGTERM'
      child = null
      setStatus({
        state: wasGraceful ? 'stopped' : 'error',
        pid: undefined,
        lastError: wasGraceful
          ? undefined
          : (fatalError ??
            (code != null ? `netlyfly-warp.exe exited with code ${code}` : undefined))
      })
    })

    const deadline = Date.now() + START_TIMEOUT_MS
    while (Date.now() < deadline) {
      if (fatalError) {
        throw new Error(fatalError)
      }
      if (!child) {
        throw new Error(status.lastError ?? 'Ядро WARP завершилось сразу после запуска')
      }
      if (sawStarted) {
        setStatus({ state: 'running', pid: child.pid })
        log('info', `✓ WARP running (pid=${child.pid})`)
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }

    if (!child) {
      throw new Error(status.lastError ?? 'Ядро WARP завершилось сразу после запуска')
    }

    // The process is alive after the timeout but did not print the banner
    // (possible with a future sing-box release that changes log wording).
    setStatus({ state: 'running', pid: child.pid })
    log('warn', 'WARP core is alive but no start banner seen — assuming OK')
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    log('error', `startup failed: ${message}`)
    setStatus({ state: 'error', lastError: message, pid: undefined })
    if (child) {
      const pid = child.pid
      try {
        if (process.platform === 'win32' && pid) {
          spawnSync('taskkill.exe', ['/F', '/T', '/PID', String(pid)], {
            windowsHide: true,
            timeout: 3000
          })
        } else {
          child.kill('SIGKILL')
        }
      } catch {
        /* noop */
      }
      child = null
    }
    throw e
  }
}

async function stopWarpImpl(): Promise<void> {
  stopRequested = true
  stopEndpointWatch()
  setStatus({ state: 'stopping', lastError: undefined })
  log('info', 'stopping Cloudflare WARP…')

  const pid = child?.pid
  if (process.platform === 'win32' && pid) {
    await new Promise<void>((resolve) => {
      const proc = spawn('taskkill.exe', ['/F', '/T', '/PID', String(pid)], {
        windowsHide: true
      })
      proc.on('exit', () => resolve())
      proc.on('error', () => resolve())
    })
  } else if (child) {
    try {
      child.kill('SIGTERM')
    } catch {
      /* noop */
    }
  }

  // Also kill by image name: a previous run may have outlived its parent and
  // the current ChildProcess handle can be null after a crash.
  await killStaleWarp()
  child = null
  await new Promise((resolve) => setTimeout(resolve, 200))
  setStatus({ state: 'stopped', pid: undefined, lastError: undefined })
  stopRequested = false
  log('info', 'WARP stopped')
}

export function importWarpConfigFromFile(filePath: string): Promise<WarpImportResult> {
  return withLock(async () => {
    if (!filePath || !existsSync(filePath)) {
      throw new Error('Файл конфигурации не найден')
    }
    const text = await readFile(filePath, 'utf-8')
    const parsed = parseWarpConf(text)
    const current = await getAppConfig()
    const wasRunning = status.state === 'running' || status.state === 'starting'
    if (wasRunning) await stopWarpImpl()

    const previous = current.warp
    const next: WarpConfig = {
      ...(previous ?? { enabled: false }),
      enabled: true,
      sourceName: path.basename(filePath),
      importedAt: Date.now(),
      privateKey: parsed.privateKey,
      address: parsed.address,
      dns: parsed.dns,
      mtu: parsed.mtu,
      peerPublicKey: parsed.peerPublicKey,
      peerPresharedKey: parsed.peerPresharedKey,
      endpointHost: parsed.endpointHost,
      endpointPort: parsed.endpointPort,
      reserved: parsed.reserved,
      allowedIps: parsed.allowedIps,
      persistentKeepalive: parsed.persistentKeepalive,
      awg: parsed.awg,
      mode: previous?.mode ?? 'all',
      addresses: previous?.addresses ?? [],
      apps: previous?.apps ?? [],
      processes: previous?.processes ?? []
    }
    await patchAppConfig({ warp: next })
    log(
      'info',
      `${hasAwgParams(parsed.awg) ? 'AmneziaWG' : 'WARP'} config imported: ` +
        `${path.basename(filePath)} → ${parsed.endpointHost}:${parsed.endpointPort}`
    )

    let restartError: string | undefined
    if (wasRunning) {
      try {
        await startWarpImpl()
      } catch (e) {
        restartError = e instanceof Error ? e.message : String(e)
      }
    }

    return {
      sourceName: path.basename(filePath),
      endpoint: `${parsed.endpointHost}:${parsed.endpointPort}`,
      address: parsed.address,
      warnings: parsed.warnings,
      restartError
    }
  })
}

export function saveWarpSplitSettings(input: {
  mode?: string
  addresses?: string[]
  apps?: string[]
  processes?: string[]
}): Promise<WarpSplitSettings> {
  return withLock(async () => {
    const normalized = normalizeWarpSplit(input)
    const current = await getAppConfig()
    if (!current.warp?.privateKey) {
      throw new Error('Сначала импортируйте конфигурацию WireGuard / AmneziaWG.')
    }
    const wasRunning = status.state === 'running' || status.state === 'starting'
    await patchAppConfig({
      warp: {
        ...current.warp,
        mode: normalized.mode,
        addresses: normalized.addresses,
        apps: normalized.apps,
        processes: normalized.processes
      }
    })
    log(
      'info',
      `split settings saved: mode=${normalized.mode}, addresses=${normalized.addresses.length}, apps=${normalized.apps.length}, processes=${normalized.processes.length}`
    )
    if (wasRunning) {
      await stopWarpImpl()
      await startWarpImpl()
    }
    return normalized
  })
}

export function removeWarpConfig(): Promise<void> {
  return withLock(async () => {
    await stopWarpImpl()
    const current = await getAppConfig()
    const previous = current.warp
    await patchAppConfig({
      warp: {
        enabled: false,
        autoStart: false,
        sourceName: '',
        importedAt: 0,
        privateKey: '',
        address: [],
        dns: [],
        mtu: 1280,
        peerPublicKey: '',
        peerPresharedKey: '',
        endpointHost: '',
        endpointPort: 0,
        reserved: [],
        allowedIps: [],
        persistentKeepalive: 25,
        awg: undefined,
        mode: previous?.mode ?? 'all',
        addresses: previous?.addresses ?? [],
        apps: previous?.apps ?? [],
        processes: previous?.processes ?? []
      }
    })
    log('info', 'WARP config removed')
  })
}
