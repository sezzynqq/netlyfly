/**
 * Netlyfly community client.
 *
 * The renderer talks to Supabase directly with the public (publishable) key.
 * That key is safe to ship: every table is protected by row level security,
 * and destructive/moderation actions require a real admin session. The secret
 * key is never bundled.
 */

const BASE = 'https://gcexawlqejulvaqnupgj.supabase.co'
const KEY = 'sb_publishable_B37-bBiZM56mEOLa6Gzzew_yLQ48kLQ'

/** Supabase Auth needs an email; the UI only ever shows the login. */
const AUTH_EMAIL_DOMAIN = 'netlyfly.com'
export const LOGIN_PATTERN = /^[a-z0-9][a-z0-9_.-]{2,23}$/

export function normalizeLogin(value: string): string {
  return value.trim().toLowerCase()
}

/**
 * Turns a login into the synthetic auth address. A full email is kept as-is
 * so older accounts can still sign in during the transition.
 */
export function loginToEmail(login: string): string {
  const value = normalizeLogin(login)
  return value.includes('@') ? value : `${value}@${AUTH_EMAIL_DOMAIN}`
}

const USER_SESSION_KEY = 'nf.community.session'
const ADMIN_SESSION_KEY = 'nf.community.admin.session'
const DEVICE_KEY = 'nf.community.device'
const PENDING_GUEST_KEY = 'nf.community.pendingGuest'

/** Fired whenever the signed-in community profile changes (avatar, nickname, …). */
export const COMMUNITY_PROFILE_EVENT = 'nf:community-profile'

function notifyProfileChanged(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(COMMUNITY_PROFILE_EVENT))
    }
  } catch {
    /* noop */
  }
}

export interface Session {
  access_token: string
  refresh_token: string
  expires_at: number
  user_id: string
  is_guest?: boolean
}

export interface Profile {
  id: string
  number: number
  nickname: string
  login: string | null
  avatar: string | null
  avatar_color?: string
  is_guest: boolean
  role: 'user' | 'moderator' | 'admin'
  /** Optional title chosen by an admin and shown in the community. */
  custom_role: string | null
  /** Optional #RRGGBB colour chosen by an admin for the custom role badge. */
  custom_role_color: string | null
  badges: string[]
  granted_version: string | null
  blocked: boolean
  last_seen: string
  created_at: string
  posts: number
  solutions: number
  likes_received: number
  version: string | null
  os: string | null
  device_id: string | null
}

export interface Topic {
  id: number
  author: string
  category: 'help' | 'providers' | 'ideas' | 'general'
  title: string
  body: string
  image: string | null
  tags: string[]
  is_approved: boolean
  is_solved: boolean
  solved_comment_id: number | null
  likes: number
  views: number
  is_pinned: boolean
  is_hidden: boolean
  created_at: string
  updated_at: string
}

export interface Comment {
  id: number
  topic_id: number
  author: string
  body: string
  is_approved: boolean
  is_answer: boolean
  likes: number
  is_hidden: boolean
  created_at: string
}

export interface FeatureRequest {
  id: number
  title: string
  description: string
  status: 'planned' | 'in_progress' | 'done' | 'rejected'
  votes: number
  is_approved: boolean
  created_at: string
}

export interface BugReport {
  id: number
  author: string | null
  message: string
  version: string | null
  os: string | null
  module: string | null
  log_tail: string | null
  contact: string | null
  status: 'new' | 'in_progress' | 'fixed' | 'rejected'
  created_at: string
}

export interface Report {
  id: number
  target_type: 'topic' | 'comment'
  target_id: number
  reporter: string
  reason: string
  created_at: string
}

export interface Announcement {
  id: number
  kind: 'announcement' | 'ad'
  body: string
  image: string | null
  active: boolean
  created_at: string
}

export interface ActiveAnnouncement {
  id: number
  body: string
  image: string | null
  created_at: string
}

export interface CommunityStats {
  total: number
  online: number
  topics: number
  solved: number
}

export interface CommunityState {
  online: boolean
  userId: number | null
  totalUsers: number
  onlineUsers: number
  topics: number
  solved: number
  blocked: boolean
  grantedVersion: string | null
  announcement: string | null
  announcementImage: string | null
  ad: string | null
  error?: string
  updatedAt: number
}

interface RawResult {
  status: number
  data: unknown
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function messageOf(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    for (const key of ['message', 'msg', 'error_description', 'details', 'hint', 'error']) {
      const value = obj[key]
      if (typeof value === 'string' && value.trim()) return value
    }
  }
  if (typeof data === 'string' && data.trim()) return data
  return fallback
}

