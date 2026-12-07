import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { motion, useReducedMotion } from 'motion/react'
import BasePage from '@renderer/components/base/base-page'
import TelegramIcon from '@renderer/components/telegram-icon'
import ZapretIcon from '@renderer/components/zapret-icon'
import { useTgwsStore } from '@renderer/store/tgws-store'
import { useZapretStore } from '@renderer/store/zapret-store'
import { useZapretTestStore } from '@renderer/store/zapret-test-store'
import { useWarpStore } from '@renderer/store/warp-store'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import {
  tgwsStart,
  tgwsStop,
  warpStart,
  warpStop,
  zapretStart,
  zapretStop
} from '@renderer/utils/ipc'
import { getCommunityState, type CommunityState } from '@renderer/lib/community'
import { Button } from '@renderer/components/ui/button'
import { POWER_ON_BANNER_STYLE } from '@renderer/lib/utils'
import { Activity, Cloud, Loader2, Pause, Power, RotateCw, Settings2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

const pad2 = (value: number): string => String(value).padStart(2, '0')

const formatElapsed = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`
}

const cleanStrategy = (file: string | undefined): string =>
  file ? file.replace(/\.bat$/i, '') : '—'

/* -------------------------------------------------------------------------
 * Shared atoms
 * ---------------------------------------------------------------------- */

const StateDot: React.FC<{ status: CoreStatus; className?: string }> = ({ status, className }) => {
  const running = status.state === 'running'
  const busyState = status.state === 'starting' || status.state === 'stopping'
  return (
    <span
      className={cn(
        'size-1.5 shrink-0 rounded-full',
        running && 'mono-dot-on',
        status.state === 'error' && 'bg-destructive',
        busyState && 'animate-pulse bg-foreground/55',
        status.state === 'stopped' && 'bg-muted-foreground/30',
        className
      )}
    />
  )
}

interface PowerDialProps {
  running: boolean
  loading: boolean
  disabled?: boolean
  sizeClass: string
  iconClass: string
  onClick: () => void
  title: string
  ariaLabel: string
}

const PowerDial: React.FC<PowerDialProps> = ({
  running,
  loading,
  disabled = false,
  sizeClass,
  iconClass,
  onClick,
  title,
  ariaLabel
}) => {
  const reduce = useReducedMotion()
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={loading || disabled}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={running}
      className={cn('mono-power group/power shrink-0 disabled:cursor-not-allowed', sizeClass)}
      whileHover={reduce ? undefined : { scale: running ? 1.025 : 1.04 }}
      whileTap={reduce ? undefined : { scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 460, damping: 26, mass: 0.7 }}
    >
      <span className={cn('mono-power-halo', running && 'is-on')} aria-hidden="true" />
      <span className="relative z-10 grid place-items-center">
        {loading ? (
          <Loader2 className={cn('animate-spin', iconClass)} />
        ) : running ? (
          <Pause className={cn('fill-current', iconClass)} />
        ) : (
          <Power className={iconClass} />
        )}
      </span>
    </motion.button>
  )
}

const SettingsButton: React.FC<{ onClick: () => void; label: string }> = ({ onClick, label }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className="grid size-8 shrink-0 place-items-center rounded-full border border-transparent text-muted-foreground/70 transition-all duration-300 hover:border-foreground/10 hover:bg-foreground/[0.05] hover:text-foreground active:scale-95"
  >
    <Settings2 className="size-3.5" />
  </button>
)

/* -------------------------------------------------------------------------
 * Classic layout: three services inside one continuous glass deck
 * ---------------------------------------------------------------------- */

interface ServiceCardProps {
  icon: React.ComponentType<{ className?: string }>
  title: string
  subtitle: string
  version?: string
  status: CoreStatus
  onToggle: () => Promise<void>
  onSettings?: () => void
  disabled?: boolean
  disabledReason?: string
  layout: HomeLayout
  index?: number
}

const EnsembleTile: React.FC<Omit<ServiceCardProps, 'layout'>> = ({
  icon: Icon,
  title,
  subtitle,
  version,
  status,
  onToggle,
  onSettings,
  disabled = false,
  disabledReason,
  index = 0
}) => {
  const { t } = useTranslation('ui')
  const reduce = useReducedMotion()
  const [pending, setPending] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const running = status.state === 'running'
  const busyState = status.state === 'starting' || status.state === 'stopping'
  const loading = busyState || pending

  useEffect(() => {
    if (!running || !status.startedAt) {
      setElapsed(0)
      return
    }
    const tick = (): void => setElapsed(Math.floor((Date.now() - status.startedAt!) / 1000))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [running, status.startedAt])

  const handleClick = async (): Promise<void> => {
    if (loading || disabled) return
    setPending(true)
    try {
      await onToggle()
    } finally {
      setPending(false)
    }
  }

  return (
    <motion.article
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={reduce ? undefined : { opacity: 1, y: 0 }}
      transition={{
        delay: reduce ? 0 : 0.08 + index * 0.07,
        type: 'spring',
        stiffness: 240,
        damping: 28
      }}
      className={cn(
        'mono-service group relative flex min-h-[318px] flex-col p-5 sm:p-6',
        running && 'is-on',
        status.state === 'error' && 'is-error'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="mono-icon size-11 shrink-0">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-none tracking-[-0.02em]">
              {title}
            </h2>
            <div className="mt-2 flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              <StateDot status={status} />
              <span className={cn(running && 'text-foreground')}>{t(`state.${status.state}`)}</span>
            </div>
          </div>
        </div>
        {onSettings && <SettingsButton onClick={onSettings} label={t('home.warpSettings')} />}
      </div>

      <p className="mt-3 line-clamp-2 min-h-[2.6em] text-[11px] leading-relaxed text-muted-foreground/85">
        {status.lastError ? (
          <span className="text-destructive">{status.lastError}</span>
        ) : (
          subtitle
        )}
      </p>

      <div className="flex flex-1 items-center justify-center py-5">
        <PowerDial
          running={running}
          loading={loading}
          disabled={disabled}
          sizeClass="size-[92px]"
          iconClass="size-8"
          onClick={() => void handleClick()}
          title={disabled ? disabledReason ?? '' : running ? t('actions.stop') : t('actions.start')}
          ariaLabel={running ? t('actions.stop') : t('actions.start')}
        />
      </div>

      <div className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="nexus-eyebrow text-[8.5px] tracking-[0.18em]">{t('home.uptime')}</div>
            <div
              className={cn(
                'nexus-mono mt-1.5 text-[21px] font-semibold leading-none tabular-nums tracking-[-0.02em]',
                running ? 'text-foreground' : 'text-muted-foreground/40'
              )}
            >
              {formatElapsed(elapsed)}
            </div>
          </div>
          <div className="min-w-0 text-right">
            <div className="nexus-eyebrow text-[8.5px] tracking-[0.18em]">Build</div>
            <div className="mt-1.5 truncate text-[10.5px] font-medium text-muted-foreground">
              {version || '—'}
            </div>
          </div>
        </div>

        <div className="h-px overflow-hidden rounded-full bg-foreground/[0.07]">
          <motion.div
            className="h-full rounded-full bg-foreground/80 shadow-[0_0_10px_rgba(255,255,255,0.45)]"
            initial={false}
            animate={{ scaleX: running ? 1 : 0, opacity: running ? 1 : 0 }}
            style={{ originX: 0 }}
            transition={{ type: 'spring', stiffness: 120, damping: 24 }}
          />
        </div>
      </div>
    </motion.article>
  )
}

/* -------------------------------------------------------------------------
 * Alternative layouts (solo / tile / focus / list)
 * ---------------------------------------------------------------------- */

const ServiceCard: React.FC<ServiceCardProps> = (props) => {
  const {
    icon: Icon,
    title,
    subtitle,
    version,
    status,
    onToggle,
    onSettings,
    disabled = false,
    disabledReason,
    layout
  } = props
  const { t } = useTranslation('ui')
  const reduce = useReducedMotion()
  const [pending, setPending] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const running = status.state === 'running'
  const busyState = status.state === 'starting' || status.state === 'stopping'
  const loading = busyState || pending

  useEffect(() => {
    if (!running || !status.startedAt) {
      setElapsed(0)
      return
    }
    const tick = (): void => setElapsed(Math.floor((Date.now() - status.startedAt!) / 1000))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [running, status.startedAt])

  const handleClick = async (): Promise<void> => {
    if (loading || disabled) return
    setPending(true)
    try {
      await onToggle()
    } finally {
      setPending(false)
    }
  }

  const power = (sizeClass: string, iconClass: string): React.ReactNode => (
    <PowerDial
      running={running}
      loading={loading}
      disabled={disabled}
      sizeClass={sizeClass}
      iconClass={iconClass}
      onClick={() => void handleClick()}
      title={disabled ? disabledReason ?? '' : running ? t('actions.stop') : t('actions.start')}
      ariaLabel={running ? t('actions.stop') : t('actions.start')}
    />
  )

  const subtitleText = (
    <p className="line-clamp-2 min-h-[2.6em] text-[11.5px] leading-relaxed text-muted-foreground">
      {subtitle}
    </p>
  )

  const settingsButton = onSettings ? (
    <SettingsButton onClick={onSettings} label={t('home.warpSettings')} />
  ) : null

  const cardClass = cn(
    'nexus-glass nexus-card-hover service-card relative overflow-hidden',
    running && 'is-on',
    status.state === 'error' && 'is-error'
  )

  const motionProps = {
    initial: reduce ? false : { opacity: 0, y: 12 },
    animate: reduce ? undefined : { opacity: 1, y: 0 },
    transition: { type: 'spring' as const, stiffness: 240, damping: 28 }
  }

  if (layout === 'solo') {
    return (
      <motion.article
        {...motionProps}
        className={cn(cardClass, 'flex min-h-[300px] flex-col items-center justify-between px-5 py-8 text-center')}
      >
        <div className="flex w-full items-center justify-center gap-2 text-[15px] font-semibold tracking-tight">
          <Icon className="size-4.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{title}</span>
        </div>

        <div className="flex flex-1 items-center justify-center py-5">
          {power('size-24', 'size-9')}
        </div>

        <div className="w-full">
          <div className="nexus-eyebrow">{t('home.uptime')}</div>
          <div
            className={cn(
              'nexus-mono mt-1.5 text-[20px] font-semibold leading-none tabular-nums tracking-tight',
              running ? 'text-foreground' : 'text-muted-foreground/45'
            )}
          >
            {formatElapsed(elapsed)}
          </div>
        </div>

        {status.lastError && (
          <p className="mt-3 line-clamp-2 break-words text-[10.5px] leading-relaxed text-destructive">
            {status.lastError}
          </p>
        )}
      </motion.article>
    )
  }

  if (layout === 'tile') {
    return (
      <motion.article
        {...motionProps}
        className={cn(cardClass, 'flex min-h-[252px] flex-col items-center p-5 text-center')}
      >
        <div className="w-full">
          <div className="nexus-eyebrow truncate">{title}</div>
          <div
            className={cn(
              'mt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em]',
              running ? 'text-foreground' : 'text-muted-foreground'
            )}
          >
            {t(`state.${status.state}`)}
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center py-4">{power('size-16', 'size-6')}</div>

        <div className="w-full space-y-1.5">
          <div
            className={cn(
              'nexus-mono text-[17px] font-semibold leading-none tabular-nums',
              running ? 'text-foreground' : 'text-muted-foreground/45'
            )}
          >
            {formatElapsed(elapsed)}
          </div>
          <div className="truncate text-[10px] font-medium text-muted-foreground/75">
            {version || '—'}
          </div>
        </div>

        {status.lastError && (
          <p className="mt-3 line-clamp-2 break-words text-[10.5px] leading-relaxed text-destructive">
            {status.lastError}
          </p>
        )}
      </motion.article>
    )
  }

  if (layout === 'focus') {
    return (
      <motion.article
        {...motionProps}
        className={cn(cardClass, 'flex min-h-[252px] flex-col p-5')}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <h2 className="truncate text-[15px] font-semibold tracking-tight">{title}</h2>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] font-medium text-muted-foreground">
              <StateDot status={status} />
              {running ? (
                <span className="nexus-mono tabular-nums">{formatElapsed(elapsed)}</span>
              ) : (
                <span>{t(`state.${status.state}`)}</span>
              )}
            </div>
          </div>
          {settingsButton}
        </div>

        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-3">
          {power('size-14', 'size-5')}
        </div>

        {status.lastError && (
          <p className="line-clamp-2 break-words text-[11px] leading-relaxed text-destructive">
            {status.lastError}
          </p>
        )}
      </motion.article>
    )
  }

  if (layout === 'list') {
    return (
      <motion.article
        {...motionProps}
        className={cn(cardClass, 'flex items-center gap-3.5 px-4 py-3.5')}
      >
        <div
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-xl border transition-colors',
            running
              ? 'border-foreground/25 bg-foreground/[0.08] text-foreground'
              : 'border-border/70 bg-foreground/[0.035] text-muted-foreground'
          )}
        >
          <Icon className="size-4.5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-[14px] font-semibold tracking-tight">{title}</h2>
            <StateDot status={status} />
          </div>
          <p className="mt-0.5 truncate text-[11px] leading-relaxed text-muted-foreground">
            {status.lastError ? (
              <span className="text-destructive">{status.lastError}</span>
            ) : (
              subtitle
            )}
          </p>
        </div>

        <div className="hidden shrink-0 text-right sm:block">
          <div
            className={cn(
              'nexus-mono text-[15px] font-semibold tabular-nums leading-none',
              running ? 'text-foreground' : 'text-muted-foreground/40'
            )}
          >
            {formatElapsed(elapsed)}
          </div>
        </div>

        {settingsButton}
        {power('size-9', 'size-4')}
      </motion.article>
    )
  }

  // Classic is rendered by EnsembleTile; this fallback keeps the card sane if
  // a new layout is added before it gets a dedicated composition.
  return (
    <motion.article
      {...motionProps}
      className={cn(cardClass, 'flex min-h-[252px] flex-col p-5')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              'flex size-11 shrink-0 items-center justify-center rounded-2xl border transition-colors',
              running
                ? 'border-foreground/25 bg-foreground/[0.08] text-foreground'
                : 'border-border/70 bg-foreground/[0.035] text-muted-foreground'
            )}
          >
            <Icon className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-semibold tracking-tight">{title}</h2>
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium">
              <StateDot status={status} />
              <span className={cn(running ? 'text-foreground' : 'text-muted-foreground')}>
                {t(`state.${status.state}`)}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{power('size-10', 'size-4')}</div>
      </div>

      <div className="mt-3">{subtitleText}</div>

      <div className="mt-auto flex items-end justify-between gap-3 pt-5">
        <span
          className={cn(
            'inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5',
            running ? 'border-foreground/20 bg-foreground/[0.06]' : 'border-border/60 bg-foreground/[0.03]'
          )}
        >
          <span className={cn('size-1.5 rounded-full', running ? 'mono-dot-on' : 'bg-muted-foreground/30')} />
          <span
            className={cn(
              'nexus-mono text-[17px] font-semibold leading-none tracking-tight tabular-nums',
              running ? 'text-foreground' : 'text-muted-foreground/40'
            )}
          >
            {formatElapsed(elapsed)}
          </span>
        </span>
        {settingsButton}
      </div>

      {status.lastError && (
        <p className="mt-3 line-clamp-2 break-words text-[11px] leading-relaxed text-destructive">
          {status.lastError}
        </p>
      )}
    </motion.article>
  )
}

/* -------------------------------------------------------------------------
 * Page
 * ---------------------------------------------------------------------- */

const Home: React.FC = () => {
  const { t } = useTranslation('ui')
  const navigate = useNavigate()
  const tgws = useTgwsStore((s) => s.status)
  const zapret = useZapretStore((s) => s.status)
  const warp = useWarpStore((s) => s.status)
  const isZapretTesting = useZapretTestStore((s) => s.isRunning)
  const { appConfig } = useAppConfig()
  const zapretStrategy = appConfig?.zapret?.activeStrategy
  const warpConfigured = Boolean(appConfig?.warp?.privateKey && appConfig?.warp?.endpointHost)
  const warpAwg = Boolean(appConfig?.warp?.awg && Object.keys(appConfig.warp.awg).length > 0)
  const layout: HomeLayout = appConfig?.homeLayout ?? 'classic'
  const order: HomeCardKey[] = appConfig?.homeOrder ?? ['telegram', 'zapret', 'warp']

  const [community, setCommunity] = useState<CommunityState | null>(null)
  useEffect(() => {
    let alive = true
    const load = (): void => {
      getCommunityState()
        .then((next) => {
          if (alive) setCommunity(next)
        })
        .catch(() => void 0)
    }
    load()
    const id = window.setInterval(load, 60_000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  const toggleTgws = async (): Promise<void> => {
    try {
      if (tgws.state === 'running') await tgwsStop()
      else await tgwsStart()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t(tgws.state === 'running' ? 'home.stopTgError' : 'home.startTgError'), {
        description: msg
      })
    }
  }

  const toggleZapret = async (): Promise<void> => {
    if (zapret.state !== 'running' && !zapretStrategy) {
      navigate('/zapret', { state: { autoStart: true } })
      return
    }
    try {
      if (zapret.state === 'running') await zapretStop()
      else await zapretStart()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(
        t(zapret.state === 'running' ? 'home.stopZapretError' : 'home.startZapretError'),
        {
          description: msg
        }
      )
    }
  }

  const toggleWarp = async (): Promise<void> => {
    if (!warpConfigured) {
      navigate('/warp')
      return
    }
    try {
      if (warp.state === 'running') await warpStop()
      else await warpStart()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t(warp.state === 'running' ? 'home.warpStopError' : 'home.warpStartError'), {
        description: msg
      })
    }
  }

  const [reloading, setReloading] = useState(false)
  const activeCount = [tgws, zapret, warpConfigured ? warp : null].filter(
    (item) => item?.state === 'running'
  ).length
  const availableCount = 2 + (warpConfigured ? 1 : 0)

  const handleReloadAll = async (): Promise<void> => {
    if (reloading) return
    setReloading(true)
    try {
      const tasks: Promise<unknown>[] = []
      if (tgws.state === 'running' || tgws.state === 'error') {
        tasks.push(tgwsStop().then(() => tgwsStart()))
      }
      if (zapret.state === 'running' || zapret.state === 'error') {
        tasks.push(zapretStop().then(() => zapretStart()))
      }
      if (warpConfigured && (warp.state === 'running' || warp.state === 'error')) {
        tasks.push(warpStop().then(() => warpStart()))
      }
      if (tasks.length === 0) {
        toast.info(t('home.nothingToRestart'))
        return
      }
      await Promise.allSettled(tasks)
      toast.success(t('home.restarted'), { style: POWER_ON_BANNER_STYLE })
    } catch (e) {
      toast.error(t('home.restartFailed'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setReloading(false)
    }
  }

  const cards: Record<HomeCardKey, React.ReactNode> = {
    telegram: (
      <ServiceCard
        key="telegram"
        icon={TelegramIcon}
        title="Telegram"
        subtitle={t('home.telegramDesc')}
        version={
          appConfig?.tgws?.installedVersion
            ? `v${appConfig.tgws.installedVersion.replace(/^v/i, '')}`
            : undefined
        }
        status={tgws}
        onToggle={toggleTgws}
        layout={layout}
        index={0}
      />
    ),
    zapret: (
      <ServiceCard
        key="zapret"
        icon={ZapretIcon}
        title="Zapret"
        subtitle={zapretStrategy ? cleanStrategy(zapretStrategy) : t('home.selectStrategy')}
        version={appConfig?.zapret?.installedVersion}
        status={zapret}
        onToggle={toggleZapret}
        disabled={isZapretTesting}
        disabledReason={t('home.testingZapret')}
        layout={layout}
        index={1}
      />
    ),
    warp: (
      <ServiceCard
        key="warp"
        icon={Cloud}
        title={t('home.warpRow')}
        subtitle={
          warpConfigured
            ? `${warpAwg ? t('warp.protocolAmnezia') : t('warp.protocolWireguard')} · ${t('home.warpProfileReady')}`
            : t('home.warpNotConfigured')
        }
        version={
          warpConfigured
            ? warpAwg
              ? t('warp.protocolAmnezia')
              : t('warp.protocolWireguard')
            : undefined
        }
        status={warp}
        onToggle={toggleWarp}
        onSettings={() => navigate('/warp')}
        layout={layout}
        index={2}
      />
    )
  }

  const tiles: Record<HomeCardKey, React.ReactNode> = {
    telegram: (
      <EnsembleTile
        key="telegram"
        icon={TelegramIcon}
        title="Telegram"
        subtitle={t('home.telegramDesc')}
        version={
          appConfig?.tgws?.installedVersion
            ? `v${appConfig.tgws.installedVersion.replace(/^v/i, '')}`
            : undefined
        }
        status={tgws}
        onToggle={toggleTgws}
        index={0}
      />
    ),
    zapret: (
      <EnsembleTile
        key="zapret"
        icon={ZapretIcon}
        title="Zapret"
        subtitle={zapretStrategy ? cleanStrategy(zapretStrategy) : t('home.selectStrategy')}
        version={appConfig?.zapret?.installedVersion}
        status={zapret}
        onToggle={toggleZapret}
        disabled={isZapretTesting}
        disabledReason={t('home.testingZapret')}
        index={1}
      />
    ),
    warp: (
      <EnsembleTile
        key="warp"
        icon={Cloud}
        title={t('home.warpRow')}
        subtitle={
          warpConfigured
            ? `${warpAwg ? t('warp.protocolAmnezia') : t('warp.protocolWireguard')} · ${t('home.warpProfileReady')}`
            : t('home.warpNotConfigured')
        }
        version={
          warpConfigured
            ? warpAwg
              ? t('warp.protocolAmnezia')
              : t('warp.protocolWireguard')
            : undefined
        }
        status={warp}
        onToggle={toggleWarp}
        onSettings={() => navigate('/warp')}
        index={2}
      />
    )
  }

  const online = community?.online === true
  const onlineLabel = online
    ? t('home.onlineUsers', { count: community?.onlineUsers ?? 0 })
    : t('home.communityOffline')

  return (
    <BasePage title={t('home.title')}>
      <div className="nexus-stagger mx-auto flex w-full max-w-5xl flex-col gap-7 px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <div className="nexus-eyebrow">Netlyfly · Control</div>
            <h1 className="mt-2.5 text-[34px] font-semibold leading-[0.94] tracking-[-0.045em]">
              {t('home.connections')}
            </h1>
            <p className="mt-3 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
              {t('home.subtitle')}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-foreground/10 bg-foreground/[0.035] px-3 py-1.5 text-[11px] text-muted-foreground">
              <span className={cn('size-1.5 rounded-full', online ? 'mono-dot-on' : 'bg-muted-foreground/25')} />
              {onlineLabel}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => void handleReloadAll()}
              disabled={reloading || activeCount === 0}
              title={t('home.restartHint')}
            >
              <RotateCw className={cn('size-3.5', reloading && 'animate-spin')} />
              {t('actions.restartProcesses')}
            </Button>
          </div>
        </header>

        {layout === 'classic' ? (
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 30 }}
            className="mono-deck"
          >
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-foreground/[0.07] px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="mono-icon size-9 rounded-xl">
                  <Activity className="size-4" />
                </span>
                <div>
                  <div className="nexus-eyebrow text-[8.5px]">Network control</div>
                  <div className="mt-1 text-[12.5px] font-semibold tracking-tight">
                    {t('home.connections')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/[0.035] px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
                  <span className={cn('size-1.5 rounded-full', activeCount > 0 ? 'mono-dot-on' : 'bg-muted-foreground/30')} />
                  {activeCount} / {availableCount} active
                </span>
              </div>
            </div>

            <div className="relative z-10 grid divide-y divide-foreground/[0.07] md:grid-cols-3 md:divide-x md:divide-y-0">
              {order.map((key) => tiles[key])}
            </div>
          </motion.section>
        ) : (
          <div
            className={cn(
              'grid gap-4',
              layout === 'list' ? 'grid-cols-1' : 'md:grid-cols-2 min-[900px]:grid-cols-3!'
            )}
          >
            {order.map((key) => cards[key])}
          </div>
        )}

        {!zapretStrategy && (
          <p className="text-center text-[11.5px] text-muted-foreground">
            {t('home.selectStrategy')}
          </p>
        )}
      </div>
    </BasePage>
  )
}

export default Home
