import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, Check, Download, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import ZapretIcon from '@renderer/components/zapret-icon'
import TelegramIcon from '@renderer/components/telegram-icon'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import {
  tgwsCheckUpdate,
  tgwsInstallUpdate,
  zapretCheckUpdate,
  zapretInstallUpdate
} from '@renderer/utils/ipc'
import { cn } from '@renderer/lib/utils'

const SETUP_KEY = 'netlyfly.setup.v1'
const WELCOME_KEY = 'netlyfly.welcome.v1'

type ComponentKey = 'zapret' | 'tgws'
type Phase = 'checking' | 'ready' | 'outdated' | 'installing' | 'done' | 'error'

interface Row {
  phase: Phase
  installed?: string
  latest?: string
  assetUrl?: string
  message?: string
}

const hasSeenWelcome = (): boolean => localStorage.getItem(WELCOME_KEY) === '1'
const hasCompletedSetup = (): boolean => localStorage.getItem(SETUP_KEY) === '1'

const initialRows: Record<ComponentKey, Row> = {
  zapret: { phase: 'checking' },
  tgws: { phase: 'checking' }
}

/**
 * First-run component installer. Bundled builds go stale quickly, so instead of
 * shipping old binaries we ask the official release feeds for the newest Zapret
 * and TgWS archives and install them before the user starts working.
 */
