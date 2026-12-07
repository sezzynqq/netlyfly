import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/**
 * Local account store.
 *
 * Netlyfly has no backend: accounts live in `accounts.json` inside the app's
 * userData folder and never leave the device. Passwords are stored as
 * scrypt hashes with a per-user salt. Statistics are therefore explicitly
 * device-local — the UI labels them that way instead of pretending to know
 * global numbers.
 */

const STORE_VERSION = 1
const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,24}$/
const MIN_PASSWORD = 6

interface AccountRecord {
  id: string
  username: string
  displayName: string
  salt: string
  hash: string
  createdAt: number
  lastLoginAt: number
  lastSeenAt: number
  loginCount: number
}

interface AccountsFile {
  version: number
  users: AccountRecord[]
  currentUserId: string | null
  totalLogins: number
  launches: number
}

export interface AccountSession {
  id: string
  username: string
  displayName: string
  createdAt: number
  lastLoginAt: number
  loginCount: number
}

export interface AccountStats {
  totalUsers: number
  activeUsers: number
  onlineUsers: number
  totalLogins: number
  launches: number
}

export interface AccountState {
  session: AccountSession | null
  stats: AccountStats
  storage: 'local'
}

let bootCounted = false

function storePath(): string {
  return path.join(app.getPath('userData'), 'accounts.json')
}

function emptyFile(): AccountsFile {
  return {
    version: STORE_VERSION,
    users: [],
    currentUserId: null,
    totalLogins: 0,
    launches: 0
  }
}

function normalizeFile(raw: unknown): AccountsFile {
  if (!raw || typeof raw !== 'object') return emptyFile()
  const data = raw as Partial<AccountsFile>
  const users = Array.isArray(data.users)
    ? data.users.filter(
        (user): user is AccountRecord =>
          !!user &&
          typeof user.id === 'string' &&
          typeof user.username === 'string' &&
          typeof user.salt === 'string' &&
          typeof user.hash === 'string'
      )
    : []
  return {
    version: STORE_VERSION,
    users,
    currentUserId: typeof data.currentUserId === 'string' ? data.currentUserId : null,
    totalLogins: Number.isFinite(data.totalLogins) ? Number(data.totalLogins) : 0,
    launches: Number.isFinite(data.launches) ? Number(data.launches) : 0
  }
}

function load(): AccountsFile {
  try {
    const file = storePath()
    if (!existsSync(file)) return emptyFile()
    return normalizeFile(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return emptyFile()
  }
}

function save(data: AccountsFile): void {
  const file = storePath()
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, file)
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex')
}

function verifyPassword(password: string, user: AccountRecord): boolean {
  const expected = Buffer.from(user.hash, 'hex')
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function publicSession(user: AccountRecord): AccountSession {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    loginCount: user.loginCount
  }
}

function stateFrom(data: AccountsFile): AccountState {
  const now = Date.now()
  const sessionUser = data.users.find((user) => user.id === data.currentUserId) ?? null

  // Refresh presence at most once a minute so stats stay meaningful without
  // writing the file on every renderer poll.
  if (sessionUser && now - sessionUser.lastSeenAt > 60_000) {
    sessionUser.lastSeenAt = now
    save(data)
  }

  const activeUsers = data.users.filter((user) => now - user.lastSeenAt <= ACTIVE_WINDOW_MS).length

  return {
    session: sessionUser ? publicSession(sessionUser) : null,
    stats: {
      totalUsers: data.users.length,
      activeUsers,
      onlineUsers: sessionUser ? 1 : 0,
      totalLogins: data.totalLogins,
      launches: data.launches
    },
    storage: 'local'
  }
}

function countBoot(data: AccountsFile): AccountsFile {
  if (bootCounted) return data
  bootCounted = true
  data.launches += 1
  if (data.currentUserId) {
    const user = data.users.find((item) => item.id === data.currentUserId)
    if (user) user.lastSeenAt = Date.now()
  }
  save(data)
  return data
}

export function getAccountState(): AccountState {
  return stateFrom(countBoot(load()))
}

export function registerAccount(input: {
  username: string
  password: string
  displayName?: string
}): AccountState {
  const username = input.username.trim()
  const password = input.password ?? ''
  if (!USERNAME_RE.test(username)) throw new Error('account.error.invalidUsername')
  if (password.length < MIN_PASSWORD) throw new Error('account.error.shortPassword')

  const data = countBoot(load())
  const taken = data.users.some((user) => user.username.toLowerCase() === username.toLowerCase())
  if (taken) throw new Error('account.error.usernameTaken')

  const salt = randomBytes(16).toString('hex')
  const now = Date.now()
  const record: AccountRecord = {
    id: randomBytes(12).toString('hex'),
    username,
    displayName: (input.displayName ?? '').trim() || username,
    salt,
    hash: hashPassword(password, salt),
    createdAt: now,
    lastLoginAt: now,
    lastSeenAt: now,
    loginCount: 1
  }

  data.users.push(record)
  data.currentUserId = record.id
  data.totalLogins += 1
  save(data)
  return stateFrom(data)
}

export function loginAccount(input: { username: string; password: string }): AccountState {
  const username = (input.username ?? '').trim()
  const password = input.password ?? ''
  const data = countBoot(load())
  const user = data.users.find((item) => item.username.toLowerCase() === username.toLowerCase())
  if (!user || !verifyPassword(password, user)) {
    throw new Error('account.error.invalidCredentials')
  }

  const now = Date.now()
  user.lastLoginAt = now
  user.lastSeenAt = now
  user.loginCount += 1
  data.currentUserId = user.id
  data.totalLogins += 1
  save(data)
  return stateFrom(data)
}

export function logoutAccount(): AccountState {
  const data = countBoot(load())
  data.currentUserId = null
  save(data)
  return stateFrom(data)
}
