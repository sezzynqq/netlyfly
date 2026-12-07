import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  Cloud as CloudIcon,
  Home as HomeIcon,
  Info as InfoIcon,
  PanelLeftClose,
  PanelLeft,
  Settings as SettingsIcon,
  Users
} from 'lucide-react'
import { motion } from 'motion/react'
import ZapretIcon from '@renderer/components/zapret-icon'
import TelegramIcon from '@renderer/components/telegram-icon'
import CommunityAvatar from '@renderer/components/community-avatar'
import BrandMark from '@renderer/components/brand-mark'
import { useTgwsStore } from '@renderer/store/tgws-store'
import { useZapretStore } from '@renderer/store/zapret-store'
import { useWarpStore } from '@renderer/store/warp-store'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { getAppVersion } from '@renderer/utils/ipc'
import { cn } from '@renderer/lib/utils'
import {
  COMMUNITY_PROFILE_EVENT,
  ensureProfile,
  type Profile
} from '@renderer/lib/community'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar
} from '@renderer/components/ui/sidebar'

type NavItem = {
  key: string
  path: string
  icon: React.ComponentType<{ className?: string }>
  tag?: string
}

type NavGroup = {
  key: string
  label: string | null
  items: NavItem[]
}

const groups: NavGroup[] = [
  {
    key: 'home',
    label: null,
    items: [{ key: 'home', path: '/home', icon: HomeIcon }]
  },
  {
    key: 'connections',
    label: 'nav.connections',
    items: [
      { key: 'telegram', path: '/telegram', icon: TelegramIcon, tag: 'nav.tagProxy' },
      { key: 'zapret', path: '/zapret', icon: ZapretIcon, tag: 'nav.tagDpi' },
      { key: 'warp', path: '/warp', icon: CloudIcon, tag: 'nav.tagTunnel' }
    ]
  },
  {
    key: 'application',
    label: 'nav.application',
    items: [
      { key: 'account', path: '/account', icon: Users },
      { key: 'settings', path: '/settings', icon: SettingsIcon },
      { key: 'about', path: '/about', icon: InfoIcon }
    ]
  }
]

const CLOSED_GROUPS_KEY = 'netlyfly.sidebar.closedGroups'