const ComponentSetupOverlay: React.FC = () => {
  const { t } = useTranslation('ui')
  const { appConfig, mutateAppConfig } = useAppConfig()
  const [open, setOpen] = useState(() => hasSeenWelcome() && !hasCompletedSetup())
  const [rows, setRows] = useState<Record<ComponentKey, Row>>(initialRows)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (hasCompletedSetup()) return
    const reveal = (): void => {
      if (hasSeenWelcome() && !hasCompletedSetup()) setOpen(true)
    }
    window.addEventListener('netlyfly:welcome-done', reveal)
    const timer = window.setInterval(reveal, 900)
    return () => {
      window.removeEventListener('netlyfly:welcome-done', reveal)
      window.clearInterval(timer)
    }
  }, [])

  const check = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setRows({
      zapret: { phase: 'checking' },
      tgws: { phase: 'checking' }
    })
    const [zapret, tgws] = await Promise.allSettled([
      zapretCheckUpdate(true),
      tgwsCheckUpdate(true)
    ])

    const next: Record<ComponentKey, Row> = {
      zapret: { phase: 'error' },
      tgws: { phase: 'error' }
    }

    if (zapret.status === 'fulfilled') {
      const info = zapret.value
      const installed = info.installed ?? appConfig?.zapret?.installedVersion
      next.zapret = info.hasUpdate
        ? { phase: 'outdated', installed, latest: info.latest, assetUrl: info.assetUrl }
        : installed
          ? { phase: 'ready', installed, latest: info.latest ?? installed }
          : { phase: 'outdated', installed, latest: info.latest, assetUrl: info.assetUrl }
      if (!info.hasUpdate && !installed && !info.assetUrl) {
        next.zapret = {
          phase: 'error',
          message: t('setup.noRelease')
        }
      }
    } else {
      next.zapret = {
        phase: 'error',
        message: zapret.reason instanceof Error ? zapret.reason.message : String(zapret.reason)
      }
    }

    if (tgws.status === 'fulfilled') {
      const info = tgws.value
      const installed = info.installed ?? appConfig?.tgws?.installedVersion
      next.tgws = info.hasUpdate
        ? { phase: 'outdated', installed, latest: info.latest, assetUrl: info.assetUrl }
        : installed
          ? { phase: 'ready', installed, latest: info.latest ?? installed }
          : { phase: 'outdated', installed, latest: info.latest, assetUrl: info.assetUrl }
      if (!info.hasUpdate && !installed && !info.assetUrl) {
        next.tgws = {
          phase: 'error',
          message: t('setup.noRelease')
        }
      }
    } else {
      next.tgws = {
        phase: 'error',
        message: tgws.reason instanceof Error ? tgws.reason.message : String(tgws.reason)
      }
    }

    setRows(next)
    setBusy(false)
  }

  useEffect(() => {
    if (!open) return
    void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const finish = (): void => {
    localStorage.setItem(SETUP_KEY, '1')
    setOpen(false)
  }

  const installAll = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    const queue: ComponentKey[] = ['zapret', 'tgws']
    for (const key of queue) {
      const row = rows[key]
      if (row.phase === 'ready' || row.phase === 'done') continue
      if (!row.assetUrl) {
        setRows((current) => ({
          ...current,
          [key]: { ...current[key], phase: 'error', message: t('setup.noRelease') }
        }))
        continue
      }
      setRows((current) => ({ ...current, [key]: { ...current[key], phase: 'installing' } }))
      try {
        if (key === 'zapret') {
          const result = await zapretInstallUpdate(row.assetUrl, row.latest)
          setRows((current) => ({
            ...current,
            zapret: {
              ...current.zapret,
              phase: 'done',
              installed: result.installedVersion ?? current.zapret.latest
            }
          }))
        } else {
          const result = await tgwsInstallUpdate(row.assetUrl, row.latest)
          setRows((current) => ({
            ...current,
            tgws: {
              ...current.tgws,
              phase: 'done',
              installed: result.installedVersion ?? current.tgws.latest
            }
          }))
        }
      } catch (e) {
        setRows((current) => ({
          ...current,
          [key]: {
            ...current[key],
            phase: 'error',
            message: e instanceof Error ? e.message : String(e)
          }
        }))
      }
    }
    mutateAppConfig()
    setBusy(false)
  }

  if (!open) return null

  const bothReady = (['zapret', 'tgws'] as ComponentKey[]).every((key) => {
    const phase = rows[key].phase
    return phase === 'ready' || phase === 'done'
  })
  const needsInstall = (['zapret', 'tgws'] as ComponentKey[]).some(
    (key) => rows[key].phase === 'outdated' || rows[key].phase === 'error'
  )

  const renderRow = (
    key: ComponentKey,
    Icon: React.ComponentType<{ className?: string }>,
    title: string
  ): React.ReactNode => {
    const row = rows[key]
    const statusText =
      row.phase === 'checking'
        ? t('setup.checking')
        : row.phase === 'ready'
          ? t('setup.upToDate', { version: row.installed ?? row.latest ?? '—' })
          : row.phase === 'outdated'
            ? t('setup.updateAvailable', { from: row.installed ?? '—', to: row.latest ?? '—' })
            : row.phase === 'installing'
              ? t('setup.installing')
              : row.phase === 'done'
                ? t('setup.installed', { version: row.installed ?? row.latest ?? '—' })
                : (row.message ?? t('setup.failed'))

    return (
      <div
        key={key}
        className="flex items-start gap-3 rounded-2xl border border-border/60 bg-foreground/[0.025] px-3.5 py-3"
      >
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-foreground/[0.035]">
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-semibold">{title}</span>
            {row.phase === 'done' || row.phase === 'ready' ? (
              <Check className="size-3.5 shrink-0 text-foreground" />
            ) : null}
            {row.phase === 'error' ? (
              <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
            ) : null}
            {(row.phase === 'checking' || row.phase === 'installing') && (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
            )}
          </div>
          <p
            className={cn(
              'mt-1 break-words text-[11px] leading-relaxed',
              row.phase === 'error' ? 'text-destructive' : 'text-muted-foreground'
            )}
          >
            {statusText}
          </p>
        </div>
      </div>
    )
  }

  return createPortal(
    <div className="nexus-welcome" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="nexus-welcome-scrim" aria-hidden="true" />
      <div className="nexus-welcome-card w-full max-w-[620px]">
        <div className="p-6 sm:p-8">
          <div className="flex items-center gap-2.5">
            <span className="nexus-eyebrow">NETLYFLY</span>
            <span className="h-px w-7 bg-border" aria-hidden="true" />
            <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/80">
              {t('setup.badge')}
            </span>
          </div>

          <h1
            id="setup-title"
            className="mt-4 text-[30px] font-semibold leading-[1.02] tracking-[-0.045em]"
          >
            {t('setup.title')}
          </h1>
          <p className="mt-3 max-w-[34rem] text-[12.5px] leading-relaxed text-muted-foreground">
            {t('setup.desc')}
          </p>

          <div className="mt-5 space-y-2">
            {renderRow('zapret', ZapretIcon, 'Zapret')}
            {renderRow('tgws', TelegramIcon, 'TgWS')}
          </div>

          <p className="mt-4 text-[10.5px] leading-relaxed text-muted-foreground/75">
            {t('setup.note')}
          </p>

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={finish}
              className="text-[11px] font-medium text-muted-foreground/70 transition-colors hover:text-foreground"
            >
              {t('setup.skip')}
            </button>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => void check()}
                disabled={busy}
                title={t('setup.recheck')}
              >
                <RefreshCw className={cn('size-4', busy && 'animate-spin')} />
                {t('setup.recheck')}
              </Button>

              {bothReady ? (
                <Button className="rounded-full" onClick={finish}>
                  {t('setup.continue')}
                  <ArrowRight className="size-4" />
                </Button>
              ) : (
                <Button
                  className="rounded-full"
                  onClick={() => void installAll()}
                  disabled={busy || !needsInstall}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                  {t('setup.install')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default ComponentSetupOverlay
