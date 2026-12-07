import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FlaskConical,
  Gamepad2,
  Loader2,
  Network,
  Pause,
  Power,
  RotateCw,
  Save,
  Search,
  ShieldAlert,
  WandSparkles,
  X,
  XCircle
} from 'lucide-react'
import { useZapretStore } from '@renderer/store/zapret-store'
import { useZapretTestStore } from '@renderer/store/zapret-test-store'
import {
  zapretListStrategies,
  zapretStart,
  zapretStop,
  zapretRestart,
  zapretCheckUpdate,
  zapretInstallUpdate,
  zapretDismissUpdate,
  zapretRunStrategyTest,
  zapretRuntimeOptions,
  zapretSetRuntimeOptions,
  zapretGetExclusions,
  zapretSaveExclusions,
  openExternal,
  type ComponentRelease,
  type ZapretUpdateInfo
} from '@renderer/utils/ipc'
import VersionPicker from '@renderer/components/version-picker'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@renderer/components/ui/accordion'
import ZapretIcon from '@renderer/components/zapret-icon'
import { cn, BUNDLED_ZAPRET_VERSION, POWER_ON_BANNER_STYLE } from '@renderer/lib/utils'
import BasePage from '@renderer/components/base/base-page'

const cleanStrategy = (file: string | undefined): string =>
  file ? file.replace(/\.bat$/i, '') : '—'

const ZAPRET_URL = 'https://github.com/Flowseal/zapret-discord-youtube'

