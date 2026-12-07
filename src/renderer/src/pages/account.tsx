import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Ban,
  BarChart3,
  Bug,
  Camera,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Eye,
  Gauge,
  Globe2,
  Heart,
  ImagePlus,
  Lightbulb,
  Loader2,
  LogIn,
  LogOut,
  MessageCircle,
  MessagesSquare,
  Monitor,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  UserRound,
  Users,
  Wifi,
  WifiOff,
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
  createComment,
  createTopic,
  deleteTopic,
  displayBadges,
  ensureProfile,
  getCommunityState,
  getProfileMap,
  getStats,
  incrementViews,
  likeComment,
  likeTopic,
  listComments,
  listTopics,
  markSolution,
  myCommentLikes,
  myTopicLikes,
  reportTarget,
  signOutUser,
  submitBugReport,
  timeAgo,
  touchPresence,
  updateProfile,
  type Comment,
  type CommunityState,
  type Profile,
  type Topic
} from '@renderer/lib/community'
import { openAuthDialog } from '@renderer/components/auth-dialog'
import { imageFileToDataUrl } from '@renderer/lib/image'
import {
  communityDiagnostics,
  communityOpenAdmin,
  communityProbe,
  type AccessProbeResult,
  type CommunityDiagnostics
} from '@renderer/utils/ipc'
import { useLogsStore } from '@renderer/store/logs-store'

type TabKey = 'discussions' | 'tester' | 'bugs' | 'profile'

const TABS: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'discussions', label: 'Обсуждения', icon: MessagesSquare },
  { key: 'tester', label: 'Тестер', icon: Gauge },
  { key: 'bugs', label: 'Баг-репорт', icon: Bug },
  { key: 'profile', label: 'Профиль', icon: UserRound }
]

const CATEGORIES: Array<{
  key: Topic['category']
  label: string
  hint: string
  icon: React.ComponentType<{ className?: string }>
  chip: string
}> = [
  {
    key: 'help',
    label: 'Помощь',
    hint: 'Проблемы с настройкой и ошибки',
    icon: CircleHelp,
    chip: 'border-foreground/30 bg-foreground/10 text-foreground'
  },
  {
    key: 'providers',
    label: 'Провайдеры',
    hint: 'МТС, Ростелеком, Дом.ру и регионы',
    icon: Globe2,
    chip: 'border-foreground/30 bg-foreground/10 text-foreground'
  },
  {
    key: 'ideas',
    label: 'Идеи',
    hint: 'Пожелания к новым функциям',
    icon: Lightbulb,
    chip: 'border-foreground/30 bg-foreground/10 text-foreground'
  },
  {
    key: 'general',
    label: 'Общее',
    hint: 'Свободные темы сообщества',
    icon: MessagesSquare,
    chip: 'border-foreground/30 bg-foreground/10 text-foreground'
  }
]

const splitLines = (value: string): string[] =>
  value
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean)

