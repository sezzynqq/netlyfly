import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useTgwsStore } from '@renderer/store/tgws-store'
import {
  tgwsGetLink,
  tgwsStart,
  tgwsStop,
  tgwsRestart,
  tgwsCheckUpdate,
  tgwsInstallUpdate,
  tgwsDismissUpdate,
  writeClipboard,
  openTelegramLink,
  type ComponentRelease,
  type TgwsUpdateInfo
} from '@renderer/utils/ipc'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { Button } from '@renderer/components/ui/button'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@renderer/components/ui/accordion'
import VersionPicker from '@renderer/components/version-picker'
import {
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Pause,
  Power,
  RotateCw,
  Search
} from 'lucide-react'
import TelegramIcon from '@renderer/components/telegram-icon'
import ReloadTgwsIcon from '@renderer/components/reload-tgws-icon'
import BasePage from '@renderer/components/base/base-page'
import { cn, POWER_ON_BANNER_STYLE, BUNDLED_TGWS_VERSION } from '@renderer/lib/utils'

const POWER_ON_TOAST_STYLE = POWER_ON_BANNER_STYLE

function generateTgwsSecret(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const StatusBadge: React.FC<{ state: CoreStatusState }> = ({ state }) => {
  const { t } = useTranslation('ui')
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        state === 'running' && 'border-foreground/25 bg-foreground/[0.08] text-foreground',
        state === 'error' && 'border-destructive/25 bg-destructive/10 text-destructive',
        (state === 'starting' || state === 'stopping') &&
          'border-foreground/25 bg-foreground/10 text-foreground',
        state === 'stopped' && 'border-border bg-muted/60 text-muted-foreground'
      )}
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          state === 'running' && 'bg-foreground',
          state === 'error' && 'bg-destructive',
          (state === 'starting' || state === 'stopping') && 'bg-foreground',
          state === 'stopped' && 'bg-muted-foreground/50'
        )}
      />
      {t(`state.${state}`)}
    </span>
  )
}

const InfoRow: React.FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-3 px-4 py-2.5">
    <dt className="shrink-0 text-[12px] text-muted-foreground">{label}</dt>
    <dd className="min-w-0 truncate text-right text-[12px] font-medium">{children}</dd>
  </div>
)

