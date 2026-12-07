import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BadgeCheck,
  Ban,
  Bug,
  CheckCircle2,
  Copy,
  Eye,
  Flag,
  Gift,
  ImagePlus,
  Inbox,
  Loader2,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Pin,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { toast } from 'sonner'
import BasePage from '@renderer/components/base/base-page'
import CommunityAvatar from '@renderer/components/community-avatar'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import {
  COMMUNITY_PROFILE_EVENT,
  adminCreateAnnouncement,
  adminDeleteAnnouncement,
  adminDeleteComment,
  adminDeleteProfile,
  adminDeleteReport,
  adminDeleteTopic,
  adminGetGrantAll,
  adminGetTopic,
  adminListAnnouncements,
  adminListBugReports,
  adminListComments,
  adminListProfiles,
  adminListReports,
  adminListTopicComments,
  adminListTopics,
  adminMe,
  adminSetGrantAll,
  adminSignOut,
  adminToggleAnnouncement,
  adminUpdateBugReport,
  adminUpdateComment,
  adminUpdateProfile,
  adminUpdateTopic,
  displayBadges,
  normalizeRoleColor,
  timeAgo,
  type Announcement,
  type BugReport,
  type Comment,
  type Profile,
  type Report,
  type Topic
} from '@renderer/lib/community'
import { openAuthDialog } from '@renderer/components/auth-dialog'
import { imageFileToDataUrl } from '@renderer/lib/image'
import { writeClipboard } from '@renderer/utils/ipc'

type AdminTab =
  | 'overview'
  | 'users'
  | 'topics'
  | 'comments'
  | 'reports'
  | 'bugs'
  | 'announcements'

const TABS: Array<{ key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Обзор', icon: Activity },
  { key: 'users', label: 'Пользователи', icon: Users },
  { key: 'topics', label: 'Темы', icon: MessagesSquare },
  { key: 'comments', label: 'Ответы', icon: MessageCircle },
  { key: 'reports', label: 'Жалобы', icon: Flag },
  { key: 'bugs', label: 'Баг-репорты', icon: Bug },
  { key: 'announcements', label: 'Объявления', icon: Megaphone }
]

const AVAILABLE_BADGES = ['helper', 'veteran', 'top', 'tester', 'moderator'] as const

const formatDate = (value: string | number): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const Pill: React.FC<{
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}> = ({ children, className, style }) => (
  <span
    style={style}
    className={cn('rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold', className)}
  >
    {children}
  </span>
)

