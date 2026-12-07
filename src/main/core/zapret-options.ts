import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { isIP } from 'node:net'
import path from 'node:path'
import { zapretBundleDir } from '../utils/dirs'

/**
 * File-driven Zapret runtime options.
 *
 * The bundled Flowseal service.bat reads these files directly:
 *   - utils/game_filter.enabled      `all` / `tcp` / `udp`, absent = off
 *   - lists/ipset-all.txt            placeholder = none, empty = any, list = loaded
 *   - lists/list-exclude-user.txt    user host exclusions
 *   - lists/ipset-exclude-user.txt   user IP exclusions
 *
 * Netlyfly's UI edits these files instead of trying to shell out to the
 * interactive service menu, and restarting Zapret applies them.
 */

const GAME_FILTER_FILE = (): string =>
  path.join(zapretBundleDir(), 'utils', 'game_filter.enabled')
const IPSET_FILE = (): string => path.join(zapretBundleDir(), 'lists', 'ipset-all.txt')
const IPSET_BACKUP = (): string => `${IPSET_FILE()}.backup`
const DOMAIN_EXCLUDE_FILE = (): string =>
  path.join(zapretBundleDir(), 'lists', 'list-exclude-user.txt')
const IP_EXCLUDE_FILE = (): string =>
  path.join(zapretBundleDir(), 'lists', 'ipset-exclude-user.txt')

const IPSET_NONE_PLACEHOLDER = '203.0.113.113/32'
const DOMAIN_PLACEHOLDER = 'domain.example.abc'
const IP_PLACEHOLDER = IPSET_NONE_PLACEHOLDER
const MAX_EXCLUSIONS = 2000

const DOMAIN_RE =
  /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i

function ensureParent(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
}

function readLines(file: string): string[] {
  if (!existsSync(file)) return []
  try {
    return readFileSync(file, 'utf-8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

function writeLines(file: string, lines: string[]): void {
  ensureParent(file)
  writeFileSync(file, lines.length > 0 ? `${lines.join('\n')}\n` : '', 'utf-8')
}

function normalizeDomain(raw: string): string | null {
  const value = raw.trim().toLowerCase()
  if (!value || value.startsWith('#') || value === DOMAIN_PLACEHOLDER) return null
  if (value.length > 253) return null
  return DOMAIN_RE.test(value) ? value : null
}

function normalizeIp(raw: string): string | null {
  const value = raw.trim()
  if (!value || value.startsWith('#') || value === IP_PLACEHOLDER) return null
  const slash = value.indexOf('/')
  const address = slash >= 0 ? value.slice(0, slash) : value
  const version = isIP(address)
  if (!version) return null
  if (slash < 0) return address
  const prefixRaw = value.slice(slash + 1)
  if (!/^\d{1,3}$/.test(prefixRaw)) return null
  const prefix = Number(prefixRaw)
  if (prefix > (version === 4 ? 32 : 128)) return null
  return `${address}/${prefix}`
}

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values)).slice(0, MAX_EXCLUSIONS)
}

function sanitizeLines(lines: string[], kind: 'domain' | 'ip'): string[] {
  const normalizer = kind === 'domain' ? normalizeDomain : normalizeIp
  const output: string[] = []
  for (const line of lines) {
    for (const part of line.split(/[\s,;]+/)) {
      const value = normalizer(part)
      if (value) output.push(value)
    }
  }
  return dedupe(output)
}

// ---- game filter -----------------------------------------------------------

export function getGameFilterEnabled(): boolean {
  return readLines(GAME_FILTER_FILE()).some((line) => /^(all|tcp|udp)$/i.test(line))
}

export function setGameFilterEnabled(enabled: boolean): void {
  const file = GAME_FILTER_FILE()
  if (enabled) {
    ensureParent(file)
    writeFileSync(file, 'all\n', 'utf-8')
    return
  }
  try {
    if (existsSync(file)) unlinkSync(file)
  } catch {
    /* best effort */
  }
}

// ---- ipset mode ------------------------------------------------------------

export function getIpSetMode(): 'none' | 'loaded' | 'any' {
  const file = IPSET_FILE()
  if (!existsSync(file)) return 'any'
  const lines = readLines(file)
  if (lines.length === 0) return 'any'
  if (lines.length === 1 && lines[0] === IPSET_NONE_PLACEHOLDER) return 'none'
  return 'loaded'
}

function backupLoadedIpSet(): void {
  const file = IPSET_FILE()
  if (!existsSync(file)) return
  const mode = getIpSetMode()
  if (mode !== 'loaded') return
  try {
    copyFileSync(file, IPSET_BACKUP())
  } catch {
    /* best effort — the restore action will report a missing backup */
  }
}

export function setIpSetMode(mode: 'none' | 'loaded' | 'any'): void {
  const file = IPSET_FILE()
  if (mode === getIpSetMode()) return

  if (mode === 'loaded') {
    const backup = IPSET_BACKUP()
    if (!existsSync(backup)) {
      throw new Error('Нет резервной копии списка IPSet. Сначала загрузите список.')
    }
    if (existsSync(file)) {
      try {
        unlinkSync(file)
      } catch {
        /* overwritten below */
      }
    }
    copyFileSync(backup, file)
    return
  }

  backupLoadedIpSet()
  if (mode === 'none') {
    writeLines(file, [IPSET_NONE_PLACEHOLDER])
  } else {
    // `any` means an empty ipset file — Zapret then bypasses the whole
    // address space instead of a curated list.
    writeLines(file, [])
  }
}

// ---- user exclusions -------------------------------------------------------

export function getZapretExclusions(): ZapretExclusions {
  return {
    domains: sanitizeLines(readLines(DOMAIN_EXCLUDE_FILE()), 'domain'),
    ips: sanitizeLines(readLines(IP_EXCLUDE_FILE()), 'ip'),
    domainsPath: DOMAIN_EXCLUDE_FILE(),
    ipsPath: IP_EXCLUDE_FILE()
  }
}

export function saveZapretExclusions(input: {
  domains?: string[]
  ips?: string[]
}): ZapretExclusions {
  const domains = sanitizeLines(input?.domains ?? [], 'domain')
  const ips = sanitizeLines(input?.ips ?? [], 'ip')

  writeLines(DOMAIN_EXCLUDE_FILE(), domains.length > 0 ? domains : [DOMAIN_PLACEHOLDER])
  writeLines(IP_EXCLUDE_FILE(), ips.length > 0 ? ips : [IP_PLACEHOLDER])

  return getZapretExclusions()
}

// ---- combined options ------------------------------------------------------

export function getZapretRuntimeOptions(): ZapretRuntimeOptions {
  return {
    gameFilter: getGameFilterEnabled(),
    ipsetMode: getIpSetMode(),
    restarted: false
  }
}

export function applyZapretRuntimeOptions(input: {
  gameFilter?: boolean
  ipsetMode?: 'none' | 'loaded' | 'any'
}): ZapretRuntimeOptions {
  if (typeof input?.gameFilter === 'boolean') {
    setGameFilterEnabled(input.gameFilter)
  }
  if (input?.ipsetMode) {
    setIpSetMode(input.ipsetMode)
  }
  return getZapretRuntimeOptions()
}