/** Turns raw GoTrue errors into messages that make sense in the app UI. */
function authMessageOf(data: unknown, fallback: string): string {
  const message = messageOf(data, fallback)
  if (/invalid login credentials|invalid_grant|user not found|email not confirmed/i.test(message)) {
    return 'Неверный логин или пароль'
  }
  if (/user already registered|already been registered|already exists/i.test(message)) {
    return 'Этот логин уже занят — выберите другой'
  }
  if (/password.*(short|weak|6)|should be at least 6/i.test(message)) {
    return 'Пароль должен быть не короче 6 символов'
  }
  return message
}

/** Maps database constraint names to friendly registration errors. */
function registrationMessageOf(message: string): string {
  if (/profiles_nickname_key|nickname.*(unique|exists)|duplicate key.*nickname/i.test(message)) {
    return 'Этот никнейм уже занят — выберите другой'
  }
  if (/profiles_login_key|login.*(unique|exists)|duplicate key.*login/i.test(message)) {
    return 'Этот логин уже занят — выберите другой'
  }
  return message
}

export class CommunityError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'CommunityError'
    this.status = status
  }
}

async function raw(path: string, init: RequestInit = {}): Promise<RawResult> {
  const response = await fetch(`${BASE}${path}`, init)
  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  return { status: response.status, data }
}

function baseHeaders(token?: string): Record<string, string> {
  return {
    apikey: KEY,
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

// ---------------------------------------------------------------------------
// Session storage
// ---------------------------------------------------------------------------

function readSession(key: string): Session | null {
  try {
    const rawValue = localStorage.getItem(key)
    if (!rawValue) return null
    const parsed = JSON.parse(rawValue) as Partial<Session>
    if (!parsed.access_token || !parsed.refresh_token) return null
    return {
      access_token: parsed.access_token,
      refresh_token: parsed.refresh_token,
      expires_at: Number(parsed.expires_at) || 0,
      user_id: String(parsed.user_id ?? ''),
      is_guest: typeof parsed.is_guest === 'boolean' ? parsed.is_guest : undefined
    }
  } catch {
    return null
  }
}

function writeSession(key: string, session: Session): void {
  try {
    localStorage.setItem(key, JSON.stringify(session))
  } catch {
    /* storage full / disabled */
  }
}

function clearSession(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* noop */
  }
}

function toSession(payload: Record<string, unknown>): Session {
  const expiresIn = Number(payload.expires_in) || 3600
  const user = (payload.user ?? {}) as Record<string, unknown>
  return {
    access_token: String(payload.access_token ?? ''),
    refresh_token: String(payload.refresh_token ?? ''),
    expires_at: Date.now() + Math.max(60, expiresIn - 60) * 1000,
    user_id: String(user.id ?? ''),
    is_guest: typeof user.is_anonymous === 'boolean' ? user.is_anonymous : undefined
  }
}

async function refreshSession(key: string, session: Session): Promise<Session> {
  const res = await raw('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    headers: baseHeaders(),
    body: JSON.stringify({ refresh_token: session.refresh_token })
  })
  if (res.status !== 200) {
    clearSession(key)
    throw new CommunityError('Сессия сообщества истекла, переподключитесь', res.status)
  }
  const next = toSession(res.data as Record<string, unknown>)
  if (!next.user_id) next.user_id = session.user_id
  if (next.is_guest === undefined) next.is_guest = session.is_guest
  writeSession(key, next)
  return next
}

// A single in-flight promise guarantees only one anonymous install is created
// even when several screens ask for a session at the same time (React
// StrictMode, Promise.all in the community boot, presence pings, …).
let userSessionInFlight: Promise<Session> | null = null

async function createUserSession(): Promise<Session> {
  const existing = readSession(USER_SESSION_KEY)
  if (!existing) return anonymousSession()
  if (existing.expires_at < Date.now()) {
    try {
      return await refreshSession(USER_SESSION_KEY, existing)
    } catch {
      return anonymousSession()
    }
  }
  return existing
}

export function deviceId(): string {
  try {
    const stored = localStorage.getItem(DEVICE_KEY)
    if (stored) return stored
    const next = crypto.randomUUID().replace(/-/g, '')
    localStorage.setItem(DEVICE_KEY, next)
    return next
  } catch {
    return crypto.randomUUID().replace(/-/g, '')
  }
}

async function anonymousSession(): Promise<Session> {
  const res = await raw('/auth/v1/signup', {
    method: 'POST',
    headers: baseHeaders(),
    body: JSON.stringify({ data: { device_id: deviceId() } })
  })
  if (res.status !== 200) {
    throw new CommunityError(messageOf(res.data, 'Не удалось подключиться к сообществу'), res.status)
  }
  const session = toSession(res.data as Record<string, unknown>)
  session.is_guest = true
  writeSession(USER_SESSION_KEY, session)
  return session
}

export async function userSession(): Promise<Session> {
  if (userSessionInFlight) return userSessionInFlight
  userSessionInFlight = createUserSession()
  try {
    return await userSessionInFlight
  } finally {
    userSessionInFlight = null
  }
}