const sanitizeLogs = (limit = 20): string => {
  const logs = useLogsStore.getState().logs.slice(-limit)
  return logs
    .map((log) => {
      const time = new Date(log.time).toLocaleTimeString('ru-RU')
      let payload = String(log.payload ?? '')
      payload = payload
        .replace(/[A-Za-z]:\\[^\s"'<>]+/g, '<path>')
        .replace(/\/(?:Users|home)\/[^\s"'<>]+/g, '<path>')
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '<email>')
        .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>')
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
        .slice(0, 500)
      return `${time} [${log.source}/${log.type}] ${payload}`
    })
    .join('\n')
}

const StatTile: React.FC<{
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string | number
  accent?: string
}> = ({ icon: Icon, label, value, accent }) => (
  <div className="nexus-glass rounded-2xl px-4 py-3.5">
    <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/75">
      <Icon className="size-3" />
      <span className="truncate">{label}</span>
    </div>
    <div className={cn('nexus-mono mt-1.5 text-[24px] font-semibold leading-none tabular-nums', accent)}>
      {value}
    </div>
  </div>
)

const Avatar: React.FC<{ profile: Profile; size?: 'sm' | 'md' | 'lg' }> = ({
  profile,
  size = 'md'
}) => <CommunityAvatar profile={profile} size={size} />

const BadgeList: React.FC<{ profile: Profile; limit?: number }> = ({ profile, limit = 3 }) => {
  const badges = displayBadges(profile, limit)
  if (badges.length === 0) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {badges.map((badge) => (
        <span
          key={badge.key}
          style={badge.style}
          className={cn(
            'rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold leading-none',
            badge.className
          )}
        >
          {badge.label}
        </span>
      ))}
    </span>
  )
}

const UserInline: React.FC<{ profile?: Profile }> = ({ profile }) => {
  if (!profile) {
    return <span className="text-[11px] text-muted-foreground">Неизвестный автор</span>
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar profile={profile} size="sm" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[12px] font-semibold">{profile.nickname}</span>
          <span className="text-[10px] text-muted-foreground/70">#{profile.number}</span>
        </span>
        <BadgeList profile={profile} limit={2} />
      </span>
    </span>
  )
}

const CommunityPage: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('discussions')
  const [state, setState] = useState<CommunityState | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profiles, setProfiles] = useState<Record<string, Profile>>({})
  const [diagnostics, setDiagnostics] = useState<CommunityDiagnostics | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [bootError, setBootError] = useState<string | null>(null)

  const isModerator = profile?.role === 'admin' || profile?.role === 'moderator'
  const isAdmin = profile?.role === 'admin'
  const isGuest = profile?.is_guest !== false

  const loadCore = useCallback(async (silent = false): Promise<void> => {
    if (!silent) setRefreshing(true)
    try {
      const [nextState, nextProfile, map] = await Promise.all([
        getCommunityState(),
        ensureProfile(),
        getProfileMap()
      ])
      setState(nextState)
      setProfile(nextProfile)
      setProfiles({ ...map, [nextProfile.id]: nextProfile })
      setBootError(nextState.online ? null : (nextState.error ?? 'Сообщество недоступно'))
    } catch (error) {
      setBootError(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const handleProfileChange = (): void => {
      void loadCore(true)
    }
    window.addEventListener(COMMUNITY_PROFILE_EVENT, handleProfileChange)
    return () => window.removeEventListener(COMMUNITY_PROFILE_EVENT, handleProfileChange)
  }, [loadCore])

  useEffect(() => {
    let alive = true
    void loadCore()
    communityDiagnostics()
      .then((diag) => {
        if (alive) setDiagnostics(diag)
      })
      .catch(() => void 0)

    const id = window.setInterval(() => {
      void (async () => {
        try {
          const diag = await communityDiagnostics().catch(() => null)
          if (diag && alive) setDiagnostics(diag)
          await touchPresence(diag?.version ?? '1.0.0', diag?.os ?? navigator.platform)
          const stats = await getStats()
          if (alive) {
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    totalUsers: stats.total,
                    onlineUsers: stats.online,
                    topics: stats.topics ?? prev.topics,
                    solved: stats.solved ?? prev.solved,
                    updatedAt: Date.now()
                  }
                : prev
            )
          }
        } catch {
          /* presence is best-effort */
        }
      })()
    }, 45_000)

    void (async () => {
      try {
        const diag = await communityDiagnostics().catch(() => null)
        await touchPresence(diag?.version ?? '1.0.0', diag?.os ?? navigator.platform)
      } catch {
        /* noop */
      }
    })()

    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [loadCore])

  const logout = async (): Promise<void> => {
    setSigningOut(true)
    try {
      await signOutUser()
      await loadCore()
      toast.success('Вы вышли из аккаунта', { description: 'Создан новый гостевой профиль для статистики.' })
    } catch (error) {
      toast.error('Не удалось выйти', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setSigningOut(false)
    }
  }

  if (loading) {
    return (
      <BasePage title="Сообщество">
        <div className="flex h-full items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          <span className="text-[13px]">Подключаемся к сообществу…</span>
        </div>
      </BasePage>
    )
  }

  return (
    <BasePage
      title="Сообщество"
      subtitle="Обсуждения, проверка доступа и обратная связь"
      header={
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full"
          disabled={refreshing}
          onClick={() => void loadCore()}
        >
          <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
          Обновить
        </Button>
      }
    >
      <div className="mx-auto w-full max-w-6xl px-5 pb-16 pt-6">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="nexus-eyebrow">NETLYFLY · COMMUNITY</div>
            <h1 className="mt-2 text-[30px] font-semibold leading-none tracking-[-0.04em]">
              Сообщество Netlyfly
            </h1>
            <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
              Читать можно без регистрации. Для публикации тем и ответов нужен аккаунт — гостевой профиль
              нужен только для статистики и удалится после регистрации.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium',
                state?.online
                  ? 'border-foreground/25 bg-foreground/[0.08] text-foreground'
                  : 'border-foreground/25 bg-foreground/10 text-foreground'
              )}
            >
              {state?.online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
              {state?.online ? `${state.onlineUsers} онлайн` : 'Нет связи'}
            </span>
            {isGuest ? (
              <>
                <span className="rounded-full border border-border/60 px-3 py-1.5 text-[10.5px] text-muted-foreground">
                  Гостевой профиль{profile ? ` #${profile.number}` : ''}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => openAuthDialog('signin')}
                >
                  <LogIn className="size-3.5" />
                  Войти
                </Button>
                <Button size="sm" className="rounded-full" onClick={() => openAuthDialog('signup')}>
                  <UserPlus className="size-3.5" />
                  Регистрация
                </Button>
              </>
            ) : (
              profile && (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full border border-border/60 px-2 py-1 pr-3 text-[10.5px]">
                    <Avatar profile={profile} size="sm" />
                    <span className="font-medium">{profile.nickname}</span>
                    <span className="text-muted-foreground">#{profile.number}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full text-muted-foreground"
                    disabled={signingOut}
                    onClick={() => void logout()}
                  >
                    {signingOut ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />}
                    Выйти
                  </Button>
                </>
              )
            )}
            {isAdmin && (
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => void communityOpenAdmin()}>
                <Monitor className="size-3.5" />
                Панель управления
              </Button>
            )}
          </div>
        </header>

        {bootError && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-foreground/30 bg-foreground/10 px-4 py-3 text-foreground">
            <Server className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">Сообщество временно недоступно</div>
              <p className="mt-0.5 break-words text-[11.5px] leading-relaxed">{bootError}</p>
            </div>
          </div>
        )}

        {state?.blocked && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-foreground/30 bg-foreground/10 px-4 py-3 text-foreground">
            <Ban className="mt-0.5 size-4 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold">Аккаунт заблокирован</div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed">
                Публикация тем и комментариев недоступна. Если это ошибка — напишите через баг-репорт.
              </p>
            </div>
          </div>
        )}

        {state?.announcement && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-border/70 bg-foreground/[0.03] px-4 py-3">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-foreground" />
            <div className="min-w-0 flex-1">
              <div className="nexus-eyebrow">Объявление</div>
              <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed">{state.announcement}</p>
              {state.announcementImage && (
                <img
                  src={state.announcementImage}
                  alt="Объявление"
                  className="mt-2.5 max-h-56 w-full rounded-xl border border-border/60 object-cover"
                />
              )}
            </div>
          </div>
        )}

        <nav className="mb-5 flex flex-wrap items-center gap-1.5 rounded-2xl border border-border/60 bg-foreground/[0.02] p-1.5">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium transition-colors',
                tab === key
                  ? 'bg-foreground text-background shadow-sm'
                  : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </nav>

        {tab === 'discussions' && (
          <DiscussionsTab
            profile={profile}
            profiles={profiles}
            isModerator={isModerator}
            isGuest={isGuest}
            onAuth={openAuthDialog}
            onProfiles={setProfiles}
          />
        )}
        {tab === 'tester' && <TesterTab />}
        {tab === 'bugs' && (
          <BugReportTab
            diagnostics={diagnostics}
            version={state?.grantedVersion ?? null}
            profile={profile}
          />
        )}
        {tab === 'profile' && (
          <ProfileTab
            profile={profile}
            profiles={profiles}
            isAdmin={isAdmin}
            onSaved={(next) => {
              setProfile(next)
              setProfiles((prev) => ({ ...prev, [next.id]: next }))
            }}
            onAdmin={() => void communityOpenAdmin()}
          />
        )}
      </div>
    </BasePage>
  )
}