const readClosedGroups = (): Set<string> => {
  try {
    const raw = localStorage.getItem(CLOSED_GROUPS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

const stateDot: Record<CoreStatusState, string> = {
  stopped: 'bg-muted-foreground/35',
  starting: 'bg-foreground/55 animate-pulse',
  running: 'mono-dot-on',
  stopping: 'bg-foreground/55 animate-pulse',
  error: 'bg-destructive'
}

const AppSidebar: React.FC = () => {
  const { t } = useTranslation('ui')
  const location = useLocation()
  const navigate = useNavigate()
  const { toggleSidebar, state } = useSidebar()
  const { appConfig } = useAppConfig()
  const position = appConfig?.sidebarPosition ?? 'left'
  const collapsed = state === 'collapsed'
  const tgws = useTgwsStore((s) => s.status)
  const zapret = useZapretStore((s) => s.status)
  const warp = useWarpStore((s) => s.status)
  const [version, setVersion] = useState('1.0')
  const [closedGroups, setClosedGroups] = useState<Set<string>>(readClosedGroups)
  const [profile, setProfile] = useState<Profile | null>(null)

  useEffect(() => {
    getAppVersion()
      .then((v) => setVersion(v.replace(/\.0$/, '')))
      .catch(() => void 0)
  }, [])

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const next = await ensureProfile()
        if (alive) setProfile(next)
      } catch {
        /* Community is optional while offline — keep the brand tile. */
      }
    }
    void load()
    const onChange = (): void => void load()
    window.addEventListener(COMMUNITY_PROFILE_EVENT, onChange)
    return () => {
      alive = false
      window.removeEventListener(COMMUNITY_PROFILE_EVENT, onChange)
    }
  }, [])

  const hasCustomAvatar =
    typeof profile?.avatar === 'string' && profile.avatar.startsWith('data:image/')

  const statusFor = (key: string): CoreStatus | null => {
    if (key === 'telegram') return tgws
    if (key === 'zapret') return zapret
    if (key === 'warp') return warp
    return null
  }

  const isActive = (path: string): boolean =>
    location.pathname === path || location.pathname.startsWith(`${path}/`)

  const toggleGroup = (key: string): void => {
    setClosedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try {
        localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify([...next]))
      } catch {
        /* storage unavailable — keep in-memory state */
      }
      return next
    })
  }

  const navigateTo = (path: string): void => {
    navigate(path)
  }

  // ---- Top / bottom horizontal navigation ---------------------------------
  // The shadcn Sidebar only supports left/right, so top and bottom use a
  // compact bar that keeps the same items, status dots and active state.
  if (position === 'top' || position === 'bottom') {
    const items = groups.flatMap((group) => group.items)
    return (
      <nav
        className={cn('nexus-topnav', position === 'top' ? 'is-top' : 'is-bottom')}
        aria-label={t('nav.connections')}
      >
        <div className="nexus-topnav-brand">
          <button
            type="button"
            onClick={() => navigateTo('/account')}
            title={profile ? `#${profile.number} ${profile.nickname}` : 'Netlyfly'}
            className="shrink-0 rounded-xl"
          >
            {hasCustomAvatar && profile ? (
              <CommunityAvatar profile={profile} size="sm" />
            ) : (
              <span className="nexus-brand-tile grid size-8 place-items-center">
                <BrandMark className="size-5" glow />
              </span>
            )}
          </button>
          <div className="hidden min-w-0 flex-col leading-none sm:flex">
            <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em]">Netlyfly</span>
            <span className="mt-1 text-[9.5px] text-muted-foreground">
              {t('nav.version', { version })}
            </span>
          </div>
        </div>

        <div className="nexus-topnav-items">
          {items.map((item) => {
            const Icon = item.icon
            const active = isActive(item.path)
            const status = statusFor(item.key)
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigateTo(item.path)}
                className={cn('nexus-topnav-item', active && 'is-active')}
                aria-current={active ? 'page' : undefined}
              >
                <span className="relative flex items-center justify-center">
                  <Icon className={cn('size-4 shrink-0', active && 'nexus-nav-glyph')} />
                  {status && (
                    <span
                      className={cn(
                        'absolute -right-1 -top-0.5 size-1.5 rounded-full ring-2 ring-sidebar',
                        stateDot[status.state]
                      )}
                    />
                  )}
                </span>
                <span className="hidden sm:inline">{t(`nav.${item.key}`)}</span>
              </button>
            )
          })}
        </div>

        <div className="nexus-topnav-meta">
          <span className="hidden text-[10px] text-muted-foreground lg:inline">
            {t('nav.version', { version })}
          </span>
        </div>
      </nav>
    )
  }

  // ---- Left / right sidebar -----------------------------------------------
  const side = position === 'right' ? 'right' : 'left'
  return (
    <Sidebar collapsible="icon" side={side} variant="floating" className="border-0">
      <SidebarHeader className="h-16 shrink-0 p-0">
        <div
          className={cn(
            'flex h-full items-center',
            collapsed ? 'justify-center' : side === 'right' ? 'flex-row-reverse gap-3 px-4' : 'gap-3 px-4'
          )}
        >
          <button
            type="button"
            onClick={() => navigateTo('/account')}
            title={profile ? `#${profile.number} ${profile.nickname}` : 'Netlyfly'}
            className={cn('shrink-0 rounded-xl', collapsed ? 'size-8' : 'size-9')}
          >
            {hasCustomAvatar && profile ? (
              <CommunityAvatar
                profile={profile}
                size="sm"
                className={cn(collapsed ? 'size-8' : 'size-9')}
              />
            ) : (
              <motion.span
                className={cn(
                  'nexus-brand-tile grid place-items-center',
                  collapsed ? 'size-8' : 'size-9'
                )}
                whileHover={{ scale: 1.04, rotate: -3 }}
                whileTap={{ scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              >
                <BrandMark className={cn(collapsed ? 'size-5' : 'size-5.5')} glow />
              </motion.span>
            )}
          </button>
          {!collapsed && (
            <div className={cn('min-w-0 flex-1', side === 'right' && 'text-right')}>
              <div className="truncate text-[14px] font-semibold leading-none tracking-[-0.01em]">
                Netlyfly
              </div>
              <div className="mt-1.5 text-[10px] leading-none text-muted-foreground">
                {t('nav.version', { version })}
              </div>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2.5 pb-2 pt-1 group-data-[collapsible=icon]:px-1">
        {groups.map((group, groupIndex) => {
          const groupClosed = !collapsed && closedGroups.has(group.key)
          return (
            <SidebarGroup key={group.key} className={cn('p-0', groupIndex > 0 && 'mt-2')}>
              {group.label && !collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="nexus-nav-group mb-1 flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground transition-colors hover:text-foreground"
                  aria-expanded={!groupClosed}
                >
                  <span>{t(group.label)}</span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 transition-transform duration-200',
                      groupClosed && '-rotate-90'
                    )}
                  />
                </button>
              )}
              <SidebarGroupContent
                className={cn(
                  'nexus-nav-collapse',
                  groupClosed && 'is-collapsed',
                  collapsed && 'is-icon'
                )}
              >
                <SidebarMenu className="gap-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon
                    const active = isActive(item.path)
                    const status = statusFor(item.key)
                    return (
                      <SidebarMenuItem key={item.key}>
                        <SidebarMenuButton
                          tooltip={t(`nav.${item.key}`)}
                          isActive={active}
                          onClick={() => navigateTo(item.path)}
                          className={cn(
                            'nexus-nav-item group relative h-9 cursor-pointer rounded-lg text-[13px] font-medium ring-0 hover:ring-0 active:ring-0 data-[active=true]:ring-0',
                            collapsed
                              ? 'mx-auto h-10 w-10 justify-center gap-0 p-0'
                              : side === 'right'
                                ? 'flex-row-reverse gap-2.5 px-2.5 text-right'
                                : 'gap-2.5 px-2.5',
                            active
                              ? 'nexus-nav-active text-foreground'
                              : 'text-muted-foreground hover:bg-foreground/[0.045] hover:text-foreground'
                          )}
                        >
                          <span className="relative flex shrink-0 items-center justify-center">
                            <Icon
                              className={cn(
                                'shrink-0',
                                collapsed ? 'size-5' : 'size-4',
                                active ? 'text-foreground nexus-nav-glyph' : 'text-muted-foreground'
                              )}
                            />
                            {collapsed && status && (
                              <span
                                className={cn(
                                  'absolute -right-1.5 -top-1 size-1.5 rounded-full ring-2 ring-sidebar',
                                  stateDot[status.state]
                                )}
                              />
                            )}
                          </span>
                          {!collapsed && (
                            <>
                              <span className="truncate">{t(`nav.${item.key}`)}</span>
                              <span
                                className={cn(
                                  'flex shrink-0 items-center gap-1.5',
                                  side === 'right' ? 'mr-auto' : 'ml-auto'
                                )}
                              >
                                {item.tag && (
                                  <span className="rounded border border-border/60 bg-foreground/[0.03] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground/80">
                                    {t(item.tag)}
                                  </span>
                                )}
                                {status && (
                                  <span
                                    title={t(`state.${status.state}`)}
                                    className={cn('size-1.5 shrink-0 rounded-full', stateDot[status.state])}
                                  />
                                )}
                              </span>
                            </>
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )
        })}
      </SidebarContent>

      <SidebarFooter className="p-2.5 pt-1 group-data-[collapsible=icon]:px-1">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={collapsed ? t('nav.expand') : t('nav.collapse')}
              aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
              onClick={toggleSidebar}
              className={cn(
                'nexus-nav-item cursor-pointer rounded-xl text-[12.5px] text-muted-foreground hover:bg-foreground/[0.045] hover:text-foreground',
                collapsed
                  ? 'mx-auto h-10 w-10 justify-center gap-0 p-0'
                  : side === 'right'
                    ? 'h-9 flex-row-reverse gap-2.5 px-2.5'
                    : 'h-9 gap-2.5 px-2.5'
              )}
            >
              {collapsed ? (
                <PanelLeft className="size-4" />
              ) : (
                <PanelLeftClose
                  className={cn('size-4', side === 'right' && 'rotate-180')}
                />
              )}
              {!collapsed && <span className="truncate">{t('nav.collapse')}</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

export default AppSidebar
