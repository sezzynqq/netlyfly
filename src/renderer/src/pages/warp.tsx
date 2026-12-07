import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import BasePage from '@renderer/components/base/base-page'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@renderer/components/ui/accordion'
import WarpTargetPicker from '@renderer/components/warp-target-picker'
import { useWarpStore } from '@renderer/store/warp-store'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import {
  warpApplyEndpoint,
  warpCoreInfo,
  warpGenerateProfile,
  warpExportConfig,
  warpImportConfig,
  warpPickConfig,
  warpRemoveConfig,
  warpRestart,
  warpSaveSplit,
  warpStart,
  warpStop,
  openExternal,
  type WarpCoreInfo
} from '@renderer/utils/ipc'
import { cn, POWER_ON_BANNER_STYLE } from '@renderer/lib/utils'
import {
  Cloud,
  ExternalLink,
  FileDown,
  Loader2,
  Pause,
  Power,
  RotateCw,
  Save,
  Server,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2
} from 'lucide-react'

const CONFIG_SOURCES = [
  {
    key: 'warp-generation',
    url: 'https://warp-generation.github.io/',
    title: 'warp.sourceWarpGen',
    desc: 'warp.sourceWarpGenDesc'
  }
] as const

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

const InfoTile: React.FC<{ label: string; children: React.ReactNode; mono?: boolean }> = ({
  label,
  children,
  mono = true
}) => (
  <div className="rounded-xl border border-border/60 bg-foreground/[0.02] px-3 py-2.5">
    <div className="nexus-eyebrow">{label}</div>
    <div className={cn('mt-1.5 break-all text-[11.5px] font-medium', mono && 'font-mono')}>
      {children || '—'}
    </div>
  </div>
)

const splitLines = (text: string): string[] =>
  text
    .split(/[\r\n,;]+/)
    .map((value) => value.trim())
    .filter(Boolean)

const formatAwgValue = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  return String(value)
}