const StatusBadge: React.FC<{ state: CoreStatusState }> = ({ state }) => {
  const { t } = useTranslation('ui')
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        state === 'running' &&
          'border-foreground/25 bg-foreground/[0.08] text-foreground',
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

/**
 * Ten-segment signal bars: a compact visual score instead of the raw "7/10"
 * fraction. The exact counts stay available in the tooltip.
 */
const ScoreBars: React.FC<{
  score: number
  okCount: number
  totalCount: number
  tone: 'ok' | 'bad'
}> = ({ score, okCount, totalCount, tone }) => {
  const filled = Math.max(0, Math.min(10, Math.round(score * 10)))
  return (
    <span className="flex shrink-0 items-center gap-2" title={`${okCount}/${totalCount}`}>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {Array.from({ length: 10 }).map((_, index) => (
          <span
            key={index}
            className={cn(
              'w-[3px] rounded-full transition-colors duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
              index < filled
                ? tone === 'ok'
                  ? 'bg-foreground'
                  : 'bg-destructive'
                : 'bg-muted-foreground/20',
              index < 3 ? 'h-2' : index < 7 ? 'h-2.5' : 'h-3'
            )}
          />
        ))}
      </span>
      <span
        className={cn(
          'text-[11px] font-semibold tabular-nums',
          tone === 'ok' ? 'text-foreground' : 'text-destructive'
        )}
      >
        {Math.round(score * 100)}%
      </span>
    </span>
  )
}

const Zapret: React.FC = () => {
  const { t } = useTranslation('ui')
  const status = useZapretStore((s) => s.status)
  const { appConfig, patchAppConfig, mutateAppConfig } = useAppConfig()
  const [strategies, setStrategies] = useState<
    { file: string; title: string; description: string }[]
  >([])
  const zapret = appConfig?.zapret
  const active = zapret?.activeStrategy
  const allTraffic = zapret?.allTraffic === true
  const autoBest = zapret?.autoBestStrategy !== false

  const [savingAllTraffic, setSavingAllTraffic] = useState(false)
  const [powerPending, setPowerPending] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [localVersion, setLocalVersion] = useState<string | null>(null)
  const [safetyDismissed, setSafetyDismissed] = useState(false)

  const [runtime, setRuntime] = useState<ZapretRuntimeOptions | null>(null)
  const [savingRuntime, setSavingRuntime] = useState(false)
  const [exclusions, setExclusions] = useState({ domains: '', ips: '' })
  const [savingExclusions, setSavingExclusions] = useState(false)

  const location = useLocation()
  const navigate = useNavigate()
  const autoStartRef = useRef<boolean>(
    Boolean((location.state as { autoStart?: boolean } | null)?.autoStart)
  )

  const [updateInfo, setUpdateInfo] = useState<ZapretUpdateInfo | null>(null)
  const [installing, setInstalling] = useState(false)
  const installingRef = useRef(false)

  const testProgress = useZapretTestStore((s) => s.progress)
  const testReport = useZapretTestStore((s) => s.report)
  const isTestRunning = useZapretTestStore((s) => s.isRunning)
  const autoTestStartedRef = useRef(false)

  const refreshStrategies = (): void => {
    zapretListStrategies()
      .then(setStrategies)
      .catch(() => setStrategies([]))
  }

  const startTest = (): void => {
    if (useZapretTestStore.getState().isRunning) return
    useZapretTestStore.getState().set({
      isRunning: true,
      progress: { phase: 'starting' }
    })
    zapretRunStrategyTest().catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t('zapret.testError'), { description: msg })
      useZapretTestStore.getState().set({
        isRunning: false,
        progress: { phase: 'error', message: msg }
      })
    })
  }

  useEffect(() => {
    refreshStrategies()
    zapretCheckUpdate(false)
      .then(setUpdateInfo)
      .catch(() => setUpdateInfo(null))

    const timer = setTimeout(() => {
      if (autoTestStartedRef.current) return
      const s = useZapretTestStore.getState()
      if (s.report || s.isRunning) return
      autoTestStartedRef.current = true
      zapretListStrategies()
        .then((list) => {
          if (list.length > 0) startTest()
        })
        .catch(() => void 0)
    }, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Runtime toggles live in the Flowseal bundle files, so they are loaded
  // from the main process rather than inferred from the app config.
  useEffect(() => {
    zapretRuntimeOptions()
      .then(setRuntime)
      .catch(() => void 0)
    zapretGetExclusions()
      .then((value) =>
        setExclusions({
          domains: value.domains.join('\n'),
          ips: value.ips.join('\n')
        })
      )
      .catch(() => void 0)
  }, [])

  // The backend applies the winning strategy at the end of a sweep. Refresh
  // the config so the active check mark and the parameters card follow it.
  const wasTestRunning = useRef(isTestRunning)
  useEffect(() => {
    const previous = wasTestRunning.current
    wasTestRunning.current = isTestRunning
    if (!previous || isTestRunning) return
    mutateAppConfig()
  }, [isTestRunning, mutateAppConfig])

  const checkUpdates = async (manual: boolean): Promise<void> => {
    if (checking) return
    setChecking(true)
    try {
      const info = await zapretCheckUpdate(true)
      setUpdateInfo(info)
      if (!manual) return
      if (info.hasUpdate && info.latest) {
        toast.info(t('zapret.updateFound', { version: info.latest }))
      } else {
        toast.success(t('zapret.noUpdate'), { style: POWER_ON_BANNER_STYLE })
      }
    } catch (e) {
      if (manual) {
        toast.error(t('zapret.checkFailed'), {
          description: e instanceof Error ? e.message : String(e)
        })
      }
    } finally {
      setChecking(false)
    }
  }

  const showBanner =
    !!updateInfo && updateInfo.hasUpdate && !updateInfo.dismissed && !!updateInfo.assetUrl

  const installUpdate = async (release?: ComponentRelease): Promise<void> => {
    const assetUrl = release?.assetUrl ?? updateInfo?.assetUrl
    const targetVersion = release?.version ?? updateInfo?.latest
    if (installingRef.current || !assetUrl) return
    installingRef.current = true
    setInstalling(true)
    const tId = toast.loading(t('zapret.installingTitle'), {
      description: release?.assetName ?? (targetVersion ? `v${targetVersion}` : undefined)
    })
    try {
      const res = await zapretInstallUpdate(assetUrl, targetVersion)
      const installed = res.installedVersion ?? targetVersion
      if (installed) setLocalVersion(installed)
      toast.success(t('zapret.updateDone'), {
        id: tId,
        description: t('zapret.updateDoneDesc', {
          version: installed ?? '—',
          count: res.strategies
        }),
        style: POWER_ON_BANNER_STYLE
      })
      refreshStrategies()
      if (zapret && active) {
        const fresh = await zapretListStrategies().catch(() => [])
        if (!fresh.some((s) => s.file === active)) {
          await patchAppConfig({ zapret: { ...zapret, activeStrategy: undefined } })
        }
      }
      const fresh = await zapretCheckUpdate(true).catch(() => null)
      setUpdateInfo(fresh)
      mutateAppConfig()
    } catch (e) {
      toast.error(t('zapret.updateError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setInstalling(false)
      installingRef.current = false
    }
  }

  const dismissUpdate = (): void => {
    if (!updateInfo?.latest) return
    void zapretDismissUpdate(updateInfo.latest).catch(() => void 0)
    setUpdateInfo({ ...updateInfo, dismissed: true })
  }

  const togglePower = async (): Promise<void> => {
    if (powerPending || isTestRunning) return
    const next = status.state !== 'running'
    if (next && !active) {
      toast.error(t('zapret.pickFirst'), { description: t('zapret.pickFirstDesc') })
      return
    }
    setPowerPending(true)
    try {
      if (next) await zapretStart()
      else await zapretStop()
    } catch (e) {
      toast.error(t(next ? 'zapret.startError' : 'zapret.stopError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setPowerPending(false)
    }
  }

  const restart = async (): Promise<void> => {
    if (restarting || isTestRunning) return
    setRestarting(true)
    const tId = toast.loading(t('actions.restart'))
    try {
      await zapretRestart()
      toast.success(t('zapret.restarted'), { id: tId, style: POWER_ON_BANNER_STYLE })
    } catch (e) {
      toast.error(t('zapret.restartError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setRestarting(false)
    }
  }

  const applyAllTraffic = async (next: boolean): Promise<void> => {
    if (!zapret || savingAllTraffic) return
    setSavingAllTraffic(true)
    try {
      await patchAppConfig({ zapret: { ...zapret, allTraffic: next } })
      if (status.state === 'running') {
        const tId = toast.loading(t('actions.restart'))
        try {
          await zapretRestart()
          toast.success(t(next ? 'zapret.modeOn' : 'zapret.modeOff'), {
            id: tId,
            description: t('zapret.modeAppliedRestart')
          })
        } catch (e) {
          toast.error(t('zapret.restartError'), {
            id: tId,
            description: e instanceof Error ? e.message : String(e)
          })
        }
      } else {
        toast.success(t(next ? 'zapret.modeOn' : 'zapret.modeOff'), {
          description: t('zapret.modeAppliedNext')
        })
      }
    } catch (e) {
      toast.error(t('zapret.modeSaveError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setSavingAllTraffic(false)
    }
  }

  const applyRuntimeOptions = async (patch: {
    gameFilter?: boolean
    ipsetMode?: 'none' | 'loaded' | 'any'
  }): Promise<void> => {
    if (savingRuntime) return
    setSavingRuntime(true)
    try {
      const result = await zapretSetRuntimeOptions(patch)
      setRuntime(result)
      mutateAppConfig()
      toast.success(
        result.restarted ? t('zapret.optionsAppliedRestart') : t('zapret.optionsApplied'),
        { style: POWER_ON_BANNER_STYLE }
      )
    } catch (e) {
      toast.error(t('zapret.optionsError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setSavingRuntime(false)
    }
  }

  const toggleAutoBest = async (next: boolean): Promise<void> => {
    if (!zapret) return
    await patchAppConfig({ zapret: { ...zapret, autoBestStrategy: next } })
  }

  const splitExclusionLines = (text: string): string[] =>
    text
      .split(/[\r\n,;]+/)
      .map((value) => value.trim())
      .filter(Boolean)

  const saveExclusions = async (): Promise<void> => {
    if (savingExclusions) return
    setSavingExclusions(true)
    try {
      const result = await zapretSaveExclusions(
        {
          domains: splitExclusionLines(exclusions.domains),
          ips: splitExclusionLines(exclusions.ips)
        },
        running
      )
      setExclusions({
        domains: result.domains.join('\n'),
        ips: result.ips.join('\n')
      })
      toast.success(
        result.restarted ? t('zapret.exclusionsSavedRestart') : t('zapret.exclusionsSaved'),
        { style: POWER_ON_BANNER_STYLE }
      )
    } catch (e) {
      toast.error(t('zapret.exclusionsError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setSavingExclusions(false)
    }
  }

  const pickStrategy = async (file: string): Promise<void> => {
    const r = testReport?.results[file]
    if (r && r.tested && !r.passed) return
    if (isTestRunning) return
    await patchAppConfig({ zapret: { ...zapret!, activeStrategy: file } })
    if (!autoStartRef.current) return
    autoStartRef.current = false
    try {
      await zapretStart()
      navigate('/home')
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(t('zapret.startError'), { description: msg })
    }
  }

  const passedCount = testReport
    ? Object.values(testReport.results).filter((r) => r.passed).length
    : 0
  const totalCount = testReport ? Object.keys(testReport.results).length : 0
  const version =
    localVersion ?? zapret?.installedVersion ?? updateInfo?.installed ?? BUNDLED_ZAPRET_VERSION
  const safetyVisible = !safetyDismissed && zapret?.hideSafetyNotice !== true
  const hideSafetyForever = async (): Promise<void> => {
    if (!zapret) return
    setSafetyDismissed(true)
    try {
      await patchAppConfig({ zapret: { ...zapret, hideSafetyNotice: true } })
      toast.success(t('zapret.safetyHidden'))
    } catch {
      /* the notice is already hidden for this session */
    }
  }
  const running = status.state === 'running'
  const ipcLoading = status.state === 'starting' || status.state === 'stopping'
  const powerBusy = powerPending || ipcLoading
  const gameFilter = runtime?.gameFilter ?? zapret?.gameFilter ?? false
  const ipsetMode = runtime?.ipsetMode ?? zapret?.ipsetMode ?? 'loaded'
  const ipsetOptions: {
    key: 'none' | 'loaded' | 'any'
    label: string
    desc: string
  }[] = [
    { key: 'none', label: t('zapret.ipsetNone'), desc: t('zapret.ipsetNoneDesc') },
    { key: 'loaded', label: t('zapret.ipsetLoaded'), desc: t('zapret.ipsetLoadedDesc') },
    { key: 'any', label: t('zapret.ipsetAny'), desc: t('zapret.ipsetAnyDesc') }
  ]

  return (
    <BasePage title={t('zapret.title')}>
      <div className="nexus-stagger mx-auto w-full max-w-5xl space-y-5 px-6 py-6">
        {showBanner && updateInfo && (
          <div
            className={cn(
              'nexus-glass flex items-center gap-3 rounded-xl px-4 py-3',
              installing && 'pointer-events-none opacity-80'
            )}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              {installing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">
                {installing
                  ? t('zapret.installingTitle')
                  : t('zapret.updateBannerTitle', { version: updateInfo.latest })}
              </div>
              <div className="truncate text-[11.5px] text-muted-foreground">
                {installing
                  ? t('zapret.installingDesc')
                  : t('zapret.updateBannerInstalled', { version: updateInfo.installed ?? '?' })}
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
              <ZapretIcon className="size-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-semibold tracking-tight">{t('zapret.heading')}</h1>
                <StatusBadge state={status.state} />
              </div>
              <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
                {t('zapret.desc')}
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
              {checking ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Search className="size-3.5" />
              )}
              {t('zapret.check')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void restart()}
              disabled={restarting || isTestRunning || (!running && status.state !== 'error')}
            >
              <RotateCw className={cn('size-3.5', restarting && 'animate-spin')} />
              {t('actions.restart')}
            </Button>
            <Button
              variant={running ? 'outline' : 'default'}
              size="sm"
              onClick={() => void togglePower()}
              disabled={powerBusy || isTestRunning}
            >
              {powerBusy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : running ? (
                <Pause className="size-3.5" />
              ) : (
                <Power className="size-3.5" />
              )}
              {powerBusy
                ? t(`state.${status.state}`)
                : running
                  ? t('actions.stop')
                  : t('actions.start')}
            </Button>
          </div>
        </header>

        {safetyVisible && (
          <section className="flex items-start gap-3 rounded-2xl border border-foreground/25 bg-foreground/[0.06] px-4 py-3.5">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-foreground" />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold">{t('zapret.safetyTitle')}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {t('zapret.safetyDesc')}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => void openExternal(ZAPRET_URL)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {t('zapret.safetyLink')}
                  <ExternalLink className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void hideSafetyForever()}
                  className="cursor-pointer text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t('zapret.safetyHideForever')}
                </button>
              </div>
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              className="-mr-1 -mt-1 shrink-0 rounded-full text-muted-foreground"
              onClick={() => setSafetyDismissed(true)}
              title={t('zapret.safetyHide')}
              aria-label={t('zapret.safetyHide')}
            >
              <X className="size-3.5" />
            </Button>
          </section>
        )}

        <div className="space-y-5">
          <section className="nexus-glass overflow-hidden rounded-2xl">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <FlaskConical className="size-4 text-primary" />
                  <h2 className="text-[14px] font-semibold">{t('zapret.strategies')}</h2>
                </div>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {testReport
                    ? t('zapret.passed', { passed: passedCount, total: totalCount })
                    : t('zapret.notTested', { count: strategies.length })}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={startTest}
                disabled={strategies.length === 0 || isTestRunning}
                className="shrink-0"
              >
                {isTestRunning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="size-3.5" />
                )}
                {isTestRunning
                  ? t('zapret.testing')
                  : testReport
                    ? t('zapret.retest')
                    : t('zapret.runTest')}
              </Button>
            </header>

            {isTestRunning && (
              <div className="border-b border-border/70 bg-primary/5 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-[12px] text-muted-foreground">
                    <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
                    <span className="truncate">
                      {t('zapret.testingNow')}
                      {testProgress?.strategy ? ` — ${testProgress.strategy}` : '…'}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {testProgress?.total
                      ? `${testProgress.current ?? 0}/${testProgress.total}`
                      : '—'}
                  </span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-500"
                    style={{
                      width: testProgress?.total
                        ? `${Math.min(
                            100,
                            Math.round(((testProgress.current ?? 0) / testProgress.total) * 100)
                          )}%`
                        : '18%'
                    }}
                  />
                </div>
              </div>
            )}

            <div className="max-h-[560px] divide-y divide-border/60 overflow-y-auto overscroll-contain">
              {strategies.length === 0 && (
                <p className="px-4 py-4 text-[12.5px] leading-relaxed text-muted-foreground">
                  {t('zapret.notFound')}
                </p>
              )}

              {strategies.map((s) => {
                const result = testReport?.results[s.file]
                const isFailed = !!result && result.tested && !result.passed
                const isPassed = !!result && result.tested && result.passed
                const isBest = testReport?.bestStrategy === s.file
                const isActive = active === s.file
                const disabled = isFailed || isTestRunning
                return (
                  <button
                    key={s.file}
                    type="button"
                    onClick={() => void pickStrategy(s.file)}
                    disabled={disabled}
                    aria-disabled={disabled}
                    title={
                      isFailed
                        ? t('zapret.failedTooltip', {
                            ok: result?.okCount ?? 0,
                            total: result?.totalCount ?? 0
                          })
                        : isTestRunning
                          ? t('zapret.testingTooltip')
                          : undefined
                    }
                    className={cn(
                      'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors',
                      isActive ? 'bg-primary/6' : 'hover:bg-muted/50',
                      disabled && 'cursor-not-allowed opacity-45'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                        isActive
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-muted-foreground/40'
                      )}
                    >
                      {isActive && <Check className="size-2.5" strokeWidth={3} />}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-medium">{s.title}</span>
                        {isBest && (
                          <span className="rounded border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            {t('zapret.best')}
                          </span>
                        )}
                      </span>
                      {s.description && (
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                          {s.description}
                        </span>
                      )}
                    </span>

                    {isFailed ? (
                      <span className="mt-0.5 flex shrink-0 items-center gap-2">
                        <XCircle className="size-3.5 text-destructive" />
                        <ScoreBars
                          score={
                            result?.score ??
                            (result?.totalCount ? (result.okCount ?? 0) / result.totalCount : 0)
                          }
                          okCount={result?.okCount ?? 0}
                          totalCount={result?.totalCount ?? 0}
                          tone="bad"
                        />
                      </span>
                    ) : isPassed ? (
                      <span className="mt-0.5 flex shrink-0 items-center gap-2">
                        <CheckCircle2 className="size-3.5 text-foreground" />
                        <ScoreBars
                          score={
                            result?.score ??
                            (result?.totalCount ? (result.okCount ?? 0) / result.totalCount : 0)
                          }
                          okCount={result?.okCount ?? 0}
                          totalCount={result?.totalCount ?? 0}
                          tone="ok"
                        />
                      </span>
                    ) : (
                      <span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground/70">
                        {t('zapret.notChecked')}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </section>

          <div className="grid gap-5 md:grid-cols-2">
            <Accordion
              type="single"
              collapsible
              defaultValue="params"
              className="nexus-glass rounded-2xl px-4"
            >
              <AccordionItem value="params" className="border-0">
                <AccordionTrigger className="py-4">
                  <span className="flex min-w-0 items-center gap-2">
                    <ZapretIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="text-[14px] font-semibold">{t('zapret.params')}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <dl className="divide-y divide-border/60">
                    <InfoRow label={t('zapret.state')}>
                      <StatusBadge state={status.state} />
                    </InfoRow>
                    <InfoRow label={t('zapret.strategy')}>{cleanStrategy(active)}</InfoRow>
                    <InfoRow label={t('zapret.version')}>v{version}</InfoRow>
                    <InfoRow label={t('zapret.mode')}>
                      {allTraffic ? t('zapret.allTrafficMode') : t('zapret.listsMode')}
                    </InfoRow>
                  </dl>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <section className="nexus-glass rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    <ZapretIcon className="size-4 text-primary" />
                    {t('zapret.allTrafficTitle')}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                    {t('zapret.allTrafficDesc')}
                  </p>
                </div>
                <Switch
                  checked={allTraffic}
                  disabled={savingAllTraffic || isTestRunning}
                  onCheckedChange={(v) => void applyAllTraffic(v)}
                  aria-label={t('zapret.allTrafficTitle')}
                />
              </div>
              {running && (
                <p className="mt-3 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
                  {t('zapret.restartOnSwitch')}
                </p>
              )}
            </section>
          </div>

            <section className="nexus-glass rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    <WandSparkles className="size-4 text-primary" />
                    {t('zapret.optionsTitle')}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                    {t('zapret.optionsDesc')}
                  </p>
                </div>
                {savingRuntime && (
                  <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-muted-foreground" />
                )}
              </div>

              <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                      <Gamepad2 className="size-3.5 text-muted-foreground" />
                      {t('zapret.gameFilter')}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {t('zapret.gameFilterDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={gameFilter}
                    disabled={savingRuntime || isTestRunning}
                    onCheckedChange={(v) => void applyRuntimeOptions({ gameFilter: v })}
                    aria-label={t('zapret.gameFilter')}
                  />
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                    <Network className="size-3.5 text-muted-foreground" />
                    {t('zapret.ipsetTitle')}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    {t('zapret.ipsetDesc')}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-border/70 bg-foreground/[0.03] p-1">
                    {ipsetOptions.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        disabled={savingRuntime || isTestRunning}
                        onClick={() => {
                          if (option.key === ipsetMode) return
                          void applyRuntimeOptions({ ipsetMode: option.key })
                        }}
                        className={cn(
                          'rounded-md px-1 py-1 text-[11px] font-medium transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] disabled:cursor-not-allowed disabled:opacity-50',
                          option.key === ipsetMode
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground/80">
                    {ipsetOptions.find((option) => option.key === ipsetMode)?.desc}
                  </p>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium">{t('zapret.autoBest')}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {t('zapret.autoBestDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={autoBest}
                    disabled={!zapret || isTestRunning}
                    onCheckedChange={(v) => void toggleAutoBest(v)}
                    aria-label={t('zapret.autoBest')}
                  />
                </div>
              </div>
            </section>
        </div>

        <VersionPicker
          kind="zapret"
          installedVersion={version}
          onInstall={(release) => installUpdate(release)}
        />

        <Accordion type="single" collapsible className="nexus-glass rounded-2xl px-5">
          <AccordionItem value="exclusions" className="border-0">
            <AccordionTrigger className="py-4">
              <span className="flex min-w-0 items-center gap-2">
                <ShieldAlert className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold">
                    {t('zapret.exclusionsTitle')}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    {t('zapret.exclusionsDesc')}
                  </span>
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium" htmlFor="zapret-exclusions-domains">
                    {t('zapret.exclusionsDomains')}
                  </label>
                  <textarea
                    id="zapret-exclusions-domains"
                    value={exclusions.domains}
                    onChange={(event) =>
                      setExclusions((prev) => ({ ...prev, domains: event.target.value }))
                    }
                    placeholder={t('zapret.exclusionsDomainsPlaceholder')}
                    spellCheck={false}
                    rows={5}
                    className="w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-[12px] leading-relaxed outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium" htmlFor="zapret-exclusions-ips">
                    {t('zapret.exclusionsIps')}
                  </label>
                  <textarea
                    id="zapret-exclusions-ips"
                    value={exclusions.ips}
                    onChange={(event) =>
                      setExclusions((prev) => ({ ...prev, ips: event.target.value }))
                    }
                    placeholder={t('zapret.exclusionsIpsPlaceholder')}
                    spellCheck={false}
                    rows={5}
                    className="w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-[12px] leading-relaxed outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <p className="max-w-md text-[11px] leading-relaxed text-muted-foreground">
                  {t('zapret.exclusionsHint')}
                </p>
                <Button size="sm" onClick={() => void saveExclusions()} disabled={savingExclusions}>
                  {savingExclusions ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {savingExclusions ? t('zapret.exclusionsSaving') : t('zapret.exclusionsSave')}
                </Button>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground/75">
          {t('zapret.strategyUpdateNote')}
        </p>

        {status.lastError && (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="text-[12px] font-medium text-destructive">{t('zapret.errorTitle')}</div>
            <p className="mt-1 break-words text-[12px] text-destructive/90">{status.lastError}</p>
          </div>
        )}
      </div>
    </BasePage>
  )
}

export default Zapret