// Refresh tokens rotate, so concurrent 401s must not each spend the same
// refresh token (that would spawn duplicate installs). Share one refresh.
let userRefreshInFlight: Promise<Session> | null = null

async function refreshUserSession(session: Session): Promise<Session> {
  if (userRefreshInFlight) return userRefreshInFlight
  userRefreshInFlight = (async () => {
    const latest = readSession(USER_SESSION_KEY)
    if (latest && latest.expires_at > Date.now() && latest.access_token !== session.access_token) {
      return latest
    }
    try {
      return await refreshSession(USER_SESSION_KEY, session)
    } catch {
      clearSession(USER_SESSION_KEY)
      return userSession()
    }
  })()
  try {
    return await userRefreshInFlight
  } finally {
    userRefreshInFlight = null
  }
}

export function hasUserSession(): boolean {
  return readSession(USER_SESSION_KEY) !== null
}

// ---------------------------------------------------------------------------
// Real accounts (registration / sign in / sign out)
// ---------------------------------------------------------------------------

function resetUserSessionCaches(): void {
  userSessionInFlight = null
  userRefreshInFlight = null
}

function rememberPendingGuest(guestId: string | null | undefined): void {
  try {
    if (guestId) localStorage.setItem(PENDING_GUEST_KEY, guestId)
    else localStorage.removeItem(PENDING_GUEST_KEY)
  } catch {
    /* noop */
  }
}

function readPendingGuest(): string | null {
  try {
    return localStorage.getItem(PENDING_GUEST_KEY)
  } catch {
    return null
  }
}

async function removeGuestAccount(guestId: string | null | undefined): Promise<void> {
  if (!guestId) return
  try {
    await api('/rest/v1/rpc/delete_guest_account', {
      method: 'POST',
      body: { p_guest: guestId }
    })
  } catch {
    /* Best effort: a stale guest must not block the real account. */
  } finally {
    if (readPendingGuest() === guestId) rememberPendingGuest(null)
  }
}

/**
 * Every guest identity this device may still own. A real sign-in can happen
 * after an anonymous session, after a sign-out replacement guest, or with an
 * id carried by the auth dialog — all of them must disappear.
 */
function collectGuestIds(...candidates: Array<string | null | undefined>): string[] {
  const ids = new Set<string>()
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.length > 0) ids.add(candidate)
  }
  return [...ids]
}

async function removeGuestAccounts(ids: string[]): Promise<void> {
  if (ids.length > 0) {
    await Promise.allSettled(ids.map((id) => removeGuestAccount(id)))
  }
  // A real account is now active: no pending guest should survive it.
  rememberPendingGuest(null)
}

function syncAdminFromProfile(profile: Profile, session: Session): void {
  if (profile.role === 'admin') {
    writeSession(ADMIN_SESSION_KEY, session)
  } else {
    // One active community account at a time: a non-admin sign-in must not
    // leave a previous admin session usable behind the panel gate.
    clearSession(ADMIN_SESSION_KEY)
  }
}

export async function registerUser(input: {
  nickname: string
  login: string
  password: string
  guestId?: string | null
}): Promise<Profile> {
  const login = normalizeLogin(input.login)
  if (!LOGIN_PATTERN.test(login)) {
    throw new CommunityError(
      'Логин должен быть от 3 до 24 символов: латиница, цифры, точка, дефис или подчёркивание'
    )
  }

  const res = await raw('/auth/v1/signup', {
    method: 'POST',
    headers: baseHeaders(),
    body: JSON.stringify({
      email: loginToEmail(login),
      password: input.password,
      data: {
        nickname: input.nickname.trim(),
        login,
        device_id: deviceId()
      }
    })
  })
  if (res.status !== 200 && res.status !== 201) {
    const message = authMessageOf(res.data, 'Не удалось зарегистрироваться')
    throw new CommunityError(registrationMessageOf(message), res.status)
  }

  const payload = (res.data ?? {}) as Record<string, unknown>
  let session: Session
  if (payload.access_token) {
    session = toSession(payload)
  } else {
    // Autoconfirm is on, so signup normally returns a session. If it does not,
    // try the password grant before giving up rather than asking for email.
    const signIn = await raw('/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: baseHeaders(),
      body: JSON.stringify({ email: loginToEmail(login), password: input.password })
    })
    if (signIn.status !== 200) {
      throw new CommunityError(
        'Аккаунт создан, но войти не удалось. Попробуйте войти вручную.',
        signIn.status
      )
    }
    session = toSession(signIn.data as Record<string, unknown>)
  }

  session.is_guest = false
  const previous = readSession(USER_SESSION_KEY)
  const guestIds = collectGuestIds(
    previous?.is_guest ? previous.user_id : null,
    input.guestId,
    readPendingGuest()
  )

  writeSession(USER_SESSION_KEY, session)
  resetUserSessionCaches()

  const profile = await ensureProfile()
  await removeGuestAccounts(guestIds)
  syncAdminFromProfile(profile, session)
  notifyProfileChanged()
  return profile
}