const WarpPage: React.FC = () => {
  const { t } = useTranslation('ui')
  const status = useWarpStore((s) => s.status)
  const { appConfig, patchAppConfig, mutateAppConfig } = useAppConfig()
  const warp = appConfig?.warp
  const running = status.state === 'running'
  const imported = Boolean(warp?.privateKey && warp?.endpointHost)

  const [core, setCore] = useState<WarpCoreInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [importing, setImporting] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [endpointHost, setEndpointHost] = useState('')
  const [endpointPort, setEndpointPort] = useState('2408')
  const [endpointSaving, setEndpointSaving] = useState(false)

  const [mode, setMode] = useState<WarpMode>('all')
  const [addresses, setAddresses] = useState('')
  const [apps, setApps] = useState<string[]>([])
  const [processes, setProcesses] = useState<string[]>([])

  const hydratedFor = useRef<number | null>(null)

  useEffect(() => {
    warpCoreInfo()
      .then(setCore)
      .catch(() => setCore(null))
  }, [])

  // Hydrate the split-tunnel editor from the imported profile. The editor is
  // reset only when the profile changes, so in-flight typing is never
  // overwritten by an unrelated config refresh from SWR.
  useEffect(() => {
    if (!warp) return
    const stamp = warp.importedAt ?? 0
    if (hydratedFor.current === stamp) return
    hydratedFor.current = stamp
    setMode(warp.mode ?? 'all')
    setAddresses((warp.addresses ?? []).join('\n'))
    setApps(warp.apps ?? [])
    setProcesses(warp.processes ?? [])
  }, [warp])

  // Keep the manual endpoint editor in sync with the imported profile.
  useEffect(() => {
    if (!warp) return
    setEndpointHost(warp.endpointHost ?? '')
    setEndpointPort(String(warp.endpointPort ?? 2408))
  }, [warp?.endpointHost, warp?.endpointPort, warp?.importedAt])

  const importConfig = async (): Promise<void> => {
    if (importing) return
    const file = await warpPickConfig().catch(() => null)
    if (!file) return
    setImporting(true)
    const tId = toast.loading(t('warp.importing'))
    try {
      const result = await warpImportConfig(file)
      toast.success(t('warp.importDone'), {
        id: tId,
        description: t('warp.importDoneDesc', { endpoint: result.endpoint }),
        style: POWER_ON_BANNER_STYLE
      })
      for (const warning of result.warnings) {
        toast.warning(t('warp.importWarning'), { description: warning })
      }
      if (result.restartError) {
        toast.error(t('warp.restartError'), { description: result.restartError })
      }
      mutateAppConfig()
    } catch (e) {
      toast.error(t('warp.importError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setImporting(false)
    }
  }

  const generateProfile = async (): Promise<void> => {
    if (generating || importing) return
    setGenerating(true)
    const tId = toast.loading(t('warp.generating'))
    try {
      const result = await warpGenerateProfile()
      mutateAppConfig()
      toast.success(t('warp.generateDone'), {
        id: tId,
        description: t('warp.generateDoneDesc', { endpoint: result.endpoint }),
        style: POWER_ON_BANNER_STYLE
      })
      for (const warning of result.warnings) {
        toast.warning(t('warp.importWarning'), { description: warning })
      }
      if (result.restartError) {
        toast.error(t('warp.restartError'), { description: result.restartError })
      }
      const exported = await warpExportConfig().catch(() => null)
      if (exported?.saved) {
        toast.success(t('warp.exportDone'), { description: exported.filePath })
      }
    } catch (e) {
      toast.error(t('warp.generateError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setGenerating(false)
    }
  }

  const exportProfile = async (): Promise<void> => {
    if (exporting) return
    setExporting(true)
    try {
      const result = await warpExportConfig()
      if (result.saved) {
        toast.success(t('warp.exportDone'), { description: result.filePath })
      }
    } catch (e) {
      toast.error(t('warp.exportError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setExporting(false)
    }
  }

  const removeConfig = async (): Promise<void> => {    if (!window.confirm(t('warp.removeConfirm'))) return
    try {
      await warpRemoveConfig()
      toast.success(t('warp.removeDone'))
      mutateAppConfig()
    } catch (e) {
      toast.error(t('warp.removeError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    }
  }

  const saveSplit = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    const wasRunning = running
    try {
      await warpSaveSplit({
        mode,
        addresses: splitLines(addresses),
        apps,
        processes
      })
      mutateAppConfig()
      toast.success(wasRunning ? t('warp.splitSavedRestart') : t('warp.splitSaved'), {
        style: POWER_ON_BANNER_STYLE
      })
    } catch (e) {
      toast.error(t('warp.splitError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setSaving(false)
    }
  }

  const togglePower = async (): Promise<void> => {
    if (busy) return
    if (!imported) {
      toast.error(t('warp.needConfig'))
      return
    }
    setBusy(true)
    try {
      if (running) await warpStop()
      else await warpStart()
    } catch (e) {
      toast.error(t(running ? 'warp.stopError' : 'warp.startError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setBusy(false)
    }
  }

  const restart = async (): Promise<void> => {
    if (restarting) return
    setRestarting(true)
    const tId = toast.loading(t('actions.restart'))
    try {
      await warpRestart()
      toast.success(t('warp.restarted'), { id: tId, style: POWER_ON_BANNER_STYLE })
    } catch (e) {
      toast.error(t('warp.restartError'), {
        id: tId,
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setRestarting(false)
    }
  }

  const saveEndpoint = async (): Promise<void> => {
    const host = endpointHost.trim()
    const port = Number.parseInt(endpointPort, 10)
    if (!host) {
      toast.error(t('warp.endpointHostRequired'))
      return
    }
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      toast.error(t('warp.endpointPortInvalid'))
      return
    }
    if (endpointSaving) return
    setEndpointSaving(true)
    try {
      const result = await warpApplyEndpoint(host, port)
      toast.success(t(result.restarted ? 'warp.endpointAppliedRestart' : 'warp.endpointApplied'), {
        description: result.endpoint,
        style: POWER_ON_BANNER_STYLE
      })
      if (result.restartError) {
        toast.error(t('warp.restartError'), { description: result.restartError })
      }
      mutateAppConfig()
    } catch (e) {
      toast.error(t('warp.endpointApplyError'), {
        description: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setEndpointSaving(false)
    }
  }

  const busyState = status.state === 'starting' || status.state === 'stopping'
  const powerBusy = busy || busyState
  const coreMissing = core !== null && (!core.available || !core.wintun)
  const awgActive = Boolean(warp?.awg && Object.keys(warp.awg).length > 0)

  const modes: { key: WarpMode; label: string; desc: string }[] = [
    { key: 'all', label: t('warp.modeAll'), desc: t('warp.modeAllDesc') },
    { key: 'include', label: t('warp.modeInclude'), desc: t('warp.modeIncludeDesc') },
    { key: 'exclude', label: t('warp.modeExclude'), desc: t('warp.modeExcludeDesc') }
  ]

  const awgFields: { label: string; value: unknown }[] = warp?.awg
    ? [
        { label: 'Jc', value: warp.awg.jc },
        { label: 'Jmin', value: warp.awg.jmin },
        { label: 'Jmax', value: warp.awg.jmax },
        { label: 'S1', value: warp.awg.s1 },
        { label: 'S2', value: warp.awg.s2 },
        { label: 'S3', value: warp.awg.s3 },
        { label: 'S4', value: warp.awg.s4 },
        { label: 'H1', value: warp.awg.h1 },
        { label: 'H2', value: warp.awg.h2 },
        { label: 'H3', value: warp.awg.h3 },
        { label: 'H4', value: warp.awg.h4 },
        { label: 'I1', value: warp.awg.i1 },
        { label: 'I2', value: warp.awg.i2 },
        { label: 'I3', value: warp.awg.i3 },
        { label: 'I4', value: warp.awg.i4 },
        { label: 'I5', value: warp.awg.i5 },
        { label: 'Header key', value: warp.awg.headerProtectionKey },
        { label: 'Padding', value: warp.awg.contentPaddingAddition },
        { label: 'Rekey', value: warp.awg.rekeyAfterTime },
        { label: 'Reject', value: warp.awg.rejectAfterTime },
        { label: 'Keepalive', value: warp.awg.keepaliveTimeout },
        { label: 'Handshakes', value: warp.awg.maxHandshakeAttempts }
      ].filter((field) => field.value !== undefined && field.value !== null && field.value !== '')
    : []

  return (
    <BasePage title={t('warp.title')}>
      <div className="nexus-stagger mx-auto w-full max-w-4xl space-y-5 px-6 py-6">
        {coreMissing && (
          <div className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-destructive">
                {t('warp.coreMissingTitle')}
              </div>
              <p className="mt-1 break-words text-[12px] text-destructive/90">
                {t('warp.coreMissingDesc')}
              </p>
            </div>
          </div>
        )}

        <header className="nexus-glass flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <Cloud className="size-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-semibold tracking-tight">{t('warp.heading')}</h1>
                <StatusBadge state={status.state} />
                {imported && (
                  <span className="rounded-full border border-border/70 bg-foreground/[0.04] px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                    {awgActive ? t('warp.protocolAmnezia') : t('warp.protocolWireguard')}
                  </span>
                )}
              </div>
              <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
                {t('warp.desc')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
              {powerBusy
                ? t(`state.${status.state}`)
                : running
                  ? t('actions.stop')
                  : t('actions.start')}
            </Button>
          </div>
        </header>

        {!imported && (
          <>
            <section className="nexus-glass overflow-hidden rounded-3xl">
              <div className="grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                <div className="p-6 sm:p-7">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                      <FileDown className="size-4" />
                    </span>
                    <span className="nexus-eyebrow">{t('warp.importEyebrow')}</span>
                  </div>

                  <h2 className="mt-4 text-[24px] font-semibold leading-tight tracking-[-0.035em]">
                    {t('warp.importTitle')}
                  </h2>
                  <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
                    {t('warp.importDesc')}
                  </p>

                  <div className="mt-5 space-y-2.5">
                    {[t('warp.importStep1'), t('warp.importStep2'), t('warp.importStep3')].map(
                      (step, index) => (
                        <div key={step} className="flex items-start gap-2.5">
                          <span className="nexus-mono mt-px flex size-5 shrink-0 items-center justify-center rounded-full border border-border/70 text-[10px] text-muted-foreground">
                            {index + 1}
                          </span>
                          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                            {step}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-5 border-t border-border/60 bg-foreground/[0.018] p-6 sm:p-7 md:border-l md:border-t-0">
                  <div>
                    <div className="space-y-2.5">
                      <Button
                        className="h-10 w-full rounded-full"
                        onClick={() => void generateProfile()}
                        disabled={generating || importing}
                      >
                        {generating ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Sparkles className="size-4" />
                        )}
                        {generating ? t('warp.generating') : t('warp.generateButton')}
                      </Button>
                      <Button
                        variant="outline"
                        className="h-10 w-full rounded-full"
                        onClick={() => void importConfig()}
                        disabled={importing || generating}
                      >
                        {importing ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <FileDown className="size-4" />
                        )}
                        {importing ? t('warp.importing') : t('warp.importButton')}
                      </Button>
                    </div>
                    <p className="mt-2.5 text-[10.5px] leading-relaxed text-muted-foreground/75">
                      {t('warp.generateHint')}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
                      <span className="h-px flex-1 bg-border/70" />
                      {t('warp.sourcesTitle')}
                      <span className="h-px flex-1 bg-border/70" />
                    </div>
                    <button
                      type="button"
                      onClick={() => void openExternal(CONFIG_SOURCES[0].url)}
                      className="group flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-foreground/[0.02] px-3 py-2.5 text-left transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-border hover:bg-foreground/[0.045]"
                    >
                      <span className="min-w-0">
                        <span className="block text-[12px] font-medium">
                          {t(CONFIG_SOURCES[0].title)}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted-foreground">
                          {t(CONFIG_SOURCES[0].desc)}
                        </span>
                      </span>
                      <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
                    </button>
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground/80">
                      {t('warp.sourcesSafety')}
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {imported && (
          <>
            <section className="nexus-glass overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 p-5 sm:p-6">
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-foreground/[0.035] text-foreground/75">
                    <Cloud className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-[15px] font-semibold">
                        {warp?.sourceName || t('warp.profileTitle')}
                      </h2>
                      <span className="rounded-full border border-border/70 bg-foreground/[0.03] px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {awgActive ? t('warp.protocolAmnezia') : t('warp.protocolWireguard')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          running && 'bg-foreground shadow-[0_0_8px_rgba(255,255,255,0.55)]',
                          status.state === 'error' && 'bg-destructive',
                          busyState && 'animate-pulse bg-foreground',
                          status.state === 'stopped' && 'bg-muted-foreground/35'
                        )}
                      />
                      {running ? t('warp.profileActive') : t('warp.profileReady')}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void exportProfile()}
                    disabled={exporting}
                  >
                    {exporting ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Save className="size-3.5" />
                    )}
                    {t('warp.exportButton')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void importConfig()}
                    disabled={importing}
                  >
                    {importing ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <FileDown className="size-3.5" />
                    )}
                    {t('warp.replace')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => void removeConfig()}
                  >
                    <Trash2 className="size-3.5" />
                    {t('warp.remove')}
                  </Button>
                </div>
              </div>

              <div className="grid gap-px bg-border/60 sm:grid-cols-3">
                <div className="bg-card/40 px-5 py-4">
                  <div className="nexus-eyebrow">{t('warp.endpoint')}</div>
                  <div className="mt-1.5 truncate font-mono text-[12px] font-medium">
                    {warp?.endpointHost}:{warp?.endpointPort}
                  </div>
                </div>
                <div className="bg-card/40 px-5 py-4">
                  <div className="nexus-eyebrow">{t('warp.address')}</div>
                  <div className="mt-1.5 truncate font-mono text-[12px] font-medium">
                    {(warp?.address ?? []).join(', ') || '—'}
                  </div>
                </div>
                <div className="bg-card/40 px-5 py-4">
                  <div className="nexus-eyebrow">{t('warp.mtu')}</div>
                  <div className="mt-1.5 font-mono text-[12px] font-medium">{warp?.mtu ?? '—'}</div>
                </div>
              </div>
            </section>

            <section className="nexus-glass overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-foreground/[0.035] text-foreground/70">
                    <Server className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-semibold tracking-tight">
                      {t('warp.endpointTitle')}
                    </h2>
                    <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-muted-foreground">
                      {t('warp.endpointManualDesc')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3 p-5">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end">
                  <label className="space-y-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {t('warp.endpointHostLabel')}
                    </span>
                    <input
                      value={endpointHost}
                      onChange={(event) => setEndpointHost(event.target.value)}
                      placeholder="engage.cloudflareclient.com"
                      spellCheck={false}
                      className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-[12px] outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {t('warp.endpointPortLabel')}
                    </span>
                    <input
                      value={endpointPort}
                      onChange={(event) => setEndpointPort(event.target.value)}
                      inputMode="numeric"
                      className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-[12px] outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                    />
                  </label>
                  <Button
                    size="sm"
                    className="h-[38px]"
                    onClick={() => void saveEndpoint()}
                    disabled={endpointSaving}
                  >
                    {endpointSaving ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Save className="size-3.5" />
                    )}
                    {endpointSaving ? t('warp.saving') : t('warp.endpointSave')}
                  </Button>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t('warp.endpointManualHint')}
                </p>
              </div>
            </section>

            <Accordion type="single" collapsible className="nexus-glass rounded-2xl px-5">
              <AccordionItem value="split" className="border-0">
                <AccordionTrigger className="py-4">
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold">{t('warp.splitTitle')}</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                      {modes.find((item) => item.key === mode)?.label} · {t('warp.splitDesc')}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-4">
                    <div className="grid gap-2 sm:grid-cols-3">
                      {modes.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setMode(item.key)}
                          className={cn(
                            'rounded-xl border px-3 py-2.5 text-left transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                            mode === item.key
                              ? 'border-primary/40 bg-primary/10'
                              : 'border-border/70 bg-foreground/[0.025] hover:bg-foreground/[0.05]'
                          )}
                        >
                          <div
                            className={cn(
                              'text-[12.5px] font-medium',
                              mode === item.key ? 'text-primary' : 'text-foreground'
                            )}
                          >
                            {item.label}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {item.desc}
                          </div>
                        </button>
                      ))}
                    </div>

                    {mode !== 'all' && (
                      <>
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium" htmlFor="warp-addresses">
                            {t('warp.addresses')}
                          </label>
                          <textarea
                            id="warp-addresses"
                            value={addresses}
                            onChange={(event) => setAddresses(event.target.value)}
                            placeholder={t('warp.addressesPlaceholder')}
                            spellCheck={false}
                            rows={3}
                            className="w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-[12px] leading-relaxed outline-none transition-colors focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary/20"
                          />
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {t('warp.addressesHint')}
                          </p>
                        </div>

                        <div className="space-y-2">
                          <span className="text-[12px] font-medium">{t('warp.targetsTitle')}</span>
                          <WarpTargetPicker
                            apps={apps}
                            processes={processes}
                            onChange={(next) => {
                              setApps(next.apps)
                              setProcesses(next.processes)
                            }}
                          />
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {t('warp.targetsHintLong')}
                          </p>
                        </div>
                      </>
                    )}

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {t('warp.lanNote')}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <p className="text-[11px] text-muted-foreground">{t('warp.restartOnSave')}</p>
                      <Button size="sm" onClick={() => void saveSplit()} disabled={saving}>
                        {saving ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Save className="size-3.5" />
                        )}
                        {saving ? t('warp.saving') : t('warp.saveSplit')}
                      </Button>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <Accordion type="single" collapsible className="nexus-glass rounded-2xl px-5">
              <AccordionItem value="advanced" className="border-0">
                <AccordionTrigger className="py-4">
                  <span className="flex min-w-0 items-center gap-2">
                    <Settings2 className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold">
                        {t('warp.advancedTitle')}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                        {t('warp.advancedDesc')}
                      </span>
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        {t('warp.wgParams')}
                      </h3>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <InfoTile label={t('warp.endpoint')}>
                          {warp?.endpointHost}:{warp?.endpointPort}
                        </InfoTile>
                        <InfoTile label={t('warp.protocol')}>
                          {awgActive ? t('warp.protocolAmnezia') : t('warp.protocolWireguard')}
                        </InfoTile>
                        <InfoTile label={t('warp.address')}>
                          {(warp?.address ?? []).join(', ') || '—'}
                        </InfoTile>
                        <InfoTile label={t('warp.dnsLabel')}>
                          {(warp?.dns ?? []).join(', ') || '—'}
                        </InfoTile>
                        <InfoTile label={t('warp.mtuLabel')}>{warp?.mtu ?? '—'}</InfoTile>
                        <InfoTile label={t('warp.keepaliveLabel')}>
                          {warp?.persistentKeepalive ?? '—'}
                        </InfoTile>
                        <InfoTile label={t('warp.reservedLabel')}>
                          {(warp?.reserved ?? []).join(', ') || '—'}
                        </InfoTile>
                        <InfoTile label="Allowed IPs">
                          {(warp?.allowedIps ?? []).join(', ') || '—'}
                        </InfoTile>
                      </div>
                    </div>

                    {awgActive && (
                      <div className="border-t border-border/60 pt-3">
                        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                          {t('warp.awgParams')}
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          {t('warp.awgParamsDesc')}
                        </p>
                        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                          {awgFields.map((field) => (
                            <div
                              key={field.label}
                              className="rounded-lg border border-border/60 bg-foreground/[0.02] px-2.5 py-2"
                            >
                              <div className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/75">
                                {field.label}
                              </div>
                              <div className="mt-1 truncate font-mono text-[11px] font-medium">
                                {formatAwgValue(field.value)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium">{t('warp.autoStart')}</div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                          {t('warp.autoStartDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={warp?.autoStart ?? false}
                        onCheckedChange={(checked) => {
                          if (!warp) return
                          void patchAppConfig({ warp: { ...warp, autoStart: checked } })
                        }}
                        aria-label={t('warp.autoStart')}
                      />
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </>
        )}

        <section className="nexus-glass rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-foreground" />
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium">{t('warp.conflictTitle')}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {t('warp.conflictDesc')}
              </p>
            </div>
          </div>
        </section>

        {status.lastError && (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="text-[12px] font-medium text-destructive">{t('warp.errorTitle')}</div>
            <p className="mt-1 break-words text-[12px] text-destructive/90">{status.lastError}</p>
          </div>
        )}

        <p className="text-center text-[10.5px] leading-relaxed text-muted-foreground/70">
          {t('warp.footerNote')}
        </p>
      </div>
    </BasePage>
  )
}

export default WarpPage
