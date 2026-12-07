import { app } from 'electron'
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'fs/promises'
import { cpSync, existsSync, mkdirSync } from 'fs'
import path from 'path'
import { dataDir, resourcesDir, zapretBundleDir, zapretRuntimeDir } from '../utils/dirs'
import { appLog } from '../utils/app-logger'

/**
 * Imported list profiles are marked inside the Zapret `lists` folder. The
 * marker lets the bundle updater preserve exactly the files the user brought
 * in, while still allowing new upstream lists to arrive with Flowseal
 * releases.
 */
export const PROFILE_MARKER = '.netlyfly-profile.json'
/** Marker written by the pre-rebrand NEXUS builds; read so migrated data still works. */
const LEGACY_PROFILE_MARKER = '.nexus-profile.json'

const MAX_FILE_BYTES = 64 * 1024 * 1024

export interface ImportedProfileMarker {
  importedAt: string
  source: string
  files: string[]
  lines: number
}

export interface ZapretProfileImportResult {
  folder: string
  destination: string
  files: string[]
  lines: number
  backup?: string
}

export function defaultProfilePath(): string {
  return path.join(app.getPath('home'), 'Music', 'конфиг', 'профиль')
}

/** Lists shipped inside the installer, so a fresh setup has a ready profile. */
export function bundledProfileDir(): string {
  return path.join(resourcesDir(), 'profile')
}

function timestampForFolder(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function listsDirFor(bundle: string): string {
  return path.join(bundle, 'lists')
}

/** Windows paths are case-insensitive; resolve and normalise before comparing. */
function canonicalPath(p: string): string {
  return path
    .resolve(p)
    .replace(/[\\/]+$/, '')
    .toLowerCase()
}

function isSameOrInside(child: string, parent: string): boolean {
  const c = canonicalPath(child)
  const p = canonicalPath(parent)
  return c === p || c.startsWith(p + path.sep)
}

/**
 * Imports must never touch the read-only bundled copy under `resources`.
 * On a fresh install Zapret runs directly from the bundle, so the first
 * import seeds a writable runtime copy and every later launch uses it.
 */
function ensureWritableBundle(): string {
  const runtime = zapretRuntimeDir()
  if (existsSync(path.join(runtime, 'general.bat'))) return runtime

  const bundled = path.join(resourcesDir(), 'zapret')
  if (!existsSync(path.join(bundled, 'general.bat'))) {
    throw new Error('Сборка Zapret не найдена — обновите её из официального GitHub')
  }

  mkdirSync(runtime, { recursive: true })
  cpSync(bundled, runtime, { recursive: true, force: true })
  appLog('info', `Writable Zapret runtime seeded from ${bundled}`)
  return runtime
}

async function readMarker(listsDir: string): Promise<ImportedProfileMarker | null> {
  const candidates = [PROFILE_MARKER, LEGACY_PROFILE_MARKER]
  for (const name of candidates) {
    const markerPath = path.join(listsDir, name)
    if (!existsSync(markerPath)) continue
    try {
      const parsed = JSON.parse(await readFile(markerPath, 'utf-8')) as ImportedProfileMarker
      if (parsed && Array.isArray(parsed.files)) return parsed
    } catch {
      /* try the next marker */
    }
  }
  return null
}

async function copyTextFiles(from: string, to: string, files: string[]): Promise<number> {
  let copied = 0
  for (const file of files) {
    const source = path.join(from, file)
    if (!existsSync(source)) continue
    await copyFile(source, path.join(to, file))
    copied++
  }
  return copied
}

async function backupCurrentLists(listsDir: string): Promise<string | undefined> {
  if (!existsSync(listsDir)) return undefined
  const current = (await readdir(listsDir)).filter((f) => /\.txt$/i.test(f))
  if (current.length === 0) return undefined

  const backupDir = path.join(dataDir(), 'zapret-list-backups', timestampForFolder())
  await mkdir(backupDir, { recursive: true })
  await copyTextFiles(listsDir, backupDir, current)
  appLog('info', `Zapret lists backed up to ${backupDir} (${current.length} files)`)
  return backupDir
}

export async function importZapretProfile(folder: string): Promise<ZapretProfileImportResult> {
  if (!folder || !existsSync(folder)) {
    throw new Error('Папка с профилем не найдена')
  }

  const destination = listsDirFor(ensureWritableBundle())
  const bundledLists = path.join(resourcesDir(), 'zapret', 'lists')

  // Selecting one of the service `lists` folders is the most common import
  // mistake. Copying the active lists into themselves produces a
  // successful-looking toast (N files, N lines) while the real profile is
  // never read; importing the bundled defaults is just as misleading.
  // Prefer the standard profile folder instead, and otherwise explain it.
  let sourceFolder = folder
  if (isSameOrInside(folder, destination) || isSameOrInside(folder, bundledLists)) {
    const fallback = defaultProfilePath()
    if (
      existsSync(fallback) &&
      !isSameOrInside(fallback, destination) &&
      !isSameOrInside(fallback, bundledLists)
    ) {
      appLog(
        'warn',
        `Profile import pointed at a service lists folder; using default profile ${fallback}`
      )
      sourceFolder = fallback
    } else {
      throw new Error(
        'Нельзя импортировать служебную папку lists — выберите папку с исходными списками'
      )
    }
  }

  const entries = await readdir(sourceFolder, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !/\.txt$/i.test(entry.name)) continue
    const info = await stat(path.join(sourceFolder, entry.name))
    if (info.size > MAX_FILE_BYTES) {
      throw new Error(`Файл ${entry.name} слишком большой для списка доменов`)
    }
    files.push(entry.name)
  }

  if (files.length === 0) {
    throw new Error('В выбранной папке нет текстовых списков (.txt)')
  }

  await mkdir(destination, { recursive: true })
  const backup = await backupCurrentLists(destination)

  let lines = 0
  for (const file of files) {
    const source = path.join(sourceFolder, file)
    const content = await readFile(source, 'utf-8')
    lines += content.split(/\r?\n/).filter((line) => line.trim().length > 0).length
    await copyFile(source, path.join(destination, file))
  }

  const marker: ImportedProfileMarker = {
    importedAt: new Date().toISOString(),
    source: sourceFolder,
    files,
    lines
  }
  await writeFile(path.join(destination, PROFILE_MARKER), JSON.stringify(marker, null, 2), 'utf-8')
  appLog(
    'info',
    `Zapret profile imported from ${sourceFolder}: ${files.length} files, ${lines} lines`
  )

  return { folder: sourceFolder, destination, files, lines, backup }
}

