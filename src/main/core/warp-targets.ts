import { app, shell } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import path from 'node:path'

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

const CACHE_TTL_MS = 45_000
const MAX_ICONS = 240
const MAX_DEPTH = 7
const MAX_SHORTCUTS = 2400

let cache: { at: number; value: WarpTargetList } | null = null
const iconCache = new Map<string, string | null>()

async function iconFor(file: string): Promise<string | undefined> {
  if (!file) return undefined
  const key = file.toLowerCase()
  if (iconCache.has(key)) return iconCache.get(key) ?? undefined
  try {
    const image = await app.getFileIcon(file, { size: 'normal' })
    const data = image.isEmpty() ? null : image.toDataURL()
    iconCache.set(key, data)
    return data ?? undefined
  } catch {
    iconCache.set(key, null)
    return undefined
  }
}

/**
 * Resolve system icons for arbitrary .exe files picked by the user. The list
 * scanner only knows Start-menu entries and running processes, so manually
 * added paths need their own lookup.
 */
export async function getWarpFileIcons(files: string[]): Promise<Record<string, string>> {
  const unique = Array.from(
    new Map(
      files
        .filter((file) => typeof file === 'string' && file.trim())
        .map((file) => [file.toLowerCase(), file.trim()])
    ).values()
  ).slice(0, 64)
  const entries = await Promise.all(
    unique.map(async (file) => [file, await iconFor(file)] as const)
  )
  const result: Record<string, string> = {}
  for (const [file, icon] of entries) {
    if (icon) result[file] = icon
  }
  return result
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

function startMenuRoots(): string[] {
  const roots: string[] = []
  const add = (root: string | undefined): void => {
    if (!root) return
    const dir = path.join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    if (existsSync(dir)) roots.push(dir)
  }
  try {
    add(app.getPath('appData'))
  } catch {
    /* noop */
  }
  add(process.env.ProgramData)
  const seen = new Set<string>()
  return roots.filter((root) => {
    const key = path.resolve(root).toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function walkShortcuts(root: string): string[] {
  const files: string[] = []
  const stack: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  while (stack.length > 0 && files.length < MAX_SHORTCUTS) {
    const { dir, depth } = stack.pop()!
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) stack.push({ dir: full, depth: depth + 1 })
        continue
      }
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) files.push(full)
      if (files.length >= MAX_SHORTCUTS) break
    }
  }
  return files
}

function shortcutCategory(root: string, shortcut: string): string {
  const rel = path.relative(root, path.dirname(shortcut))
  if (!rel || rel === '.') return 'installed'
  return rel.split(path.sep).filter(Boolean).join(' / ')
}

interface ProcessRow {
  ProcessName?: string
  Id?: number
  Path?: string
  Description?: string
}

function readProcesses(): Promise<ProcessRow[]> {
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    'Get-Process | Where-Object { $_.Path } | Select-Object ProcessName,Id,Path,Description | ConvertTo-Json -Compress'
  ].join('; ')
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        script
      ],
      { windowsHide: true, timeout: 7000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          resolve([])
          return
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as ProcessRow | ProcessRow[]
          resolve(Array.isArray(parsed) ? parsed : [parsed])
        } catch {
          resolve([])
        }
      }
    )
  })
}

async function collectApps(runningPaths: Set<string>): Promise<WarpTarget[]> {
  const seen = new Set<string>()
  const apps: WarpTarget[] = []
  for (const root of startMenuRoots()) {
    for (const shortcut of walkShortcuts(root)) {
      let details: ReturnType<typeof shell.readShortcutLink>
      try {
        details = shell.readShortcutLink(shortcut)
      } catch {
        continue
      }
      const target = (details.target ?? '').trim()
      if (!target || !/\.exe$/i.test(target) || target.includes('%')) continue
      if (!existsSync(target)) continue
      const key = target.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const name = path.basename(shortcut, path.extname(shortcut)).trim() || path.basename(target)
      apps.push({
        id: `app:${key}`,
        kind: 'app',
        name,
        category: shortcutCategory(root, shortcut),
        path: target,
        running: runningPaths.has(key)
      })
    }
  }
  apps.sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category, 'ru')
    return a.name.localeCompare(b.name, 'ru')
  })
  return mapLimit(apps.slice(0, MAX_ICONS), 10, async (item) => ({
    ...item,
    icon: await iconFor(item.path ?? '')
  })).then((withIcons) => [...withIcons, ...apps.slice(MAX_ICONS)])
}

async function collectProcesses(rows: ProcessRow[]): Promise<WarpTarget[]> {
  const seen = new Set<string>()
  const processes: WarpTarget[] = []
  for (const row of rows) {
    const exe = path.basename((row.Path ?? '').trim())
    if (!exe || !/\.exe$/i.test(exe)) continue
    const key = exe.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const name = (row.Description ?? '').trim() || path.basename(exe, path.extname(exe))
    processes.push({
      id: `process:${key}`,
      kind: 'process',
      name,
      category: 'running',
      path: row.Path,
      process: exe,
      running: true
    })
  }
  processes.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  return mapLimit(processes, 10, async (item) => ({
    ...item,
    icon: await iconFor(item.path ?? '')
  }))
}

export async function listWarpTargets(force = false): Promise<WarpTargetList> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value

  const rows = process.platform === 'win32' ? await readProcesses() : []
  const runningPaths = new Set(
    rows.map((row) => (row.Path ?? '').toLowerCase()).filter((value) => value.length > 0)
  )
  const apps = process.platform === 'win32' ? await collectApps(runningPaths) : []
  const processes = process.platform === 'win32' ? await collectProcesses(rows) : []
  const value = { apps, processes }
  cache = { at: Date.now(), value }
  return value
}