const TelegramPage: React.FC = () => {
  const { t } = useTranslation('ui')
  const status = useTgwsStore((s) => s.status)
  const { appConfig, patchAppConfig, mutateAppConfig } = useAppConfig()
  const [link, setLink] = useState('')
  const [localVersion, setLocalVersion] = useState<string | null>(null)
  const tgws = appConfig?.tgws

  const [powerPending, setPowerPending] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    tgwsGetLink().then(setLink).catch(() => setLink(''))
  }, [tgws?.host, tgws?.port, tgws?.secret, status.state])

  const running = status.state === 'running'
  const endpoint = `${tgws?.host ?? '127.0.0.1'}:${tgws?.port ?? 1443}`

  const [updateInfo, setUpdateInfo] = useState<TgwsUpdateInfo | null>(null)
  const [installing, setInstalling] = useState(false)
  const installingRef = useRef(false)

  const version = localVersion ?? tgws?.installedVersion ?? updateInfo?.installed ?? BUNDLED_TGWS_VERSION

  useEffect(() => {
    tgwsCheckUpdate(false).then(setUpdateInfo).catch(() => setUpdateInfo(null))
  }, [])

  const showBanner =
    !!updateInfo && updateInfo.hasUpdate && !updateInfo.dismissed && !!updateInfo.assetUrl

  const checkUpdates = async (manual: boolean): Promise<void> => {
    if (checking) return
    setChecking(true)
    try {
      const info = await tgwsCheckUpdate(true)
      setUpdateInfo(info)
      if (!manual) return
      if (info.hasUpdate && info.latest) {
        toast.info(t('telegram.updateFound', { version: info.latest }))
      } else {
        toast.success(t('telegram.noUpdate'), { style: POWER_ON_TOAST_STYLE })
      }
    } catch (e) {
      if (manual) {
        toast.error(t('telegram.checkFailed'), {
          description: e instanceof Error ? e.message : String(e)
        })
      }
    } finally {
      setChecking(false)
    }
  }

  const installUpdate = async (release?: ComponentRelease): Promise<void> => {
    const assetUrl = release?.assetUrl ?? updateInfo?.assetUrl
    const targetVersion = release?.version ?? updateInfo?.latest
    if (installingRef.current || !assetUrl) return
    installingRef.current = true
    setInstalling(true)
    const tId = toast.loading(t('telegram.installing'), {
      description: release?.assetName ?? (targetVersion ? `v${targetVersion}` : undefined)
    })
    try {
      const res = await tgwsInstallUpdate(assetUrl, targetVersion)
      const mb = (res.sizeBytes / (1024 * 1024)).toFixed(1)
      const installed = res.installedVersion ?? targetVersion
      if (installed) setLocalVersion(installed)
      toast.success(t('telegram.updateDone'), {
        id: tId,
        description: t('telegram.updateDoneDesc', {
          version: installed ?? '—',
          size: mb
        }),
        style: POWER_ON_TOAST_STYLE
      })
      const fresh = await tgwsCheckUpdate(true).catch(() => null)
      setUpdateInfo(fresh)
      mutateAppConfig()
      if (running) {
        try {
          await tgwsStart()
        } catch {
          /* user can retry from the power button */
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t('telegram.updateError'), { id: tId, description: msg })
    } finally {
      setInstalling(false)
      installingRef.current = false
    }
  }

  const dismissUpdate = (): void => {
    if (!updateInfo?.latest) return
    void tgwsDismissUpdate(updateInfo.latest).catch(() => void 0)
    setUpdateInfo({ ...updateInfo, dismissed: true })
  }

  const regeneratingRef = useRef(false)
  const [regenerating, setRegenerating] = useState(false)
  const handleRegenerateLink = async (): Promise<void> => {
    if (regeneratingRef.current || !tgws) return
    regeneratingRef.current = true
    setRegenerating(true)
    try {
      const newSecret = generateTgwsSecret()
      await patchAppConfig({ tgws: { ...tgws, secret: newSecret } })
      try {
        const updated = await tgwsGetLink()
        setLink(updated)
      } catch {
        setLink('')
      }
      if (running) {
        await tgwsRestart().catch(() => void 0)
      }
      toast.success(t('telegram.regenerated'), { style: POWER_ON_TOAST_STYLE })
    } finally {
      setRegenerating(false)
      regeneratingRef.current = false
    }
  }

  const togglePower = async (): Promise<void> => {
    if (powerPending) return
    const next = !running
    setPowerPending(true)
    try {
      if (next) await tgwsStart()
      else await tgwsStop()
    } catch (e) {
      toast.error(t(next ? 'telegram.startError' : 'telegram.stopError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setPowerPending(false)
    }
  }

  const restart = async (): Promise<void> => {
    if (restarting) return
    setRestarting(true)
    const tId = toast.loading(t('actions.restart'))
    try {
      await tgwsRestart()
      toast.success(t('telegram.restarted'), { id: tId, style: POWER_ON_TOAST_STYLE })
    } catch (e) {
      toast.error(t('telegram.restartError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setRestarting(false)
    }
  }

  const ipcLoading = status.state === 'starting' || status.state === 'stopping'
  const powerBusy = powerPending || ipcLoading

  return (
    <BasePage title={t('telegram.title')}>
      <div className="nexus-stagger mx-auto w-full max-w-4xl space-y-5 px-6 py-6">
        {showBanner && updateInfo && (
          <div
            className={cn(
              'nexus-glass flex items-center gap-3 rounded-xl px-4 py-3',
              installing && 'pointer-events-none opacity-80'
            )}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              {installing ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">
                {installing
                  ? t('telegram.installing')
                  : t('telegram.updateBanner', { version: updateInfo.latest })}
              </div>
              <div className="truncate text-[11.5px] text-muted-foreground">
                {installing
                  ? t('telegram.installingDesc')
                  : t('telegram.installed', { version: updateInfo.installed ?? '?' })}
              </div>
            </div>
            {!installing && (
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={dismissUpdate}>
                  {t('actions.later')}
                </Button>
                <Button size="sm" onClick={() => void installUpdate()}>
                  <Download className="size-3.5" />
                  {t('actions.update')}
                </Button>
              </div>
            )}
          </div>
        )}

        <header className="nexus-glass flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <TelegramIcon className="size-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-semibold tracking-tight">{t('telegram.heading')}</h1>
                <StatusBadge state={status.state} />
              </div>
              <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
                {t('telegram.desc')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void checkUpdates(true)}
              disabled={checking || installing}
            >
              {checking ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
              {t('telegram.check')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void restart()}
              disabled={restarting || (!running && status.state !== 'error')}
            >
              <RotateCw className={cn('size-3.5', restarting && 'animate-spin')} />
              {t('actions.restart')}
            </Button>
            <Button
              variant={running ? 'outline' : 'default'}
              size="sm"
              onClick={() => void togglePower()}
              disabled={powerBusy}
            >
              {powerBusy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : running ? (
                <Pause className="size-3.5" />
              ) : (
                <Power className="size-3.5" />
              )}
              {powerBusy ? t(`state.${status.state}`) : running ? t('actions.stop') : t('actions.start')}
            </Button>
          </div>
        </header>

        <Accordion type="single" collapsible defaultValue="proxy" className="nexus-glass rounded-2xl px-4">
          <AccordionItem value="proxy" className="border-0">
            <AccordionTrigger className="py-4 hover:no-underline">
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <TelegramIcon className="size-5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold">{t('telegram.proxy')}</span>
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    {endpoint} · v{version}
                  </span>
                </span>
              </span>
              <StatusBadge state={status.state} />
            </AccordionTrigger>
            <AccordionContent>
              <dl className="divide-y divide-border/60">
                <InfoRow label={t('telegram.address')}>
                  <span className="font-mono text-[11.5px]">{endpoint}</span>
                </InfoRow>
                <InfoRow label={t('telegram.protocol')}>MTProto / WebSocket</InfoRow>
                <InfoRow label={t('telegram.version')}>v{version}</InfoRow>
              </dl>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <section className="nexus-glass overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
            <h2 className="text-[14px] font-semibold">{t('telegram.connection')}</h2>
            <span className="text-[10.5px] text-muted-foreground">
              {link ? t('telegram.readyToUse') : t('telegram.linkPlaceholder')}
            </span>
          </div>

          <div className="space-y-3 p-4">
            <div className="rounded-xl border border-border/70 bg-background/25 p-2">
              <code className="block select-all break-all px-2 py-1 text-[11.5px] leading-relaxed">
                {link || t('telegram.linkPlaceholder')}
              </code>
            </div>

            <p className="text-[12px] leading-relaxed text-muted-foreground">
              {t('telegram.instructions')}
            </p>
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground/80">
              <KeyRound className="mt-0.5 size-3.5 shrink-0" />
              {t('telegram.secretNote')}
            </p>

            <div className="grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-3">
              <Button
                size="sm"
                variant="outline"
                className="h-auto justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left"
                onClick={async () => {
                  if (!link) return
                  await writeClipboard(link)
                  toast.success(t('telegram.copied'), { style: POWER_ON_TOAST_STYLE })
                }}
                disabled={!link}
              >
                <Copy className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-col items-start">
                  <span className="text-[12px] font-medium">{t('telegram.copyLink')}</span>
                  <span className="text-[10.5px] font-normal text-muted-foreground">
                    {t('telegram.copyLinkHint')}
                  </span>
                </span>
              </Button>
              <Button
                size="sm"
                className="h-auto justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left"
                onClick={() => link && openTelegramLink(link).catch(() => void 0)}
                disabled={!link}
              >
                <ExternalLink className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-col items-start">
                  <span className="text-[12px] font-medium">{t('telegram.openLink')}</span>
                  <span className="text-[10.5px] font-normal opacity-80">
                    {t('telegram.openLinkHint')}
                  </span>
                </span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-auto justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-muted-foreground"
                onClick={() => void handleRegenerateLink()}
                disabled={regenerating}
              >
                {regenerating ? (
                  <Loader2 className="size-4 shrink-0 animate-spin" />
                ) : (
                  <ReloadTgwsIcon className="size-4 shrink-0" />
                )}
                <span className="flex min-w-0 flex-col items-start">
                  <span className="text-[12px] font-medium">{t('telegram.regenerate')}</span>
                  <span className="text-[10.5px] font-normal text-muted-foreground">
                    {t('telegram.regenerateHint')}
                  </span>
                </span>
              </Button>
            </div>
          </div>
        </section>

        <VersionPicker
          kind="tgws"
          installedVersion={version}
          onInstall={(release) => installUpdate(release)}
        />

        {status.lastError && (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="text-[12px] font-medium text-destructive">{t('telegram.errorTitle')}</div>
            <p className="mt-1 break-words text-[12px] text-destructive/90">{status.lastError}</p>
          </div>
        )}
      </div>
    </BasePage>
  )
}

export default TelegramPage