const AdminPage: React.FC = () => {
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Profile | null>(null)
  const [checking, setChecking] = useState(false)

  const check = useCallback(async (): Promise<void> => {
    setChecking(true)
    try {
      const profile = await adminMe()
      setMe(profile && profile.role === 'admin' ? profile : null)
    } catch {
      setMe(null)
    } finally {
      setReady(true)
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void check()
    const handleProfileChange = (): void => {
      void check()
    }
    window.addEventListener(COMMUNITY_PROFILE_EVENT, handleProfileChange)
    return () => window.removeEventListener(COMMUNITY_PROFILE_EVENT, handleProfileChange)
  }, [check])

  if (!ready) {
    return (
      <BasePage title="Netlyfly Admin">
        <div className="flex h-full items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          <span className="text-[13px]">Проверяем доступ…</span>
        </div>
      </BasePage>
    )
  }

  if (!me) {
    return (
      <BasePage title="Netlyfly Admin" subtitle="Панель управления">
        <div className="flex min-h-full items-center justify-center px-5 py-10">
          <div className="w-full max-w-md">
            <div className="nexus-glass rounded-3xl p-6 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-foreground/30 bg-foreground/10">
                <Shield className="size-7 text-foreground" />
              </span>
              <div className="nexus-eyebrow mt-4">NETLYFLY · ADMIN</div>
              <h1 className="mt-1.5 text-[22px] font-semibold tracking-tight">Панель управления</h1>
              <p className="mx-auto mt-2 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">
                Доступ открыт аккаунтам с правами администратора. Войдите через общее окно входа — права
                проверяются на сервере, а пароль не хранится в приложении.
              </p>

              <Button
                className="mt-5 w-full rounded-xl"
                disabled={checking}
                onClick={() => openAuthDialog('signin')}
              >
                {checking ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                Войти
              </Button>
              <Button
                variant="ghost"
                className="mt-1 w-full rounded-xl text-muted-foreground"
                disabled={checking}
                onClick={() => void check()}
              >
                <RefreshCw className={cn('size-4', checking && 'animate-spin')} />
                Проверить доступ
              </Button>
            </div>
          </div>
        </div>
      </BasePage>
    )
  }

  return <AdminDashboard me={me} onSignOut={() => { adminSignOut(); setMe(null) }} />
}

const AdminDashboard: React.FC<{ me: Profile; onSignOut: () => void }> = ({ me, onSignOut }) => {
  const [tab, setTab] = useState<AdminTab>('overview')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [bugs, setBugs] = useState<BugReport[]>([])
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [grantAll, setGrantAll] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [openTopicId, setOpenTopicId] = useState<number | null>(null)

  const load = useCallback(async (silent = false): Promise<void> => {
    if (!silent) setRefreshing(true)
    try {
      const results = await Promise.allSettled([
        adminListProfiles(),
        adminListTopics(),
        adminListComments(),
        adminListReports(),
        adminListBugReports(),
        adminListAnnouncements(),
        adminGetGrantAll()
      ])
      const take = <T,>(index: number): T | undefined =>
        results[index].status === 'fulfilled' ? (results[index] as PromiseFulfilledResult<T>).value : undefined
      const users = take<Profile[]>(0)
      if (users) setProfiles(users)
      const topicList = take<Topic[]>(1)
      if (topicList) setTopics(topicList)
      const commentList = take<Comment[]>(2)
      if (commentList) setComments(commentList)
      const reportList = take<Report[]>(3)
      if (reportList) setReports(reportList)
      const bugList = take<BugReport[]>(4)
      if (bugList) setBugs(bugList)
      const announcementList = take<Announcement[]>(5)
      if (announcementList) setAnnouncements(announcementList)
      const grant = take<string | null>(6)
      if (grant !== undefined) setGrantAll(grant ?? '')
      const failed = results.filter((item) => item.status === 'rejected')
      setError(failed.length > 0 ? 'Часть данных не загрузилась. Проверьте права и соединение.' : null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const run = useCallback(
    async (key: string, action: () => Promise<unknown>, success: string): Promise<void> => {
      setBusy(key)
      try {
        await action()
        toast.success(success)
        await load(true)
      } catch (caught) {
        toast.error('Действие не выполнено', {
          description: caught instanceof Error ? caught.message : String(caught)
        })
      } finally {
        setBusy(null)
      }
    },
    [load]
  )

  const counts = useMemo(
    () => ({
      pendingTopics: topics.filter((item) => !item.is_approved).length,
      pendingComments: comments.filter((item) => !item.is_approved).length,
      hidden: topics.filter((item) => item.is_hidden).length,
      reports: reports.length,
      newBugs: bugs.filter((item) => item.status === 'new').length
    }),
    [topics, comments, reports, bugs]
  )

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return profiles
    return profiles.filter(
      (profile) =>
        profile.nickname.toLowerCase().includes(q) ||
        String(profile.number).includes(q) ||
        profile.id.toLowerCase().includes(q) ||
        (profile.device_id ?? '').toLowerCase().includes(q)
    )
  }, [profiles, search])

  const header = (
    <div className="flex items-center gap-1">
      <span className="hidden rounded-full border border-foreground/30 bg-foreground/10 px-2.5 py-1 text-[10px] font-semibold text-foreground sm:inline">
        {me.nickname} · администратор
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="rounded-full"
        disabled={refreshing}
        onClick={() => void load()}
      >
        <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
        Обновить
      </Button>
      <Button size="sm" variant="ghost" className="rounded-full text-muted-foreground" onClick={onSignOut}>
        <X className="size-3.5" />
        Выйти
      </Button>
    </div>
  )

  return (
    <BasePage title="Netlyfly Admin" subtitle="Полное управление сообществом" header={header}>
      <div className="mx-auto w-full max-w-6xl px-5 pb-16 pt-6">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="nexus-eyebrow">NETLYFLY · ADMIN</div>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.035em]">
              Панель управления
            </h1>
            <p className="mt-2 max-w-2xl text-[11.5px] leading-relaxed text-muted-foreground">
              Пользователи, темы, ответы, жалобы, баг-репорты и объявления. Все действия подтверждаются
              сервером через RLS — панель не доверяет клиенту.
            </p>
          </div>
          {error && (
            <span className="rounded-full border border-foreground/30 bg-foreground/10 px-3 py-1.5 text-[10.5px] text-foreground">
              {error}
            </span>
          )}
        </header>

        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Stat icon={Users} label="Пользователи" value={profiles.length} />
          <Stat icon={Activity} label="Онлайн" value={profiles.filter((p) => Date.now() - Date.parse(p.last_seen) < 300_000).length} />
          <Stat icon={MessagesSquare} label="Темы" value={topics.length} />
          <Stat icon={Flag} label="Жалобы" value={counts.reports} accent="text-foreground" />
          <Stat icon={Bug} label="Новые баги" value={counts.newBugs} accent="text-foreground" />
        </div>

        <nav className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-border/60 bg-foreground/[0.02] p-1.5">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
                tab === key
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </nav>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span className="text-[12px]">Загружаем данные…</span>
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-3">
                <section className="nexus-glass rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Gift className="size-4 text-muted-foreground" />
                      <h2 className="text-[13px] font-semibold">Доступ ко всем функциям</h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        value={grantAll}
                        onChange={(event) => setGrantAll(event.target.value)}
                        placeholder="Версия, например 1.0.1"
                        className="h-8 w-40"
                      />
                      <Button
                        size="sm"
                        className="rounded-full"
                        disabled={busy !== null}
                        onClick={() =>
                          void run('grant-all', () => adminSetGrantAll(grantAll.trim() || null), 'Доступ обновлён')
                        }
                      >
                        {busy === 'grant-all' ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                        Сохранить
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                    Укажите минимальную версию, с которой открыт полный доступ. Пустое поле снимает глобальное
                    ограничение.
                  </p>
                </section>

                <section className="grid gap-2 sm:grid-cols-2">
                  <QueueCard
                    title="Темы на модерации"
                    value={counts.pendingTopics}
                    onClick={() => setTab('topics')}
                    icon={MessagesSquare}
                  />
                  <QueueCard
                    title="Ответы на модерации"
                    value={counts.pendingComments}
                    onClick={() => setTab('comments')}
                    icon={MessageCircle}
                  />
                  <QueueCard
                    title="Открытые жалобы"
                    value={counts.reports}
                    onClick={() => setTab('reports')}
                    icon={Flag}
                  />
                </section>

                <section className="rounded-2xl border border-border/60 bg-foreground/[0.02] p-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-foreground/80" />
                    <h2 className="text-[13px] font-semibold">Безопасность</h2>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    В open-source сборке нет секретного ключа Supabase. Клиент использует только публичный ключ,
                    все ограничения выполняются в Postgres. Удаление и модерация доступны только аккаунтам с
                    ролью администратора. Панель не хранит пароль — после перезапуска окна потребуется войти снова.
                  </p>
                </section>
              </div>
            )}

            {tab === 'users' && (
              <section className="nexus-glass overflow-hidden rounded-2xl">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Users className="size-4 text-muted-foreground" />
                    <h2 className="text-[13px] font-semibold">Пользователи</h2>
                    <Pill className="border-border/60 text-muted-foreground">{filteredUsers.length}</Pill>
                  </div>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/70" />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Ник, #, UID, device"
                      className="h-8 w-56 pl-8"
                    />
                  </div>
                </div>

                <div className="max-h-[560px] overflow-auto custom-scrollbar">
                  {filteredUsers.map((profile) => {
                    const badges = new Set(profile.badges ?? [])
                    return (
                      <div key={profile.id} className="border-t border-border/50 px-4 py-3 first:border-t-0">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <CommunityAvatar profile={profile} size="md" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-[12.5px] font-semibold">{profile.nickname}</span>
                                <span className="text-[10px] text-muted-foreground">#{profile.number}</span>
                                <Pill
                                  className={cn(
                                    profile.role === 'admin'
                                      ? 'border-foreground/30 bg-foreground/[0.12] text-foreground'
                                      : profile.role === 'moderator'
                                        ? 'border-foreground/20 bg-foreground/[0.08] text-foreground/90'
                                        : 'border-border/60 text-muted-foreground'
                                  )}
                                >
                                  {profile.role}
                                </Pill>
                                {profile.blocked && (
                                  <Pill className="border-foreground/30 bg-foreground/10 text-foreground">
                                    заблокирован
                                  </Pill>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {displayBadges(profile, 6).map((badge) => (
                                  <Pill key={badge.key} className={badge.className} style={badge.style}>
                                    {badge.label}
                                  </Pill>
                                ))}
                              </div>
                              <div className="mt-1 text-[9.5px] text-muted-foreground">
                                {profile.device_id ?? 'device неизвестен'} · {profile.version ?? '—'} ·{' '}
                                {profile.os ?? '—'} · был {timeAgo(profile.last_seen)}
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <UserNumberEditor
                                  value={profile.number}
                                  disabled={busy !== null}
                                  onSave={(number) =>
                                    void run(
                                      `number-${profile.id}`,
                                      () => adminUpdateProfile(profile.id, { number }),
                                      `ID изменён на #${number}`
                                    )
                                  }
                                />
                                <UserFieldEditor
                                  label="Ник"
                                  value={profile.nickname}
                                  minLength={2}
                                  maxLength={24}
                                  disabled={busy !== null}
                                  onSave={(nickname) =>
                                    void run(
                                      `nickname-${profile.id}`,
                                      () => adminUpdateProfile(profile.id, { nickname }),
                                      'Ник изменён'
                                    )
                                  }
                                />
                                <UserFieldEditor
                                  label="Роль"
                                  value={profile.custom_role ?? ''}
                                  placeholder="кастомная роль"
                                  allowEmpty
                                  minLength={2}
                                  maxLength={32}
                                  disabled={busy !== null}
                                  onSave={(value) =>
                                    void run(
                                      `custom-role-${profile.id}`,
                                      () => adminUpdateProfile(profile.id, { custom_role: value || null }),
                                      'Кастомная роль обновлена'
                                    )
                                  }
                                />
                                <UserRoleColorEditor
                                  value={profile.custom_role_color}
                                  disabled={busy !== null}
                                  onSave={(value) =>
                                    void run(
                                      `custom-role-color-${profile.id}`,
                                      () => adminUpdateProfile(profile.id, { custom_role_color: value }),
                                      'Цвет роли обновлён'
                                    )
                                  }
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {(['user', 'moderator', 'admin'] as const).map((role) => (
                              <Button
                                key={role}
                                size="xs"
                                variant={profile.role === role ? 'default' : 'outline'}
                                className="rounded-full"
                                disabled={busy !== null || profile.id === me.id}
                                onClick={() =>
                                  void run(
                                    `role-${profile.id}-${role}`,
                                    () => adminUpdateProfile(profile.id, { role }),
                                    `Роль: ${role}`
                                  )
                                }
                              >
                                {role}
                              </Button>
                            ))}
                            <Button
                              size="xs"
                              variant="outline"
                              className="rounded-full"
                              disabled={busy !== null}
                              onClick={() => {
                                const next = badges.has('moderator')
                                  ? [...badges].filter((item) => item !== 'moderator')
                                  : [...badges, 'moderator']
                                void run(
                                  `badge-mod-${profile.id}`,
                                  () => adminUpdateProfile(profile.id, { badges: next }),
                                  'Бейджи обновлены'
                                )
                              }}
                            >
                              <BadgeCheck className="size-3" />
                              модер
                            </Button>
                            {AVAILABLE_BADGES.filter((badge) => badge !== 'moderator').map((badge) => (
                              <Button
                                key={badge}
                                size="xs"
                                variant={badges.has(badge) ? 'secondary' : 'ghost'}
                                className="rounded-full"
                                disabled={busy !== null}
                                onClick={() => {
                                  const next = badges.has(badge)
                                    ? [...badges].filter((item) => item !== badge)
                                    : [...badges, badge]
                                  void run(
                                    `badge-${badge}-${profile.id}`,
                                    () => adminUpdateProfile(profile.id, { badges: next }),
                                    'Бейджи обновлены'
                                  )
                                }}
                              >
                                {badge}
                              </Button>
                            ))}
                            <Button
                              size="xs"
                              variant="outline"
                              className="rounded-full"
                              disabled={busy !== null || profile.id === me.id}
                              onClick={() =>
                                void run(
                                  `block-${profile.id}`,
                                  async () => {
                                    const next = profiles.map((item) =>
                                      item.id === profile.id ? { ...item, blocked: !item.blocked } : item
                                    )
                                    setProfiles(next)
                                    await adminUpdateProfile(profile.id, { blocked: !profile.blocked })
                                  },
                                  profile.blocked ? 'Пользователь разблокирован' : 'Пользователь заблокирован'
                                )
                              }
                            >
                              {profile.blocked ? <ShieldCheck className="size-3" /> : <Ban className="size-3" />}
                              {profile.blocked ? 'разблокировать' : 'блок'}
                            </Button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              className="rounded-full text-destructive"
                              disabled={busy !== null || profile.id === me.id}
                              onClick={() => {
                                if (!window.confirm(`Удалить профиль ${profile.nickname}? Публикации тоже удалятся.`)) return
                                void run(
                                  `delete-${profile.id}`,
                                  () => adminDeleteProfile(profile.id),
                                  'Профиль удалён'
                                )
                              }}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                  {filteredUsers.length === 0 && (
                    <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Никого не найдено.</p>
                  )}
                </div>
              </section>
            )}

            {tab === 'topics' && (
              openTopicId !== null ? (
                <AdminTopicDetail
                  topicId={openTopicId}
                  profiles={profiles}
                  busy={busy}
                  run={run}
                  onClose={() => setOpenTopicId(null)}
                  onChanged={() => void load(true)}
                />
              ) : (
                <ModerationList
                  title="Темы обсуждений"
                  items={topics}
                  empty="Тем пока нет"
                  render={(topic) => (
                    <ModerationRow
                      key={topic.id}
                      title={topic.title}
                      subtitle={`${topic.category} · ${topic.likes}❤️ · ${topic.views}👁 · ${topic.is_solved ? 'решено' : 'без решения'}`}
                      body={topic.body}
                      approved={topic.is_approved}
                      hidden={topic.is_hidden}
                      pinned={topic.is_pinned}
                      createdAt={topic.created_at}
                      busy={busy}
                      onOpen={() => setOpenTopicId(topic.id)}
                      onApprove={() =>
                        void run(`topic-approve-${topic.id}`, () => adminUpdateTopic(topic.id, { is_approved: true }), 'Тема одобрена')
                      }
                      onToggleHidden={() =>
                        void run(
                          `topic-hide-${topic.id}`,
                          () => adminUpdateTopic(topic.id, { is_hidden: !topic.is_hidden }),
                          topic.is_hidden ? 'Тема показана' : 'Тема скрыта'
                        )
                      }
                      onPin={() =>
                        void run(
                          `topic-pin-${topic.id}`,
                          () => adminUpdateTopic(topic.id, { is_pinned: !topic.is_pinned }),
                          topic.is_pinned ? 'Тема откреплена' : 'Тема закреплена'
                        )
                      }
                      onSolve={() =>
                        void run(
                          `topic-solve-${topic.id}`,
                          () => adminUpdateTopic(topic.id, { is_solved: !topic.is_solved }),
                          topic.is_solved ? 'Метка решения снята' : 'Тема отмечена решённой'
                        )
                      }
                      onDelete={() => {
                        if (!window.confirm('Удалить тему со всеми ответами?')) return
                        void run(`topic-delete-${topic.id}`, () => adminDeleteTopic(topic.id), 'Тема удалена')
                      }}
                    />
                  )}
                />
              )
            )}

            {tab === 'comments' && (
              <ModerationList
                title="Ответы"
                items={comments}
                empty="Ответов пока нет"
                render={(comment) => (
                  <ModerationRow
                    key={comment.id}
                    title={`Ответ #${comment.id}`}
                    subtitle={`тема #${comment.topic_id} · ${comment.likes}❤️ · ${comment.is_answer ? 'решение' : 'обычный'}`}
                    body={comment.body}
                    approved={comment.is_approved}
                    hidden={comment.is_hidden}
                    createdAt={comment.created_at}
                    busy={busy}
                    onApprove={() =>
                      void run(
                        `comment-approve-${comment.id}`,
                        () => adminUpdateComment(comment.id, { is_approved: true }),
                        'Ответ одобрен'
                      )
                    }
                    onToggleHidden={() =>
                      void run(
                        `comment-hide-${comment.id}`,
                        () => adminUpdateComment(comment.id, { is_hidden: !comment.is_hidden }),
                        comment.is_hidden ? 'Ответ показан' : 'Ответ скрыт'
                      )
                    }
                    onDelete={() => {
                      if (!window.confirm('Удалить ответ?')) return
                      void run(`comment-delete-${comment.id}`, () => adminDeleteComment(comment.id), 'Ответ удалён')
                    }}
                  />
                )}
              />
            )}

            {tab === 'reports' && (
              <section className="nexus-glass rounded-2xl">
                <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
                  <Flag className="size-4 text-muted-foreground" />
                  <h2 className="text-[13px] font-semibold">Жалобы</h2>
                  <Pill className="border-border/60 text-muted-foreground">{reports.length}</Pill>
                </div>
                <div className="max-h-[560px] divide-y divide-border/50 overflow-auto custom-scrollbar">
                  {reports.map((report) => (
                    <div key={report.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Pill className="border-foreground/30 bg-foreground/10 text-foreground">
                            {report.target_type} #{report.target_id}
                          </Pill>
                          <span className="text-[10px] text-muted-foreground">{timeAgo(report.created_at)}</span>
                        </div>
                        <p className="mt-1 break-words text-[11.5px] text-muted-foreground">{report.reason || 'без причины'}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        disabled={busy !== null}
                        onClick={() =>
                          void run(`report-${report.id}`, () => adminDeleteReport(report.id), 'Жалоба обработана')
                        }
                      >
                        <CheckCircle2 className="size-3.5" />
                        Обработать
                      </Button>
                    </div>
                  ))}
                  {reports.length === 0 && (
                    <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Жалоб нет.</p>
                  )}
                </div>
              </section>
            )}

            {tab === 'bugs' && (
              <section className="space-y-2">
                {bugs.map((bug) => (
                  <article key={bug.id} className="nexus-glass rounded-2xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Bug className="size-3.5 text-foreground" />
                        <span className="text-[11.5px] font-semibold">Баг #{bug.id}</span>
                        <Pill
                          className={cn(
                            bug.status === 'new'
                              ? 'border-foreground/30 bg-foreground/10 text-foreground'
                              : bug.status === 'fixed'
                                ? 'border-foreground/20 bg-foreground/[0.07] text-foreground'
                                : 'border-border/60 text-muted-foreground'
                          )}
                        >
                          {bug.status}
                        </Pill>
                        <span className="text-[10px] text-muted-foreground">{formatDate(bug.created_at)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {(['new', 'in_progress', 'fixed', 'rejected'] as const).map((status) => (
                          <Button
                            key={status}
                            size="xs"
                            variant={bug.status === status ? 'default' : 'outline'}
                            className="rounded-full"
                            disabled={busy !== null}
                            onClick={() =>
                              void run(`bug-${bug.id}-${status}`, () => adminUpdateBugReport(bug.id, status), 'Статус обновлён')
                            }
                          >
                            {status}
                          </Button>
                        ))}
                        <Button
                          size="xs"
                          variant="outline"
                          className="rounded-full"
                          disabled={!bug.log_tail}
                          onClick={() => {
                            void writeClipboard(
                              [
                                `Баг #${bug.id} · ${bug.status} · ${formatDate(bug.created_at)}`,
                                `version: ${bug.version ?? '—'} · os: ${bug.os ?? '—'} · module: ${bug.module ?? '—'}`,
                                bug.contact ? `contact: ${bug.contact}` : '',
                                '',
                                bug.message,
                                '',
                                '--- log ---',
                                bug.log_tail ?? ''
                              ].join('\n')
                            )
                              .then(() => toast.success('Лог скопирован в буфер обмена'))
                              .catch((caught: unknown) =>
                                toast.error('Не удалось скопировать', {
                                  description: caught instanceof Error ? caught.message : String(caught)
                                })
                              )
                          }}
                        >
                          <Copy className="size-3" />
                          скопировать лог
                        </Button>
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-line break-words text-[12px] leading-relaxed">{bug.message}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[9.5px] text-muted-foreground">
                      <span className="rounded-md border border-border/60 px-1.5 py-0.5">v{bug.version ?? '—'}</span>
                      <span className="rounded-md border border-border/60 px-1.5 py-0.5">{bug.os ?? '—'}</span>
                      <span className="rounded-md border border-border/60 px-1.5 py-0.5">module: {bug.module ?? '—'}</span>
                      {bug.contact && (
                        <span className="rounded-md border border-border/60 px-1.5 py-0.5">contact: {bug.contact}</span>
                      )}
                    </div>
                    {bug.log_tail && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[10.5px] text-muted-foreground">Показать лог</summary>
                        <pre className="mt-1.5 max-h-40 overflow-auto rounded-xl border border-border/60 bg-foreground/[0.03] p-2 text-[9.5px] leading-relaxed text-muted-foreground custom-scrollbar">
                          {bug.log_tail}
                        </pre>
                      </details>
                    )}
                  </article>
                ))}
                {bugs.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-border/60 py-14 text-center">
                    <Inbox className="mx-auto size-7 text-muted-foreground/50" />
                    <p className="mt-2 text-[12px] font-medium">Баг-репортов нет</p>
                  </div>
                )}
              </section>
            )}

            {tab === 'announcements' && (
              <AnnouncementsPanel
                items={announcements}
                busy={busy}
                onCreate={(kind, body, image) =>
                  run('announce-create', () => adminCreateAnnouncement(kind, body, image), 'Объявление создано')
                }
                onToggle={(item) =>
                  run(
                    `announce-toggle-${item.id}`,
                    () => adminToggleAnnouncement(item.id, !item.active),
                    item.active ? 'Объявление выключено' : 'Объявление включено'
                  )
                }
                onDelete={(item) => {
                  if (!window.confirm('Удалить объявление?')) return
                  void run(`announce-delete-${item.id}`, () => adminDeleteAnnouncement(item.id), 'Объявление удалено')
                }}
              />
            )}
          </>
        )}
      </div>
    </BasePage>
  )
}

const UserNumberEditor: React.FC<{
  value: number
  disabled: boolean
  onSave: (value: number) => void
}> = ({ value, disabled, onSave }) => {
  const [draft, setDraft] = useState(String(value))

  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const commit = (): void => {
    const next = Number.parseInt(draft, 10)
    if (!Number.isFinite(next) || next < 1 || next > 999999) {
      toast.error('ID должен быть числом от 1 до 999999')
      setDraft(String(value))
      return
    }
    if (next === value) return
    onSave(next)
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-medium text-muted-foreground">ID / #</span>
      <Input
        value={draft}
        inputMode="numeric"
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
        className="h-7 w-20 px-2 text-[11px]"
      />
      <Button
        size="xs"
        variant="outline"
        className="rounded-full"
        disabled={disabled}
        onClick={commit}
      >
        <Save className="size-3" />
        Выдать
      </Button>
    </div>
  )
}

const UserFieldEditor: React.FC<{
  label: string
  value: string
  placeholder?: string
  minLength?: number
  maxLength: number
  allowEmpty?: boolean
  disabled: boolean
  onSave: (value: string) => void
}> = ({ label, value, placeholder, minLength = 1, maxLength, allowEmpty = false, disabled, onSave }) => {
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const commit = (): void => {
    const next = draft.trim()
    if (next === value) return
    if (next.length === 0) {
      if (!allowEmpty) {
        toast.error(`${label}: значение не может быть пустым`)
        setDraft(value)
        return
      }
      onSave('')
      return
    }
    if (next.length < minLength || next.length > maxLength) {
      toast.error(`${label}: от ${minLength} до ${maxLength} символов`)
      setDraft(value)
      return
    }
    onSave(next)
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
      <Input
        value={draft}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
        className="h-7 w-32 px-2 text-[11px]"
      />
      <Button size="icon-xs" variant="outline" className="rounded-full" disabled={disabled} onClick={commit}>
        <Save className="size-3" />
      </Button>
    </div>
  )
}

const UserRoleColorEditor: React.FC<{
  value: string | null
  disabled: boolean
  onSave: (value: string | null) => void
}> = ({ value, disabled, onSave }) => {
  const [draft, setDraft] = useState(normalizeRoleColor(value))

  useEffect(() => {
    setDraft(normalizeRoleColor(value))
  }, [value])

  const commit = (): void => {
    const next = normalizeRoleColor(draft)
    if (next === normalizeRoleColor(value)) return
    onSave(next)
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-medium text-muted-foreground">Цвет роли</span>
      <label
        className="relative grid size-7 cursor-pointer place-items-center overflow-hidden rounded-full border border-border/70 shadow-inner"
        style={{ backgroundColor: draft }}
        title="Выбрать цвет кастомной роли"
      >
        <input
          type="color"
          value={draft}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          aria-label="Цвет кастомной роли"
        />
      </label>
      <code className="w-14 text-[9px] uppercase tracking-wide text-muted-foreground">{draft}</code>
      <Button size="icon-xs" variant="outline" className="rounded-full" disabled={disabled} onClick={commit}>
        <Save className="size-3" />
      </Button>
    </div>
  )
}

const Stat: React.FC<{
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: number
  accent?: string
}> = ({ icon: Icon, label, value, accent }) => (
  <div className="rounded-2xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
    <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wide text-muted-foreground">
      <Icon className="size-3" />
      {label}
    </div>
    <div className={cn('nexus-mono mt-1 text-[20px] font-semibold tabular-nums', accent)}>{value}</div>
  </div>
)

const QueueCard: React.FC<{
  title: string
  value: number
  icon: React.ComponentType<{ className?: string }>
  onClick: () => void
}> = ({ title, value, icon: Icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex items-center gap-3 rounded-2xl border border-border/60 bg-foreground/[0.02] p-4 text-left transition-colors hover:border-foreground/20 hover:bg-foreground/[0.04]"
  >
    <span className="flex size-10 items-center justify-center rounded-xl border border-border/60 bg-background/60">
      <Icon className="size-4" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-[11.5px] font-medium text-muted-foreground">{title}</span>
      <span className="nexus-mono mt-0.5 block text-[20px] font-semibold">{value}</span>
    </span>
    <RotateCcw className="size-3.5 text-muted-foreground/50" />
  </button>
)

const ModerationList = <T extends { id: number },>({
  title,
  items,
  empty,
  render
}: {
  title: string
  items: T[]
  empty: string
  render: (item: T) => React.ReactNode
}) => (
  <section className="nexus-glass rounded-2xl">
    <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
      <ShieldAlert className="size-4 text-muted-foreground" />
      <h2 className="text-[13px] font-semibold">{title}</h2>
      <Pill className="border-border/60 text-muted-foreground">{items.length}</Pill>
    </div>
    <div className="max-h-[600px] divide-y divide-border/50 overflow-auto custom-scrollbar">
      {items.map((item) => render(item))}
      {items.length === 0 && <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">{empty}</p>}
    </div>
  </section>
)

const ModerationRow: React.FC<{
  title: string
  subtitle: string
  body: string
  approved: boolean
  hidden: boolean
  pinned?: boolean
  createdAt: string
  busy: string | null
  onOpen?: () => void
  onApprove: () => void
  onToggleHidden: () => void
  onPin?: () => void
  onSolve?: () => void
  onDelete: () => void
}> = ({
  title,
  subtitle,
  body,
  approved,
  hidden,
  pinned,
  createdAt,
  busy,
  onOpen,
  onApprove,
  onToggleHidden,
  onPin,
  onSolve,
  onDelete
}) => (
  <div className="px-4 py-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="break-words text-[12.5px] font-semibold">{title}</span>
          {!approved && (
            <Pill className="border-foreground/30 bg-foreground/10 text-foreground">
              на модерации
            </Pill>
          )}
          {hidden && (
            <Pill className="border-border/60 text-muted-foreground">скрыто</Pill>
          )}
          {pinned && (
            <Pill className="border-foreground/20 bg-foreground/[0.07] text-foreground">закреплено</Pill>
          )}
        </div>
        <div className="mt-0.5 text-[9.5px] text-muted-foreground">
          {subtitle} · {timeAgo(createdAt)}
        </div>
        <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {onOpen && (
          <Button size="xs" variant="outline" className="rounded-full" disabled={busy !== null} onClick={onOpen}>
            <Eye className="size-3" />
            открыть
          </Button>
        )}
        {!approved && (
          <Button size="xs" className="rounded-full" disabled={busy !== null} onClick={onApprove}>
            <CheckCircle2 className="size-3" />
            одобрить
          </Button>
        )}
        <Button size="xs" variant="outline" className="rounded-full" disabled={busy !== null} onClick={onToggleHidden}>
          {hidden ? 'показать' : 'скрыть'}
        </Button>
        {onPin && (
          <Button size="xs" variant="outline" className="rounded-full" disabled={busy !== null} onClick={onPin}>
            <Pin className="size-3" />
            {pinned ? 'открепить' : 'закрепить'}
          </Button>
        )}
        {onSolve && (
          <Button size="xs" variant="outline" className="rounded-full" disabled={busy !== null} onClick={onSolve}>
            <CheckCircle2 className="size-3" />
            решено
          </Button>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          className="rounded-full text-destructive"
          disabled={busy !== null}
          onClick={onDelete}
        >
          <Trash2 className="size-3" />
        </Button>
      </div>
    </div>
  </div>
)

type AdminRunner = (key: string, action: () => Promise<unknown>, success: string) => Promise<void>

const TOPIC_CATEGORIES: Array<Topic['category']> = ['help', 'providers', 'ideas', 'general']

const AdminTopicDetail: React.FC<{
  topicId: number
  profiles: Profile[]
  busy: string | null
  run: AdminRunner
  onClose: () => void
  onChanged: () => void
}> = ({ topicId, profiles, busy, run, onClose, onChanged }) => {
  const [topic, setTopic] = useState<Topic | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [loading, setLoading] = useState(true)
  const [imageBusy, setImageBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [category, setCategory] = useState<Topic['category']>('help')
  const [image, setImage] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const [nextTopic, nextComments] = await Promise.all([
        adminGetTopic(topicId),
        adminListTopicComments(topicId)
      ])
      setTopic(nextTopic)
      setComments(nextComments)
      if (nextTopic) {
        setTitle(nextTopic.title)
        setBody(nextTopic.body)
        setTags(nextTopic.tags.join(', '))
        setCategory(nextTopic.category)
        setImage(nextTopic.image)
      }
    } catch (caught) {
      toast.error('Не удалось загрузить тему', {
        description: caught instanceof Error ? caught.message : String(caught)
      })
    } finally {
      setLoading(false)
    }
  }, [topicId])

  useEffect(() => {
    void load()
  }, [load])

  const author = topic ? profiles.find((profile) => profile.id === topic.author) : undefined

  const moderate = (patch: Partial<Topic>, message: string, key: string): void => {
    void run(
      key,
      async () => {
        await adminUpdateTopic(topicId, patch)
        await load()
        onChanged()
      },
      message
    )
  }

  const pickImage = async (file?: File): Promise<void> => {
    if (!file) return
    setImageBusy(true)
    try {
      const data = await imageFileToDataUrl(file, {
        maxWidth: 1280,
        maxHeight: 1280,
        maxDataLength: 880_000
      })
      setImage(data)
    } catch (caught) {
      toast.error('Не удалось добавить фото', {
        description: caught instanceof Error ? caught.message : String(caught)
      })
    } finally {
      setImageBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const saveTopic = (): void => {
    if (title.trim().length < 5) {
      toast.error('Заголовок должен быть не короче 5 символов')
      return
    }
    if (body.trim().length < 5) {
      toast.error('Текст темы слишком короткий')
      return
    }
    void run(
      `topic-save-${topicId}`,
      async () => {
        await adminUpdateTopic(topicId, {
          title: title.trim(),
          body: body.trim(),
          tags: tags
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          category,
          image
        })
        await load()
        onChanged()
      },
      'Тема сохранена'
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        <span className="text-[12px]">Загружаем тему…</span>
      </div>
    )
  }

  if (!topic) {
    return (
      <section className="nexus-glass rounded-2xl p-6 text-center">
        <p className="text-[12px] text-muted-foreground">Тема не найдена или была удалена.</p>
        <Button size="sm" variant="outline" className="mt-3 rounded-full" onClick={onClose}>
          Назад к списку
        </Button>
      </section>
    )
  }

  return (
    <div className="space-y-3">
      <section className="nexus-glass rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="xs" variant="outline" className="rounded-full" onClick={onClose}>
              <RotateCcw className="size-3" />
              назад
            </Button>
            <span className="text-[12px] font-semibold">Тема #{topic.id}</span>
            {!topic.is_approved && (
              <Pill className="border-foreground/30 bg-foreground/10 text-foreground">на модерации</Pill>
            )}
            {topic.is_hidden && (
              <Pill className="border-foreground/30 bg-foreground/10 text-foreground">скрыта</Pill>
            )}
            {topic.is_pinned && (
              <Pill className="border-foreground/30 bg-foreground/10 text-foreground">закреплена</Pill>
            )}
            {topic.is_solved && (
              <Pill className="border-foreground/20 bg-foreground/[0.07] text-foreground">решена</Pill>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {!topic.is_approved && (
              <Button
                size="xs"
                className="rounded-full"
                disabled={busy !== null}
                onClick={() => moderate({ is_approved: true }, 'Тема одобрена', `topic-approve-${topicId}`)}
              >
                <CheckCircle2 className="size-3" />
                одобрить
              </Button>
            )}
            <Button
              size="xs"
              variant="outline"
              className="rounded-full"
              disabled={busy !== null}
              onClick={() =>
                moderate(
                  { is_hidden: !topic.is_hidden },
                  topic.is_hidden ? 'Тема показана' : 'Тема скрыта',
                  `topic-hide-${topicId}`
                )
              }
            >
              {topic.is_hidden ? 'показать' : 'скрыть'}
            </Button>
            <Button
              size="xs"
              variant="outline"
              className="rounded-full"
              disabled={busy !== null}
              onClick={() =>
                moderate(
                  { is_pinned: !topic.is_pinned },
                  topic.is_pinned ? 'Тема откреплена' : 'Тема закреплена',
                  `topic-pin-${topicId}`
                )
              }
            >
              <Pin className="size-3" />
              {topic.is_pinned ? 'открепить' : 'закрепить'}
            </Button>
            <Button
              size="xs"
              variant="outline"
              className="rounded-full"
              disabled={busy !== null}
              onClick={() =>
                moderate(
                  { is_solved: !topic.is_solved },
                  topic.is_solved ? 'Метка решения снята' : 'Тема отмечена решённой',
                  `topic-solve-${topicId}`
                )
              }
            >
              <CheckCircle2 className="size-3" />
              {topic.is_solved ? 'снять решение' : 'решено'}
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              className="rounded-full text-destructive"
              disabled={busy !== null}
              onClick={() => {
                if (!window.confirm('Удалить тему со всеми ответами?')) return
                void run(
                  `topic-delete-${topicId}`,
                  async () => {
                    await adminDeleteTopic(topicId)
                    onChanged()
                    onClose()
                  },
                  'Тема удалена'
                )
              }}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Заголовок темы" />
            <div className="flex flex-wrap gap-1">
              {TOPIC_CATEGORIES.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors',
                    category === key
                      ? 'border-transparent bg-foreground text-background'
                      : 'border-border/60 text-muted-foreground hover:text-foreground'
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
          <Input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="теги через запятую"
            className="sm:w-56"
          />
        </div>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={6}
          className="mt-2 w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2 text-[12px] outline-none focus:border-primary/60"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => void pickImage(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={busy !== null || imageBusy}
            onClick={() => fileRef.current?.click()}
          >
            {imageBusy ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            {image ? 'Заменить фото' : 'Добавить фото'}
          </Button>
          {image && (
            <Button
              size="sm"
              variant="ghost"
              className="rounded-full text-destructive"
              disabled={busy !== null}
              onClick={() => setImage(null)}
            >
              <X className="size-3.5" />
              убрать фото
            </Button>
          )}
          <Button size="sm" className="ml-auto rounded-full" disabled={busy !== null} onClick={saveTopic}>
            {busy === `topic-save-${topicId}` ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Сохранить изменения
          </Button>
        </div>
        {image && (
          <img src={image} alt={title} className="mt-2 max-h-72 w-full rounded-xl border border-border/60 object-contain" />
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2">
          <span className="text-[10px] font-medium text-muted-foreground">Автор</span>
          <span className="truncate text-[11.5px] font-semibold">{author?.nickname ?? 'неизвестно'}</span>
          {author && (
            <>
              <span className="text-[10px] text-muted-foreground">#{author.number}</span>
              <UserFieldEditor
                label="Ник"
                value={author.nickname}
                minLength={2}
                maxLength={24}
                disabled={busy !== null}
                onSave={(nickname) =>
                  void run(
                    `author-nick-${author.id}`,
                    async () => {
                      await adminUpdateProfile(author.id, { nickname })
                      await load()
                      onChanged()
                    },
                    'Ник изменён'
                  )
                }
              />
              <UserFieldEditor
                label="Роль"
                value={author.custom_role ?? ''}
                placeholder="кастомная роль"
                allowEmpty
                minLength={2}
                maxLength={32}
                disabled={busy !== null}
                onSave={(value) =>
                  void run(
                    `author-role-${author.id}`,
                    async () => {
                      await adminUpdateProfile(author.id, { custom_role: value || null })
                      await load()
                      onChanged()
                    },
                    'Кастомная роль обновлена'
                  )
                }
              />
            </>
          )}
        </div>
      </section>

      <section className="nexus-glass rounded-2xl">
        <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
          <MessageCircle className="size-4 text-muted-foreground" />
          <h2 className="text-[13px] font-semibold">Ответы</h2>
          <Pill className="border-border/60 text-muted-foreground">{comments.length}</Pill>
        </div>
        <div className="divide-y divide-border/50">
          {comments.map((comment) => (
            <AdminCommentEditor
              key={comment.id}
              comment={comment}
              author={profiles.find((profile) => profile.id === comment.author)}
              busy={busy}
              run={run}
              onChanged={async () => {
                await load()
                onChanged()
              }}
            />
          ))}
          {comments.length === 0 && (
            <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Ответов пока нет.</p>
          )}
        </div>
      </section>
    </div>
  )
}

const AdminCommentEditor: React.FC<{
  comment: Comment
  author?: Profile
  busy: string | null
  run: AdminRunner
  onChanged: () => Promise<void>
}> = ({ comment, author, busy, run, onChanged }) => {
  const [body, setBody] = useState(comment.body)

  useEffect(() => {
    setBody(comment.body)
  }, [comment.body])

  const save = (): void => {
    const next = body.trim()
    if (!next) {
      toast.error('Ответ не может быть пустым')
      return
    }
    if (next === comment.body) return
    void run(
      `comment-save-${comment.id}`,
      async () => {
        await adminUpdateComment(comment.id, { body: next })
        await onChanged()
      },
      'Ответ сохранён'
    )
  }

  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] font-semibold">Ответ #{comment.id}</span>
          {!comment.is_approved && (
            <Pill className="border-foreground/30 bg-foreground/10 text-foreground">на модерации</Pill>
          )}
          {comment.is_hidden && (
            <Pill className="border-border/60 text-muted-foreground">скрыт</Pill>
          )}
          {comment.is_answer && (
            <Pill className="border-foreground/20 bg-foreground/[0.07] text-foreground">решение</Pill>
          )}
          <span className="text-[9.5px] text-muted-foreground">
            {author?.nickname ?? 'неизвестно'} · {timeAgo(comment.created_at)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!comment.is_approved && (
            <Button
              size="xs"
              className="rounded-full"
              disabled={busy !== null}
              onClick={() =>
                void run(
                  `comment-approve-${comment.id}`,
                  async () => {
                    await adminUpdateComment(comment.id, { is_approved: true })
                    await onChanged()
                  },
                  'Ответ одобрен'
                )
              }
            >
              <CheckCircle2 className="size-3" />
              одобрить
            </Button>
          )}
          <Button
            size="xs"
            variant={comment.is_answer ? 'secondary' : 'outline'}
            className="rounded-full"
            disabled={busy !== null}
            onClick={() =>
              void run(
                `comment-answer-${comment.id}`,
                async () => {
                  await adminUpdateComment(comment.id, { is_answer: !comment.is_answer })
                  await onChanged()
                },
                comment.is_answer ? 'Метка решения снята' : 'Ответ отмечен решением'
              )
            }
          >
            решение
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="rounded-full"
            disabled={busy !== null}
            onClick={() =>
              void run(
                `comment-hide-${comment.id}`,
                async () => {
                  await adminUpdateComment(comment.id, { is_hidden: !comment.is_hidden })
                  await onChanged()
                },
                comment.is_hidden ? 'Ответ показан' : 'Ответ скрыт'
              )
            }
          >
            {comment.is_hidden ? 'показать' : 'скрыть'}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            className="rounded-full text-destructive"
            disabled={busy !== null}
            onClick={() => {
              if (!window.confirm('Удалить ответ?')) return
              void run(
                `comment-delete-${comment.id}`,
                async () => {
                  await adminDeleteComment(comment.id)
                  await onChanged()
                },
                'Ответ удалён'
              )
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </div>
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        rows={2}
        className="mt-2 w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2 text-[11.5px] outline-none focus:border-primary/60"
      />
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        {author ? (
          <UserFieldEditor
            label="Ник"
            value={author.nickname}
            minLength={2}
            maxLength={24}
            disabled={busy !== null}
            onSave={(nickname) =>
              void run(
                `comment-author-nick-${author.id}`,
                async () => {
                  await adminUpdateProfile(author.id, { nickname })
                  await onChanged()
                },
                'Ник изменён'
              )
            }
          />
        ) : (
          <span />
        )}
        <Button size="xs" className="rounded-full" disabled={busy !== null} onClick={save}>
          {busy === `comment-save-${comment.id}` ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
          Сохранить текст
        </Button>
      </div>
    </div>
  )
}

const AnnouncementsPanel: React.FC<{
  items: Announcement[]
  busy: string | null
  onCreate: (kind: Announcement['kind'], body: string, image: string | null) => Promise<void>
  onToggle: (item: Announcement) => Promise<void>
  onDelete: (item: Announcement) => void
}> = ({ items, busy, onCreate, onToggle, onDelete }) => {
  const [kind, setKind] = useState<Announcement['kind']>('announcement')
  const [body, setBody] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const pickImage = async (file?: File): Promise<void> => {
    if (!file) return
    setImageBusy(true)
    try {
      const data = await imageFileToDataUrl(file, {
        maxWidth: 1400,
        maxHeight: 1400,
        maxDataLength: 1_150_000
      })
      setImage(data)
    } catch (caught) {
      toast.error('Не удалось добавить фото', {
        description: caught instanceof Error ? caught.message : String(caught)
      })
    } finally {
      setImageBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const submit = async (): Promise<void> => {
    if (!body.trim()) {
      toast.error('Введите текст объявления')
      return
    }
    await onCreate(kind, body.trim(), image)
    setBody('')
    setImage(null)
  }

  return (
    <div className="space-y-3">
      <section className="nexus-glass rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Megaphone className="size-4 text-muted-foreground" />
          <h2 className="text-[13px] font-semibold">Новое объявление</h2>
          <div className="ml-auto flex gap-1">
            {(['announcement', 'ad'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setKind(key)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors',
                  kind === key
                    ? 'border-transparent bg-foreground text-background'
                    : 'border-border/60 text-muted-foreground hover:text-foreground'
                )}
              >
                {key === 'announcement' ? 'Объявление' : 'Реклама'}
              </button>
            ))}
          </div>
        </div>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={3}
          placeholder="Текст, который увидят все участники сообщества"
          className="mt-2 w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2 text-[12px] outline-none focus:border-primary/60"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => void pickImage(event.target.files?.[0])}
        />
        {image && (
          <div className="relative mt-2 overflow-hidden rounded-xl border border-border/60">
            <img src={image} alt="Превью объявления" className="max-h-56 w-full object-cover" />
            <button
              type="button"
              onClick={() => setImage(null)}
              className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
              aria-label="Убрать фото"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={busy !== null || imageBusy}
            onClick={() => fileRef.current?.click()}
          >
            {imageBusy ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            {image ? 'Заменить фото' : 'Добавить фото'}
          </Button>
          <Button size="sm" className="rounded-full" disabled={busy !== null} onClick={() => void submit()}>
            {busy === 'announce-create' ? <Loader2 className="size-3.5 animate-spin" /> : <SendIcon />}
            Опубликовать
          </Button>
        </div>
      </section>

      <section className="nexus-glass rounded-2xl">
        <div className="border-b border-border/60 px-4 py-3 text-[13px] font-semibold">История</div>
        <div className="divide-y divide-border/50">
          {items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Pill
                    className={
                      item.kind === 'ad'
                        ? 'border-foreground/20 bg-foreground/[0.06] text-foreground/90'
                        : 'border-foreground/30 bg-foreground/10 text-foreground'
                    }
                  >
                    {item.kind === 'ad' ? 'реклама' : 'объявление'}
                  </Pill>
                  <Pill
                    className={
                      item.active
                        ? 'border-foreground/20 bg-foreground/[0.07] text-foreground'
                        : 'border-border/60 text-muted-foreground'
                    }
                  >
                    {item.active ? 'активно' : 'выключено'}
                  </Pill>
                  <span className="text-[9.5px] text-muted-foreground">{formatDate(item.created_at)}</span>
                </div>
                <p className="mt-1 break-words text-[11.5px] leading-relaxed">{item.body}</p>
                {item.image && (
                  <img
                    src={item.image}
                    alt="Объявление"
                    className="mt-1.5 max-h-32 rounded-lg border border-border/60 object-cover"
                  />
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button size="xs" variant="outline" className="rounded-full" disabled={busy !== null} onClick={() => void onToggle(item)}>
                  {item.active ? 'выключить' : 'включить'}
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="rounded-full text-destructive"
                  disabled={busy !== null}
                  onClick={() => onDelete(item)}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
          ))}
          {items.length === 0 && (
            <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Объявлений нет.</p>
          )}
        </div>
      </section>
    </div>
  )
}

const SendIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </svg>
)

export default AdminPage