// ---------------------------------------------------------------------------
// Discussions
// ---------------------------------------------------------------------------

const DiscussionsTab: React.FC<{
  profile: Profile | null
  profiles: Record<string, Profile>
  isModerator: boolean
  isGuest: boolean
  onAuth: (mode: 'signin' | 'signup') => void
  onProfiles: (map: Record<string, Profile>) => void
}> = ({ profile, profiles, isModerator, isGuest, onAuth, onProfiles }) => {
  const [topics, setTopics] = useState<Topic[]>([])
  const [likes, setLikes] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<Topic['category'] | 'all'>('all')
  const [sort, setSort] = useState<'new' | 'popular' | 'unanswered' | 'solved'>('new')
  const [selected, setSelected] = useState<Topic | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const [list, myLikes] = await Promise.all([listTopics(), myTopicLikes()])
      setTopics(list)
      setLikes(myLikes)
      setSelected((prev) => (prev ? list.find((item) => item.id === prev.id) ?? prev : prev))
    } catch (error) {
      toast.error('Не удалось загрузить обсуждения', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    getProfileMap().then(onProfiles).catch(() => void 0)
  }, [load, onProfiles])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = topics.filter((topic) => topic.is_approved || isModerator || topic.author === profile?.id)
    if (category !== 'all') list = list.filter((topic) => topic.category === category)
    if (q) list = list.filter((topic) => topic.title.toLowerCase().includes(q))
    if (sort === 'unanswered') list = list.filter((topic) => !topic.is_solved)
    if (sort === 'solved') list = list.filter((topic) => topic.is_solved)

    return [...list].sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1
      if (sort === 'popular') return b.likes - a.likes || Date.parse(b.created_at) - Date.parse(a.created_at)
      return Date.parse(b.created_at) - Date.parse(a.created_at)
    })
  }, [topics, search, category, sort, isModerator, profile?.id])

  const toggleLike = async (topic: Topic): Promise<void> => {
    const liked = likes.has(topic.id)
    const delta = liked ? -1 : 1
    try {
      await likeTopic(topic.id, !liked)
      setLikes((prev) => {
        const next = new Set(prev)
        if (liked) next.delete(topic.id)
        else next.add(topic.id)
        return next
      })
      const apply = (item: Topic): Topic =>
        item.id === topic.id ? { ...item, likes: Math.max(0, item.likes + delta) } : item
      setTopics((prev) => prev.map(apply))
      setSelected((prev) => (prev && prev.id === topic.id ? apply(prev) : prev))
    } catch (error) {
      toast.error('Не удалось поставить лайк', {
        description: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const open = async (topic: Topic): Promise<void> => {
    setSelected(topic)
    try {
      await incrementViews(topic.id)
      const withView = (item: Topic): Topic =>
        item.id === topic.id ? { ...item, views: item.views + 1 } : item
      setTopics((prev) => prev.map(withView))
      setSelected((prev) => (prev && prev.id === topic.id ? withView(prev) : prev))
    } catch {
      /* noop */
    }
  }

  if (selected) {
    return (
      <TopicView
        topic={selected}
        profiles={profiles}
        profile={profile}
        isModerator={isModerator}
        isGuest={isGuest}
        onAuth={onAuth}
        liked={likes.has(selected.id)}
        onLike={() => void toggleLike(selected)}
        onBack={() => {
          setSelected(null)
          void load()
        }}
        onChanged={() => void load()}
      />
    )
  }

  return (
    <div className="space-y-4">
      <section className="nexus-glass rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold">Обсуждения сообщества</h2>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-muted-foreground">
              Помощь, провайдеры и регионы, идеи и общее. Автор темы или модератор может отметить лучший ответ
              кнопкой «Это помогло».
            </p>
          </div>
          <Button
            size="sm"
            className="rounded-full"
            onClick={() => {
              if (isGuest) {
                onAuth('signup')
                return
              }
              setCreating((prev) => !prev)
            }}
          >
            <Plus className="size-3.5" />
            {isGuest ? 'Войти, чтобы создать' : creating ? 'Скрыть форму' : 'Создать тему'}
          </Button>
        </div>
        {isGuest && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/30 bg-foreground/[0.08] px-3 py-2.5 text-[11px] text-foreground">
            <span>Публикация тем и ответов доступна только после входа в аккаунт.</span>
            <span className="flex gap-1.5">
              <Button size="xs" variant="outline" className="rounded-full" onClick={() => onAuth('signin')}>
                Войти
              </Button>
              <Button size="xs" className="rounded-full" onClick={() => onAuth('signup')}>
                Регистрация
              </Button>
            </span>
          </div>
        )}
        {creating && !isGuest && profile && <TopicForm onCreated={() => { setCreating(false); void load() }} />}
      </section>

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/70" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Поиск по заголовкам…"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['new', 'popular', 'unanswered', 'solved'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSort(key)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors',
                sort === key
                  ? 'border-transparent bg-foreground text-background'
                  : 'border-border/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {key === 'new' ? 'Новые' : key === 'popular' ? 'Популярные' : key === 'unanswered' ? 'Без ответа' : 'Решённые'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={cn(
            'rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors',
            category === 'all'
              ? 'border-transparent bg-foreground text-background'
              : 'border-border/60 text-muted-foreground hover:text-foreground'
          )}
        >
          Все категории
        </button>
        {CATEGORIES.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setCategory(key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors',
              category === key
                ? 'border-transparent bg-foreground text-background'
                : 'border-border/60 text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span className="text-[12px]">Загружаем темы…</span>
        </div>
      ) : (
        <div className="grid gap-2">
          {filtered.map((topic) => {
            const meta = CATEGORIES.find((item) => item.key === topic.category) ?? CATEGORIES[3]
            const Icon = meta.icon
            const author = profiles[topic.author]
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => void open(topic)}
                className="group flex w-full items-start gap-3 rounded-2xl border border-border/60 bg-foreground/[0.02] p-3.5 text-left transition-colors hover:border-foreground/20 hover:bg-foreground/[0.045]"
              >
                <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl border', meta.chip)}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className={cn('rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold', meta.chip)}>
                      {meta.label}
                    </span>
                    {topic.is_pinned && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-foreground/30 bg-foreground/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-foreground">
                        <Pin className="size-2.5" />
                        Закреплено
                      </span>
                    )}
                    {topic.is_solved && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-foreground/20 bg-foreground/[0.07] px-1.5 py-0.5 text-[9.5px] font-semibold text-foreground">
                        <CheckCircle2 className="size-2.5" />
                        Решено
                      </span>
                    )}
                    {!topic.is_approved && (
                      <span className="rounded-full border border-foreground/30 bg-foreground/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-foreground">
                        На модерации
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block break-words text-[13.5px] font-semibold leading-snug">
                    {topic.title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                    {author ? `#${author.number} ${author.nickname}` : 'Неизвестный автор'}
                    <span className="text-muted-foreground/40">·</span>
                    {timeAgo(topic.created_at)}
                    <span className="text-muted-foreground/40">·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Heart className="size-3" /> {topic.likes}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Eye className="size-3" /> {topic.views}
                    </span>
                  </span>
                </span>
                <ChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
            )
          })}
          {filtered.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border/60 py-14 text-center">
              <MessagesSquare className="mx-auto size-7 text-muted-foreground/50" />
              <p className="mt-2 text-[12.5px] font-medium">Тем не найдено</p>
              <p className="mt-1 text-[11px] text-muted-foreground">Измените фильтр или создайте новую тему.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const TopicForm: React.FC<{ onCreated: () => void }> = ({ onCreated }) => {
  const [category, setCategory] = useState<Topic['category']>('help')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const pickImage = async (file: File | undefined): Promise<void> => {
    if (!file) return
    setImageBusy(true)
    try {
      const data = await imageFileToDataUrl(file, {
        maxWidth: 1280,
        maxHeight: 1280,
        maxDataLength: 880_000
      })
      setImage(data)
    } catch (error) {
      toast.error('Не удалось добавить фото', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setImageBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const submit = async (): Promise<void> => {
    if (title.trim().length < 5) {
      toast.error('Заголовок должен быть не короче 5 символов')
      return
    }
    if (body.trim().length < 5) {
      toast.error('Сообщение слишком короткое')
      return
    }
    setBusy(true)
    try {
      const created = await createTopic({
        category,
        title: title.trim(),
        body: body.trim(),
        image,
        tags: splitLines(tags)
      })
      toast.success(created.is_approved ? 'Тема опубликована' : 'Тема отправлена на модерацию', {
        description: created.is_approved
          ? undefined
          : 'В теме есть фото или ссылка — модератор проверит публикацию.'
      })
      setTitle('')
      setBody('')
      setTags('')
      setImage(null)
      onCreated()
    } catch (error) {
      toast.error('Не удалось создать тему', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-border/60 bg-foreground/[0.02] p-3.5">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {CATEGORIES.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setCategory(key)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-medium transition-colors',
              category === key
                ? 'border-transparent bg-foreground text-background'
                : 'border-border/60 text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3 space-y-2.5">
        <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Заголовок темы" />
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={4}
          placeholder="Опишите ситуацию: провайдер, регион, что уже пробовали…"
          className="w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2 text-[12px] outline-none focus:border-primary/60"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => void pickImage(event.target.files?.[0])}
        />
        {image && (
          <div className="relative overflow-hidden rounded-xl border border-border/60">
            <img src={image} alt="Превью темы" className="max-h-52 w-full object-cover" />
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
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={busy || imageBusy}
            onClick={() => fileRef.current?.click()}
          >
            {imageBusy ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            {image ? 'Заменить фото' : 'Добавить фото'}
          </Button>
          <span className="text-[10.5px] text-muted-foreground">Тема с фото сразу уходит на модерацию</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="Теги через запятую (необязательно)"
            className="max-w-xs"
          />
          <span className="text-[10.5px] text-muted-foreground">1 тема в 10 минут · 1 комментарий в 15 секунд</span>
        </div>
        <div className="flex justify-end">
          <Button size="sm" className="rounded-full" disabled={busy} onClick={() => void submit()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Опубликовать
          </Button>
        </div>
      </div>
    </div>
  )
}

const TopicView: React.FC<{
  topic: Topic
  profile: Profile | null
  profiles: Record<string, Profile>
  isModerator: boolean
  isGuest: boolean
  onAuth: (mode: 'signin' | 'signup') => void
  liked: boolean
  onLike: () => void
  onBack: () => void
  onChanged: () => void
}> = ({ topic, profile, profiles, isModerator, isGuest, onAuth, liked, onLike, onBack, onChanged }) => {
  const [comments, setComments] = useState<Comment[]>([])
  const [commentLikes, setCommentLikes] = useState<Set<number>>(new Set())
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const meta = CATEGORIES.find((item) => item.key === topic.category) ?? CATEGORIES[3]
  const author = profiles[topic.author]
  const canMark = isModerator || profile?.id === topic.author

  const loadComments = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const [list, likes] = await Promise.all([listComments(topic.id), myCommentLikes()])
      setComments(list)
      setCommentLikes(likes)
    } catch (error) {
      toast.error('Не удалось загрузить ответы', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setLoading(false)
    }
  }, [topic.id])

  useEffect(() => {
    void loadComments()
  }, [loadComments])

  const submitComment = async (): Promise<void> => {
    if (body.trim().length < 1) return
    setBusy('comment')
    try {
      const created = await createComment(topic.id, body.trim())
      toast.success(created.is_approved ? 'Ответ отправлен' : 'Ответ отправлен на модерацию', {
        description: created.is_approved ? undefined : 'В ответе есть ссылка — модератор проверит его.'
      })
      setBody('')
      await loadComments()
      onChanged()
    } catch (error) {
      toast.error('Не удалось отправить ответ', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(null)
    }
  }

  const mark = async (comment: Comment): Promise<void> => {
    setBusy(`mark-${comment.id}`)
    try {
      await markSolution(topic.id, comment.id)
      toast.success('Отмечено как решение')
      await loadComments()
      onChanged()
    } catch (error) {
      toast.error('Не удалось отметить решение', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(null)
    }
  }

  const like = async (comment: Comment): Promise<void> => {
    const isLiked = commentLikes.has(comment.id)
    try {
      await likeComment(comment.id, !isLiked)
      setCommentLikes((prev) => {
        const next = new Set(prev)
        if (isLiked) next.delete(comment.id)
        else next.add(comment.id)
        return next
      })
      setComments((prev) =>
        prev.map((item) =>
          item.id === comment.id
            ? { ...item, likes: Math.max(0, item.likes + (isLiked ? -1 : 1)) }
            : item
        )
      )
    } catch (error) {
      toast.error('Не удалось поставить лайк', {
        description: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const report = async (type: 'topic' | 'comment', id: number): Promise<void> => {
    try {
      await reportTarget(type, id, 'Жалоба из обсуждения')
      toast.success('Жалоба отправлена модератору')
    } catch (error) {
      toast.error('Не удалось отправить жалобу', {
        description: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const remove = async (): Promise<void> => {
    setBusy('delete')
    try {
      await deleteTopic(topic.id)
      toast.success('Тема удалена')
      onBack()
    } catch (error) {
      toast.error('Не удалось удалить тему', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" className="rounded-full" onClick={onBack}>
          <ChevronRight className="size-3.5 rotate-180" />
          К обсуждениям
        </Button>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="rounded-full text-muted-foreground" onClick={() => void report('topic', topic.id)}>
            <ShieldAlert className="size-3.5" />
            Жалоба
          </Button>
          {(isModerator || profile?.id === topic.author) && (
            <Button size="sm" variant="ghost" className="rounded-full text-destructive" disabled={busy !== null} onClick={() => void remove()}>
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <article className="nexus-glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', meta.chip)}>
            {meta.label}
          </span>
          {topic.is_pinned && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-foreground/30 bg-foreground/10 px-2 py-0.5 text-[10px] font-semibold text-foreground">
              <Pin className="size-3" /> Закреплено
            </span>
          )}
          {topic.is_solved && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-foreground/20 bg-foreground/[0.07] px-2 py-0.5 text-[10px] font-semibold text-foreground">
              <CheckCircle2 className="size-3" /> Решено
            </span>
          )}
        </div>
        <h1 className="mt-2.5 text-[22px] font-semibold leading-tight tracking-tight">{topic.title}</h1>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <UserInline profile={author} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLike}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors',
                liked
                  ? 'border-foreground/40 bg-foreground/15 text-foreground'
                  : 'border-border/60 text-muted-foreground hover:text-foreground'
              )}
            >
              <Heart className={cn('size-3.5', liked && 'fill-current')} />
              {topic.likes}
            </button>
            <span className="text-[10.5px] text-muted-foreground">
              {timeAgo(topic.created_at)} · {topic.views} просмотров
            </span>
          </div>
        </div>
        <p className="mt-4 whitespace-pre-line break-words text-[13px] leading-relaxed">{topic.body}</p>
        {topic.image && (
          <img
            src={topic.image}
            alt={topic.title}
            className="mt-3 max-h-[28rem] w-full rounded-2xl border border-border/60 object-contain"
          />
        )}
        {topic.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {topic.tags.map((tag) => (
              <span key={tag} className="rounded-full border border-border/60 px-2 py-0.5 text-[9.5px] text-muted-foreground">
                {tag}
              </span>
            ))}
          </div>
        )}
      </article>

      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <MessageCircle className="size-4 text-muted-foreground" />
          <h2 className="text-[13px] font-semibold">Ответы</h2>
          <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
            {comments.length}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span className="text-[12px]">Загружаем ответы…</span>
          </div>
        ) : (
          comments.map((comment) => {
            const commentAuthor = profiles[comment.author]
            return (
              <article
                key={comment.id}
                className={cn(
                  'rounded-2xl border p-3.5',
                  comment.is_answer
                    ? 'border-foreground/25 bg-foreground/[0.05]'
                    : 'border-border/60 bg-foreground/[0.02]'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <UserInline profile={commentAuthor} />
                  <div className="flex items-center gap-1.5">
                    {comment.is_answer && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-foreground/25 bg-foreground/[0.08] px-2 py-0.5 text-[9.5px] font-semibold text-foreground">
                        <BadgeCheck className="size-3" />
                        Решение
                      </span>
                    )}
                    <span className="text-[10px] text-muted-foreground">{timeAgo(comment.created_at)}</span>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line break-words text-[12.5px] leading-relaxed">{comment.body}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void like(comment)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition-colors',
                      commentLikes.has(comment.id)
                        ? 'border-foreground/40 bg-foreground/15 text-foreground'
                        : 'border-border/50 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Heart className={cn('size-3', commentLikes.has(comment.id) && 'fill-current')} />
                    {comment.likes}
                  </button>
                  {canMark && !comment.is_answer && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="rounded-full"
                      disabled={busy !== null}
                      onClick={() => void mark(comment)}
                    >
                      <CheckCircle2 className="size-3" />
                      Это помогло
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    className="rounded-full text-muted-foreground"
                    onClick={() => void report('comment', comment.id)}
                  >
                    <ShieldAlert className="size-3" />
                  </Button>
                </div>
              </article>
            )
          })
        )}

        {!loading && comments.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border/60 py-8 text-center text-[11.5px] text-muted-foreground">
            Ответов пока нет. Помогите автору — это лучший способ прокачать сообщество.
          </p>
        )}
      </section>

      <section className="nexus-glass rounded-2xl p-4">
        <h3 className="text-[12.5px] font-semibold">Ваш ответ</h3>
        {isGuest ? (
          <div className="mt-2 rounded-xl border border-foreground/30 bg-foreground/[0.08] px-3 py-3">
            <p className="text-[11px] leading-relaxed text-foreground">
              Чтобы отвечать в обсуждениях, войдите в аккаунт. Гостевой профиль нужен только для статистики.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => onAuth('signin')}>
                <LogIn className="size-3.5" />
                Войти
              </Button>
              <Button size="sm" className="rounded-full" onClick={() => onAuth('signup')}>
                <UserPlus className="size-3.5" />
                Регистрация
              </Button>
            </div>
          </div>
        ) : (
          <>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={3}
              placeholder="Напишите ответ по существу…"
              className="mt-2 w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2 text-[12px] outline-none focus:border-primary/60"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] text-muted-foreground">
                Ссылки запрещены — ответ с ссылкой уйдёт на модерацию.
              </span>
              <Button
                size="sm"
                className="rounded-full"
                disabled={busy !== null || !body.trim()}
                onClick={() => void submitComment()}
              >
                {busy === 'comment' ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Ответить
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tester
// ---------------------------------------------------------------------------

const TesterTab: React.FC = () => {
  const [results, setResults] = useState<AccessProbeResult[] | null>(null)
  const [busy, setBusy] = useState(false)

  const runProbe = async (): Promise<void> => {
    setBusy(true)
    try {
      const next = await communityProbe()
      setResults(next)
      const ok = next.filter((item) => item.ok).length
      toast.success(`Доступно ${ok} из ${next.length}`, {
        description: next.map((item) => `${item.label}: ${item.ok ? `${item.ms} мс` : 'недоступен'}`).join(' · ')
      })
    } catch (error) {
      toast.error('Проверка не удалась', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <section className="nexus-glass rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="nexus-eyebrow">SPEED &amp; ACCESS CHECK</div>
            <h2 className="mt-1.5 text-[18px] font-semibold tracking-tight">Проверка доступности</h2>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-muted-foreground">
              Одновременный пинг YouTube, Discord, Telegram, Steam и ChatGPT. Показывает реальную задержку и
              статус.
            </p>
          </div>
          <Button size="sm" className="rounded-full" disabled={busy} onClick={() => void runProbe()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Gauge className="size-3.5" />}
            Проверить доступ
          </Button>
        </div>

        {results ? (
          <div className="mt-4 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
            {results.map((item) => (
              <div
                key={item.id}
                className={cn(
                  'rounded-2xl border px-3 py-3',
                  item.ok
                    ? 'border-foreground/20 bg-foreground/[0.05]'
                    : 'border-foreground/30 bg-foreground/[0.07]'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold">{item.label}</span>
                  {item.ok ? (
                    <Wifi className="size-3.5 text-foreground" />
                  ) : (
                    <WifiOff className="size-3.5 text-foreground" />
                  )}
                </div>
                <div
                  className={cn(
                    'nexus-mono mt-2 text-[22px] font-semibold leading-none tabular-nums',
                    item.ok ? 'text-foreground' : 'text-foreground'
                  )}
                >
                  {item.ok ? `${item.ms}` : '—'}
                  {item.ok && <span className="ml-0.5 text-[10px] font-medium text-muted-foreground">мс</span>}
                </div>
                <div className="mt-1 truncate text-[9.5px] text-muted-foreground">{item.host}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-border/60 py-10 text-center">
            <Gauge className="mx-auto size-7 text-muted-foreground/50" />
            <p className="mt-2 text-[12px] font-medium">Нажмите «Проверить доступ»</p>
            <p className="mt-1 text-[10.5px] text-muted-foreground">Проверка занимает около трёх секунд.</p>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border/60 bg-foreground/[0.02] p-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-muted-foreground" />
          <h3 className="text-[13px] font-semibold">Как читать результат</h3>
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
          Зелёный — сервис ответил по HTTPS/TLS. Красный — соединение не установилось за 2,6 секунды (DPI, DNS
          или блокировка). Задержка — время до ответа сервера, а не скорость скачивания.
        </p>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bug report
// ---------------------------------------------------------------------------

const BugReportTab: React.FC<{
  diagnostics: CommunityDiagnostics | null
  version: string | null
  profile: Profile | null
}> = ({ diagnostics, version, profile }) => {
  const [message, setMessage] = useState('')
  const [contact, setContact] = useState('')
  const [includeLogs, setIncludeLogs] = useState(true)
  const [busy, setBusy] = useState(false)
  const logPreview = useMemo(() => (includeLogs ? sanitizeLogs(20) : ''), [includeLogs])

  const submit = async (): Promise<void> => {
    if (message.trim().length < 5) {
      toast.error('Опишите проблему подробнее')
      return
    }
    setBusy(true)
    try {
      await submitBugReport({
        message: message.trim(),
        contact: contact.trim(),
        version: diagnostics?.version ?? version ?? 'unknown',
        os: diagnostics?.os ?? navigator.platform,
        module: diagnostics?.activeModule ?? 'none',
        logTail: includeLogs ? sanitizeLogs(20) : ''
      })
      toast.success('Спасибо! Баг-репорт отправлен', {
        description: 'Техническая сводка прикреплена автоматически. Ссылки и личные данные вычищены.'
      })
      setMessage('')
      setContact('')
    } catch (error) {
      toast.error('Не удалось отправить баг-репорт', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(false)
    }
  }

  const modules = diagnostics?.modules ?? {}

  return (
    <div className="space-y-4">
      <section className="nexus-glass rounded-3xl p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-foreground/30 bg-foreground/10">
            <Bug className="size-5 text-foreground" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[18px] font-semibold tracking-tight">Баг-репорт в один клик</h2>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-muted-foreground">
              Закрытая таблица: видите только вы и администратор. Техническая сводка прикрепляется автоматически,
              личные данные и пути вычищаются перед отправкой.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground">Версия</div>
            <div className="mt-0.5 text-[12px] font-semibold">{diagnostics?.version ?? version ?? '—'}</div>
          </div>
          <div className="rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground">Система</div>
            <div className="mt-0.5 truncate text-[12px] font-semibold">{diagnostics?.os ?? navigator.platform}</div>
          </div>
          <div className="rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground">Активный модуль</div>
            <div className="mt-0.5 text-[12px] font-semibold">{diagnostics?.activeModule ?? '—'}</div>
          </div>
          <div className="rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
            <div className="text-[9.5px] uppercase tracking-wide text-muted-foreground">Профиль</div>
            <div className="mt-0.5 text-[12px] font-semibold">{profile ? `#${profile.number}` : '—'}</div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.entries(modules).map(([key, value]) => (
            <span key={key} className="rounded-full border border-border/60 px-2 py-0.5 text-[9.5px] text-muted-foreground">
              {key}: {value}
            </span>
          ))}
        </div>
      </section>

      <section className="nexus-glass rounded-2xl p-4">
        <label className="text-[12px] font-semibold">Что случилось?</label>
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          rows={5}
          placeholder="Опишите шаги, ожидаемое и фактическое поведение. Не вставляйте ссылки и личные данные."
          className="mt-2 w-full resize-y rounded-xl border border-border/60 bg-background px-3 py-2.5 text-[12px] outline-none focus:border-primary/60"
        />
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Input value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Контакт для связи (необязательно)" />
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border/60 px-3 py-2 text-[11.5px] text-muted-foreground">
            <input
              type="checkbox"
              checked={includeLogs}
              onChange={(event) => setIncludeLogs(event.target.checked)}
              className="size-3.5 accent-primary"
            />
            Прикрепить последние 20 строк лога (без личных данных)
          </label>
        </div>

        {includeLogs && (
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Предпросмотр очищенного лога</span>
              <span>{logPreview ? `${logPreview.split('\n').length} строк` : 'пусто'}</span>
            </div>
            <pre className="max-h-40 overflow-auto rounded-xl border border-border/60 bg-foreground/[0.03] p-2.5 text-[10px] leading-relaxed text-muted-foreground custom-scrollbar">
              {logPreview || 'Лог появится здесь после первых событий.'}
            </pre>
          </div>
        )}

        <div className="mt-3 flex justify-end">
          <Button size="sm" className="rounded-full" disabled={busy} onClick={() => void submit()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Отправить баг-репорт
          </Button>
        </div>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

const AVATAR_SOURCE_LIMIT = 8 * 1024 * 1024

async function imageFileToAvatar(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error('Выберите изображение PNG, JPEG или WebP')
  }
  if (file.size > AVATAR_SOURCE_LIMIT) {
    throw new Error('Файл слишком большой — максимум 8 МБ')
  }

  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
    reader.readAsDataURL(file)
  })

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('Не удалось открыть изображение'))
    element.src = source
  })

  const size = 192
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Не удалось подготовить изображение')
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  const sx = (image.naturalWidth - side) / 2
  const sy = (image.naturalHeight - side) / 2
  context.drawImage(image, sx, sy, side, side, 0, 0, size, size)
  return canvas.toDataURL('image/webp', 0.82)
}

const ProfileTab: React.FC<{
  profile: Profile | null
  profiles: Record<string, Profile>
  isAdmin: boolean
  onSaved: (profile: Profile) => void
  onAdmin: () => void
}> = ({ profile, profiles, isAdmin, onSaved, onAdmin }) => {
  const [nickname, setNickname] = useState(profile?.nickname ?? '')
  const [avatar, setAvatar] = useState<string | null>(profile?.avatar ?? null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!profile) return
    setNickname(profile.nickname)
    setAvatar(profile.avatar)
  }, [profile])

  if (!profile) {
    return (
      <div className="rounded-2xl border border-dashed border-border/60 py-14 text-center text-[12px] text-muted-foreground">
        Профиль ещё не создан. Проверьте подключение к сообществу.
      </div>
    )
  }

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const next = await updateProfile({ nickname: nickname.trim(), avatar })
      toast.success('Профиль сохранён')
      onSaved(next)
    } catch (error) {
      toast.error('Не удалось сохранить профиль', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setBusy(false)
    }
  }

  const pickAvatar = async (file: File | undefined): Promise<void> => {
    if (!file) return
    setUploading(true)
    try {
      setAvatar(await imageFileToAvatar(file))
      toast.success('Фото готово — нажмите «Сохранить»')
    } catch (error) {
      toast.error('Не удалось загрузить аватар', {
        description: error instanceof Error ? error.message : String(error)
      })
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const friends = Object.values(profiles).filter((item) => item.id !== profile.id)

  return (
    <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
      <section className="nexus-glass rounded-3xl p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar profile={{ ...profile, nickname, avatar }} size="lg" />
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-tight">{nickname || profile.nickname}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                #{profile.number}
              </span>
              {profile.login && (
                <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                  @{profile.login}
                </span>
              )}
              <BadgeList profile={profile} limit={6} />
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
          <StatTile icon={MessageCircle} label="Публикаций" value={profile.posts} />
          <StatTile icon={CheckCircle2} label="Решений" value={profile.solutions} />
          <StatTile icon={Heart} label="Лайков" value={profile.likes_received} />
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Никнейм
            </label>
            <Input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              maxLength={24}
              placeholder="Как вас называть"
            />
            <p className="mt-1 text-[10px] text-muted-foreground">2–24 символа, без слешей и угловых скобок.</p>
          </div>

          <div>
            <label className="mb-1.5 block text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Аватар
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Avatar profile={{ ...profile, nickname, avatar }} size="md" />
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => void pickAvatar(event.target.files?.[0])}
              />
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                Загрузить фото
              </Button>
              {avatar && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-muted-foreground"
                  onClick={() => setAvatar(null)}
                >
                  <Trash2 className="size-3.5" />
                  Вернуть стандартный
                </Button>
              )}
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">
              PNG, JPEG или WebP. Фото автоматически обрезается до квадрата 192×192.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[10px] text-muted-foreground">
              На сообществе с {new Date(profile.created_at).toLocaleDateString('ru-RU')}
            </p>
            <Button size="sm" className="rounded-full" disabled={busy} onClick={() => void save()}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <BadgeCheck className="size-3.5" />}
              Сохранить
            </Button>
          </div>
        </div>
      </section>

      <div className="space-y-3">
        <section className="rounded-2xl border border-border/60 bg-foreground/[0.02] p-4">
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-foreground" />
            <h3 className="text-[12.5px] font-semibold">Достижения</h3>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {displayBadges(profile, 12).map((badge) => (
              <span
                key={badge.key}
                style={badge.style}
                className={cn('rounded-full border px-2 py-1 text-[10px] font-semibold', badge.className)}
              >
                {badge.label}
              </span>
            ))}
            {displayBadges(profile, 12).length === 0 && (
              <p className="text-[11px] text-muted-foreground">Пока нет — публикуйте и помогайте другим.</p>
            )}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            Бейджи «Помощник», «Топ автор» и «Ветеран» выдаются автоматически. «Модератор» —
            вручную администратором.
          </p>
        </section>

        {isAdmin && (
          <section className="rounded-2xl border border-foreground/30 bg-foreground/[0.07] p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-foreground" />
              <h3 className="text-[12.5px] font-semibold">Панель управления</h3>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
              Управление пользователями, модерация, жалобы, баг-репорты и объявления.
            </p>
            <Button size="sm" className="mt-2.5 rounded-full" onClick={onAdmin}>
              <Monitor className="size-3.5" />
              Открыть панель
            </Button>
          </section>
        )}

        <section className="rounded-2xl border border-border/60 bg-foreground/[0.02] p-4">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-muted-foreground" />
            <h3 className="text-[12.5px] font-semibold">Участники</h3>
            <span className="rounded-full border border-border/60 px-1.5 py-0.5 text-[9.5px] text-muted-foreground">
              {friends.length}
            </span>
          </div>
          <div className="mt-2 max-h-56 space-y-1 overflow-auto custom-scrollbar">
            {friends.slice(0, 20).map((item) => (
              <div key={item.id} className="flex items-center gap-2 rounded-xl px-1.5 py-1.5">
                <Avatar profile={item} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-medium">{item.nickname}</span>
                  <span className="block text-[9.5px] text-muted-foreground">#{item.number}</span>
                </span>
                <BadgeList profile={item} limit={1} />
              </div>
            ))}
            {friends.length === 0 && (
              <p className="py-4 text-center text-[10.5px] text-muted-foreground">Пока никого нет.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

export default CommunityPage