export async function signInUser(login: string, password: string): Promise<Profile> {
  const res = await raw('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: baseHeaders(),
    body: JSON.stringify({ email: loginToEmail(login), password })
  })
  if (res.status !== 200) {
    throw new CommunityError(authMessageOf(res.data, 'Неверный логин или пароль'), res.status)
  }
  const session = toSession(res.data as Record<string, unknown>)
  if (session.is_guest === undefined) session.is_guest = false

  const previous = readSession(USER_SESSION_KEY)
  const guestIds = collectGuestIds(
    previous?.is_guest ? previous.user_id : null,
    readPendingGuest()
  )

  writeSession(USER_SESSION_KEY, session)
  resetUserSessionCaches()

  const profile = await ensureProfile()
  await removeGuestAccounts(guestIds)
  syncAdminFromProfile(profile, session)
  notifyProfileChanged()
  return profile
}

export async function signOutUser(): Promise<void> {
  const current = readSession(USER_SESSION_KEY)
  if (current) {
    try {
      await raw('/auth/v1/logout', {
        method: 'POST',
        headers: baseHeaders(current.access_token)
      })
    } catch {
      /* Best effort: local sign-out always succeeds. */
    }
  }

  const admin = readSession(ADMIN_SESSION_KEY)
  if (current && admin && admin.user_id === current.user_id) clearSession(ADMIN_SESSION_KEY)
  clearSession(USER_SESSION_KEY)
  resetUserSessionCaches()

  try {
    const guest = await anonymousSession()
    // Keep track of the replacement guest so the next real sign-in removes it.
    rememberPendingGuest(guest.user_id)
  } catch {
    /* The next community request will retry creating a guest. */
  }
  notifyProfileChanged()
}


async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
  key = USER_SESSION_KEY
): Promise<T> {
  const run = async (session: Session): Promise<RawResult> =>
    raw(path, {
      method: init.method ?? 'GET',
      headers: {
        ...baseHeaders(session.access_token),
        ...(init.prefer ? { Prefer: init.prefer } : {})
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    })

  let sessionKey = key
  let session: Session | null
  if (key === ADMIN_SESSION_KEY) {
    const admin = readSession(ADMIN_SESSION_KEY)
    const user = readSession(USER_SESSION_KEY)
    if (admin && user && admin.user_id === user.user_id) {
      // The admin session was mirrored from the community login. Use the
      // community token so the two windows never rotate the same refresh
      // token independently (which would invalidate one of them).
      sessionKey = USER_SESSION_KEY
      session = await userSession()
    } else {
      session = admin
    }
  } else {
    session = await userSession()
  }
  if (!session) throw new CommunityError('Нужно войти в панель управления', 401)

  if (sessionKey === ADMIN_SESSION_KEY && session.expires_at < Date.now()) {
    session = await refreshSession(sessionKey, session)
  }

  let res = await run(session)
  if (res.status === 401) {
    if (sessionKey === ADMIN_SESSION_KEY) {
      session = await refreshSession(sessionKey, session)
    } else {
      session = await refreshUserSession(session)
    }
    res = await run(session)
  }

  if (res.status >= 400) {
    throw new CommunityError(messageOf(res.data, `Ошибка сообщества (${res.status})`), res.status)
  }
  return res.data as T
}

// ---------------------------------------------------------------------------
// Profile / presence
// ---------------------------------------------------------------------------

function randomNickname(): string {
  return `Гость-${Math.floor(1000 + Math.random() * 9000)}`
}

export async function ensureProfile(): Promise<Profile> {
  const session = await userSession()
  const rows = await api<Profile[]>(`/rest/v1/profiles?select=*&id=eq.${session.user_id}`)
  if (rows[0]) return rows[0]

  for (let attempt = 0; attempt < 4; attempt++) {
    const nickname = attempt === 0 ? randomNickname() : `${randomNickname()}-${attempt}`
    try {
      const created = await api<Profile[]>('/rest/v1/profiles', {
        method: 'POST',
        prefer: 'return=representation',
        body: { id: session.user_id, nickname }
      })
      if (created[0]) return created[0]
    } catch {
      await sleep(150)
    }
  }
  throw new CommunityError('Не удалось создать профиль сообщества')
}

export async function updateProfile(patch: {
  nickname?: string
  avatar?: string | null
}): Promise<Profile> {
  const session = await userSession()
  const rows = await api<Profile[]>(`/rest/v1/profiles?id=eq.${session.user_id}`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: patch
  })
  if (!rows[0]) throw new CommunityError('Не удалось сохранить профиль')
  notifyProfileChanged()
  return rows[0]
}

export async function touchPresence(version: string, os: string): Promise<void> {
  await api('/rest/v1/rpc/touch_presence', {
    method: 'POST',
    body: { p_version: version, p_os: os }
  })
}