/**
 * Apply the profile that ships with Netlyfly. No external folder or download is
 * needed: the .txt lists live in `resources/profile` and are copied into the
 * writable Zapret bundle on demand.
 */
export async function applyBundledZapretProfile(): Promise<ZapretProfileImportResult> {
  const bundled = bundledProfileDir()
  if (!existsSync(bundled)) {
    throw new Error('Встроенный профиль списков не найден — переустановите Netlyfly')
  }
  return importZapretProfile(bundled)
}

/**
 * Copy the currently imported lists into a temporary stash before a Flowseal
 * bundle update wipes `runtime/zapret`. Returns null when the active bundle
 * has no Netlyfly profile marker.
 */
export async function stashImportedLists(): Promise<string | null> {
  const activeLists = listsDirFor(zapretBundleDir())
  const marker = await readMarker(activeLists)
  if (!marker || marker.files.length === 0) return null

  const stashDir = path.join(dataDir(), 'zapret-list-stash', timestampForFolder())
  await mkdir(stashDir, { recursive: true })
  const copied = await copyTextFiles(activeLists, stashDir, marker.files)
  if (copied === 0) {
    await rm(stashDir, { recursive: true, force: true })
    return null
  }
  await copyFile(path.join(activeLists, PROFILE_MARKER), path.join(stashDir, PROFILE_MARKER))
  appLog('info', `Imported profile stashed before update: ${copied} files`)
  return stashDir
}

/**
 * Restore the stashed imported lists into the freshly unpacked runtime bundle
 * and drop the temporary stash.
 */
export async function restoreImportedLists(stashDir: string | null): Promise<number> {
  if (!stashDir || !existsSync(stashDir)) return 0

  const destination = listsDirFor(zapretRuntimeDir())
  await mkdir(destination, { recursive: true })
  const files = (await readdir(stashDir)).filter((f) => /\.txt$/i.test(f))
  const copied = await copyTextFiles(stashDir, destination, files)

  if (files.length > 0 && existsSync(path.join(stashDir, PROFILE_MARKER))) {
    await copyFile(path.join(stashDir, PROFILE_MARKER), path.join(destination, PROFILE_MARKER))
  }
  await rm(stashDir, { recursive: true, force: true })
  appLog('info', `Imported profile restored after update: ${copied} files`)
  return copied
}