export async function getStats(): Promise<CommunityStats> {
  return api<CommunityStats>('/rest/v1/rpc/community_stats', { method: 'POST', body: {} })
}

export async function getProfiles(): Promise<Profile[]> {
  return api<Profile[]>('/rest/v1/profiles?select=*&order=number.asc')
}

export async function getProfileMap(): Promise<Record<string, Profile>> {
  const profiles = await getProfiles()
  const map: Record<string, Profile> = {}
  for (const profile of profiles) map[profile.id] = profile
  return map
}

function compareVersions(a: string, b: string): number {
  const left = a.split(/[.\-+]/).map((part) => Number.parseInt(part, 10) || 0)
  const right = b.split(/[.\-+]/).map((part) => Number.parseInt(part, 10) || 0)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export async function getCommunityState(): Promise<CommunityState> {
  try {
    const [profile, stats, settings, announcements] = await Promise.all([
      ensureProfile(),
      getStats(),
      api<Array<{ grant_all_version: string | null }>>(
        '/rest/v1/app_settings?select=grant_all_version&id=eq.1'
      ),
      api<Announcement[]>(
        '/rest/v1/announcements?select=id,kind,body,image,created_at&active=eq.true&order=created_at.desc'
      )
    ])

    const own = profile.granted_version
    const global = settings[0]?.grant_all_version ?? null
    const granted =
      own && global
        ? compareVersions(own, global) >= 0
          ? own
          : global
        : (own ?? global)

    return {
      online: true,
      userId: profile.number,
      totalUsers: stats.total,
      onlineUsers: stats.online,
      topics: stats.topics ?? 0,
      solved: stats.solved ?? 0,
      blocked: profile.blocked,
      grantedVersion: granted,
      announcement:
        announcements.find((item) => item.kind === 'announcement')?.body ?? null,
      announcementImage:
        announcements.find((item) => item.kind === 'announcement')?.image ?? null,
      ad: announcements.find((item) => item.kind === 'ad')?.body ?? null,
      updatedAt: Date.now()
    }
  } catch (error) {
    return {
      online: false,
      userId: null,
      totalUsers: 0,
      onlineUsers: 0,
      topics: 0,
      solved: 0,
      blocked: false,
      grantedVersion: null,
      announcement: null,
      announcementImage: null,
      ad: null,
      error: error instanceof Error ? error.message : String(error),
      updatedAt: Date.now()
    }
  }
}

// ---------------------------------------------------------------------------
// Discussions
// ---------------------------------------------------------------------------

/** Latest active announcement, used by the launch popup. */
export async function getActiveAnnouncement(): Promise<ActiveAnnouncement | null> {
  try {
    if (!readSession(USER_SESSION_KEY)) await ensureProfile()
    const rows = await api<ActiveAnnouncement[]>(
      '/rest/v1/announcements?select=id,body,image,created_at&kind=eq.announcement&active=eq.true&order=created_at.desc&limit=1'
    )
    return rows[0] ?? null
  } catch {
    return null
  }
}

export async function listTopics(): Promise<Topic[]> {
  return api<Topic[]>(
    '/rest/v1/discussions?select=*&order=is_pinned.desc,likes.desc,created_at.desc&limit=300'
  )
}

export async function getTopic(id: number): Promise<Topic | null> {
  const rows = await api<Topic[]>(`/rest/v1/discussions?select=*&id=eq.${id}`)
  return rows[0] ?? null
}

export async function listComments(topicId: number): Promise<Comment[]> {
  return api<Comment[]>(
    `/rest/v1/comments?select=*&topic_id=eq.${topicId}&order=is_answer.desc,created_at.asc`
  )
}

export async function createTopic(input: {
  category: Topic['category']
  title: string
  body: string
  image?: string | null
  tags: string[]
}): Promise<Topic> {
  const session = await userSession()
  const rows = await api<Topic[]>('/rest/v1/discussions', {
    method: 'POST',
    prefer: 'return=representation',
    body: { ...input, author: session.user_id }
  })
  if (!rows[0]) throw new CommunityError('Не удалось создать тему')
  return rows[0]
}

export async function createComment(topicId: number, body: string): Promise<Comment> {
  const session = await userSession()
  const rows = await api<Comment[]>('/rest/v1/comments', {
    method: 'POST',
    prefer: 'return=representation',
    body: { topic_id: topicId, author: session.user_id, body }
  })
  if (!rows[0]) throw new CommunityError('Не удалось отправить комментарий')
  return rows[0]
}

export async function deleteTopic(id: number): Promise<void> {
  await api(`/rest/v1/discussions?id=eq.${id}`, { method: 'DELETE' })
}

export async function deleteComment(id: number): Promise<void> {
  await api(`/rest/v1/comments?id=eq.${id}`, { method: 'DELETE' })
}

export async function myTopicLikes(): Promise<Set<number>> {
  const session = await userSession()
  const rows = await api<Array<{ topic_id: number }>>(
    `/rest/v1/discussion_likes?select=topic_id&user_id=eq.${session.user_id}`
  )
  return new Set(rows.map((row) => row.topic_id))
}

export async function myCommentLikes(): Promise<Set<number>> {
  const session = await userSession()
  const rows = await api<Array<{ comment_id: number }>>(
    `/rest/v1/comment_likes?select=comment_id&user_id=eq.${session.user_id}`
  )
  return new Set(rows.map((row) => row.comment_id))
}

export async function likeTopic(id: number, liked: boolean): Promise<void> {
  const session = await userSession()
  if (liked) {
    await api('/rest/v1/discussion_likes', {
      method: 'POST',
      body: { topic_id: id, user_id: session.user_id }
    })
  } else {
    await api(`/rest/v1/discussion_likes?topic_id=eq.${id}&user_id=eq.${session.user_id}`, {
      method: 'DELETE'
    })
  }
}

export async function likeComment(id: number, liked: boolean): Promise<void> {
  const session = await userSession()
  if (liked) {
    await api('/rest/v1/comment_likes', {
      method: 'POST',
      body: { comment_id: id, user_id: session.user_id }
    })
  } else {
    await api(`/rest/v1/comment_likes?comment_id=eq.${id}&user_id=eq.${session.user_id}`, {
      method: 'DELETE'
    })
  }
}

export async function markSolution(topicId: number, commentId: number): Promise<void> {
  await api('/rest/v1/rpc/mark_solution', {
    method: 'POST',
    body: { p_topic: topicId, p_comment: commentId }
  })
}

export async function incrementViews(topicId: number): Promise<void> {
  await api('/rest/v1/rpc/increment_views', { method: 'POST', body: { p_topic: topicId } })
}

export async function reportTarget(
  type: 'topic' | 'comment',
  id: number,
  reason: string
): Promise<void> {
  const session = await userSession()
  await api('/rest/v1/reports', {
    method: 'POST',
    body: { target_type: type, target_id: id, reporter: session.user_id, reason }
  })
}

// ---------------------------------------------------------------------------
// Bug reports
// ---------------------------------------------------------------------------

export async function submitBugReport(input: {
  message: string
  contact?: string
  version: string
  os: string
  module: string
  logTail: string
}): Promise<void> {
  const session = await userSession()
  await api('/rest/v1/bug_reports', {
    method: 'POST',
    body: {
      author: session.user_id,
      message: input.message,
      contact: input.contact ?? null,
      version: input.version,
      os: input.os,
      module: input.module,
      log_tail: input.logTail
    }
  })
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export function adminSession(): Session | null {
  return readSession(ADMIN_SESSION_KEY)
}

export function adminSignOut(): void {
  clearSession(ADMIN_SESSION_KEY)
}

/**
 * Resolves the signed-in admin. The common path is a community sign-in through
 * the shared auth dialog; the admin session is then mirrored automatically.
 * A stale admin session is discarded, and a community session is used as a
 * fallback so the panel opens without a second password prompt.
 */
export async function adminMe(): Promise<Profile | null> {
  const admin = readSession(ADMIN_SESSION_KEY)
  if (admin) {
    try {
      const rows = await api<Profile[]>(
        `/rest/v1/profiles?select=*&id=eq.${admin.user_id}`,
        {},
        ADMIN_SESSION_KEY
      )
      const profile = rows[0]
      if (profile && profile.role === 'admin') return profile
    } catch {
      /* fall through to the community session */
    }
    clearSession(ADMIN_SESSION_KEY)
  }

  if (!readSession(USER_SESSION_KEY)) return null
  const session = await userSession()
  const rows = await api<Profile[]>(`/rest/v1/profiles?select=*&id=eq.${session.user_id}`)
  const profile = rows[0]
  if (!profile || profile.role !== 'admin') return null
  writeSession(ADMIN_SESSION_KEY, session)
  return profile
}

/**
 * Admin access for the settings card. The card must appear only when the
 * account currently signed into the community itself has admin rights.
 */
export async function communityAdminProfile(): Promise<Profile | null> {
  if (!readSession(USER_SESSION_KEY)) return null
  const session = await userSession()
  const rows = await api<Profile[]>(`/rest/v1/profiles?select=*&id=eq.${session.user_id}`)
  const profile = rows[0]
  if (!profile || profile.role !== 'admin') return null
  return profile
}

export async function adminListProfiles(): Promise<Profile[]> {
  return api<Profile[]>('/rest/v1/profiles?select=*&order=number.asc', {}, ADMIN_SESSION_KEY)
}

export async function adminUpdateProfile(
  id: string,
  patch: Partial<
    Pick<
      Profile,
      | 'role'
      | 'badges'
      | 'blocked'
      | 'granted_version'
      | 'nickname'
      | 'avatar'
      | 'number'
      | 'custom_role'
      | 'custom_role_color'
    >
  >
): Promise<void> {
  await api(`/rest/v1/profiles?id=eq.${id}`, {
    method: 'PATCH',
    body: patch
  }, ADMIN_SESSION_KEY)
}

export async function adminDeleteProfile(id: string): Promise<void> {
  await api(`/rest/v1/profiles?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminListTopics(): Promise<Topic[]> {
  return api<Topic[]>(
    '/rest/v1/discussions?select=*&order=is_approved.asc,created_at.desc&limit=300',
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminGetTopic(id: number): Promise<Topic | null> {
  const rows = await api<Topic[]>(
    `/rest/v1/discussions?select=*&id=eq.${id}`,
    {},
    ADMIN_SESSION_KEY
  )
  return rows[0] ?? null
}

export async function adminListTopicComments(topicId: number): Promise<Comment[]> {
  return api<Comment[]>(
    `/rest/v1/comments?select=*&topic_id=eq.${topicId}&order=is_answer.desc,created_at.asc`,
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminUpdateTopic(
  id: number,
  patch: Partial<
    Pick<
      Topic,
      'is_approved' | 'is_hidden' | 'is_pinned' | 'is_solved' | 'title' | 'body' | 'tags' | 'category' | 'image'
    >
  >
): Promise<void> {
  await api(`/rest/v1/discussions?id=eq.${id}`, { method: 'PATCH', body: patch }, ADMIN_SESSION_KEY)
}

export async function adminDeleteTopic(id: number): Promise<void> {
  await api(`/rest/v1/discussions?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminListComments(): Promise<Comment[]> {
  return api<Comment[]>(
    '/rest/v1/comments?select=*&order=is_approved.asc,created_at.desc&limit=300',
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminUpdateComment(
  id: number,
  patch: Partial<Pick<Comment, 'is_approved' | 'is_hidden' | 'is_answer' | 'body'>>
): Promise<void> {
  await api(`/rest/v1/comments?id=eq.${id}`, { method: 'PATCH', body: patch }, ADMIN_SESSION_KEY)
}

export async function adminDeleteComment(id: number): Promise<void> {
  await api(`/rest/v1/comments?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminListReports(): Promise<Report[]> {
  return api<Report[]>('/rest/v1/reports?select=*&order=created_at.desc&limit=200', {}, ADMIN_SESSION_KEY)
}

export async function adminDeleteReport(id: number): Promise<void> {
  await api(`/rest/v1/reports?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminListBugReports(): Promise<BugReport[]> {
  return api<BugReport[]>(
    '/rest/v1/bug_reports?select=*&order=created_at.desc&limit=200',
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminUpdateBugReport(
  id: number,
  status: BugReport['status']
): Promise<void> {
  await api(`/rest/v1/bug_reports?id=eq.${id}`, { method: 'PATCH', body: { status } }, ADMIN_SESSION_KEY)
}

export async function adminListAnnouncements(): Promise<Announcement[]> {
  return api<Announcement[]>(
    '/rest/v1/announcements?select=*&order=created_at.desc&limit=100',
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminCreateAnnouncement(
  kind: Announcement['kind'],
  body: string,
  image?: string | null
): Promise<void> {
  await api(
    '/rest/v1/announcements',
    { method: 'POST', body: { kind, body, image: image ?? null } },
    ADMIN_SESSION_KEY
  )
}

export async function adminToggleAnnouncement(id: number, active: boolean): Promise<void> {
  await api(`/rest/v1/announcements?id=eq.${id}`, { method: 'PATCH', body: { active } }, ADMIN_SESSION_KEY)
}

export async function adminDeleteAnnouncement(id: number): Promise<void> {
  await api(`/rest/v1/announcements?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminGetGrantAll(): Promise<string | null> {
  const rows = await api<Array<{ grant_all_version: string | null }>>(
    '/rest/v1/app_settings?select=grant_all_version&id=eq.1',
    {},
    ADMIN_SESSION_KEY
  )
  return rows[0]?.grant_all_version ?? null
}

export async function adminSetGrantAll(version: string | null): Promise<void> {
  await api(
    '/rest/v1/app_settings?id=eq.1',
    { method: 'PATCH', body: { grant_all_version: version } },
    ADMIN_SESSION_KEY
  )
}

export async function adminListFeatures(): Promise<FeatureRequest[]> {
  return api<FeatureRequest[]>(
    '/rest/v1/feature_requests?select=*&order=votes.desc,created_at.desc',
    {},
    ADMIN_SESSION_KEY
  )
}

export async function adminUpsertFeature(input: {
  id?: number
  title: string
  description: string
  status: FeatureRequest['status']
}): Promise<void> {
  if (input.id) {
    await api(
      `/rest/v1/feature_requests?id=eq.${input.id}`,
      {
        method: 'PATCH',
        body: { title: input.title, description: input.description, status: input.status }
      },
      ADMIN_SESSION_KEY
    )
    return
  }
  await api(
    '/rest/v1/feature_requests',
    { method: 'POST', body: input },
    ADMIN_SESSION_KEY
  )
}

export async function adminDeleteFeature(id: number): Promise<void> {
  await api(`/rest/v1/feature_requests?id=eq.${id}`, { method: 'DELETE' }, ADMIN_SESSION_KEY)
}

export async function adminListFeatureVotes(): Promise<Record<number, number>> {
  const rows = await api<Array<{ request_id: number }>>(
    '/rest/v1/feature_votes?select=request_id',
    {},
    ADMIN_SESSION_KEY
  )
  const map: Record<number, number> = {}
  for (const row of rows) map[row.request_id] = (map[row.request_id] ?? 0) + 1
  return map
}

// ---------------------------------------------------------------------------
// Helpers shared by the UI
// ---------------------------------------------------------------------------

export function isLink(text: string): boolean {
  return /(https?:\/\/|www\.|t\.me\/|tg:\/\/|[a-z0-9][a-z0-9-]*\.(ru|com|net|org|io|me|tv|gg|app|dev|info|xyz|site|online|pro|link|club|top|su|by|kz|ua|co|cc|ws)([/?#]|\b)|@[a-z0-9_]{5,})/i.test(
    text
  )
}

export const BADGE_META: Record<string, { label: string; className: string }> = {
  admin: {
    label: 'Администратор',
    className: 'border-foreground/25 bg-foreground/[0.10] text-foreground'
  },
  moderator: {
    label: 'Модератор',
    className: 'border-foreground/20 bg-foreground/[0.075] text-foreground/90'
  },
  helper: {
    label: 'Помощник',
    className: 'border-foreground/15 bg-foreground/[0.055] text-foreground/80'
  },
  veteran: {
    label: 'Ветеран',
    className: 'border-foreground/15 bg-foreground/[0.05] text-foreground/80'
  },
  top: {
    label: 'Топ автор',
    className: 'border-foreground/20 bg-foreground/[0.07] text-foreground'
  },
  tester: {
    label: 'Тестировщик',
    className: 'border-foreground/15 bg-foreground/[0.05] text-foreground/80'
  }
}

export interface DisplayBadge {
  key: string
  label: string
  className: string
  style?: {
    borderColor: string
    backgroundColor: string
    color: string
  }
}

const CUSTOM_ROLE_FALLBACK = '#ffffff'

export function normalizeRoleColor(value: string | null | undefined): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : CUSTOM_ROLE_FALLBACK
}

/**
 * A custom role keeps its chosen colour while staying legible in both themes:
 * the hue is mixed with the current foreground for text and borders instead of
 * being painted raw on an unknown surface.
 */
export function customRoleStyle(color: string | null | undefined): NonNullable<DisplayBadge['style']> {
  const safe = normalizeRoleColor(color)
  return {
    borderColor: `color-mix(in oklab, ${safe} 46%, var(--foreground))`,
    backgroundColor: `color-mix(in oklab, ${safe} 14%, transparent)`,
    color: `color-mix(in oklab, ${safe} 58%, var(--foreground))`
  }
}

export function autoBadges(profile: Profile): string[] {
  const badges = new Set(profile.badges ?? [])
  const created = Date.parse(profile.created_at)
  const ageDays = Number.isFinite(created) ? (Date.now() - created) / 86_400_000 : 0
  if (ageDays >= 30) badges.add('veteran')
  if (profile.solutions >= 3) badges.add('helper')
  if (profile.likes_received >= 10) badges.add('top')
  if (profile.role === 'admin') badges.add('admin')
  if (profile.role === 'moderator') badges.add('moderator')
  return [...badges]
}

export function displayBadges(profile: Profile, limit = 3): DisplayBadge[] {
  const order = ['custom', 'admin', 'moderator', 'helper', 'top', 'veteran', 'tester']
  const items: DisplayBadge[] = autoBadges(profile)
    .filter((key) => key in BADGE_META)
    .sort((a, b) => {
      const ai = order.indexOf(a)
      const bi = order.indexOf(b)
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)
    })
    .map((key) => ({
      key,
      label: BADGE_META[key]?.label ?? key,
      className: BADGE_META[key]?.className ?? 'border-border/70 bg-foreground/[0.04] text-muted-foreground'
    }))

  if (profile.custom_role) {
    items.unshift({
      key: 'custom',
      label: profile.custom_role,
      className: 'border',
      style: customRoleStyle(profile.custom_role_color)
    })
  }

  return items.slice(0, limit)
}

export function timeAgo(value: string): string {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return ''
  const diff = Math.max(0, Date.now() - time)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'только что'
  if (minutes < 60) return `${minutes} мин назад`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ч назад`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} дн назад`
  return new Date(time).toLocaleDateString('ru-RU')
}
