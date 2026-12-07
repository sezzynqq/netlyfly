import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Info,
  Loader2,
  Network,
  Send,
  Shield,
  ShieldAlert,
  Zap,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'

interface ConflictOverlayProps {
  open: boolean
  report: ConflictReport | null
  busy: boolean
  result: ConflictCloseResult | null
  onClose: (remember?: boolean) => void
  onCloseProcesses: (remember?: boolean) => void
}

const categoryMeta: Record<
  ConflictProcessCategory,
  { icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  zapret: { icon: Zap, tone: 'text-foreground' },
  tgws: { icon: Send, tone: 'text-foreground' },
  warp: { icon: Cloud, tone: 'text-foreground' },
  incy: { icon: Network, tone: 'text-foreground' },
  happ: { icon: Shield, tone: 'text-foreground' },
  vpn: { icon: ShieldAlert, tone: 'text-foreground' }
}

const ConflictOverlay: React.FC<ConflictOverlayProps> = ({
  open,
  report,
  busy,
  result,
  onClose,
  onCloseProcesses
}) => {
  const { t } = useTranslation('ui')
  const [closing, setClosing] = useState(false)
  const [remember, setRemember] = useState(false)

  useEffect(() => {
    if (!open) {
      setClosing(false)
      setRemember(false)
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose(remember)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose, remember])

  const grouped = useMemo(() => {
    const map = new Map<ConflictProcessCategory, ConflictProcessInfo[]>()
    for (const proc of report?.processes ?? []) {
      const list = map.get(proc.category) ?? []
      list.push(proc)
      map.set(proc.category, list)
    }
    return Array.from(map.entries())
  }, [report])

  if (!open || !report) return null

  const finish = (): void => {
    setClosing(true)
    window.setTimeout(() => onClose(false), 180)
  }

  // Dismissing the plate (X or "do nothing") is an explicit "ignore" decision
  // when the user asked us to remember it.
  const dismiss = (): void => {
    setClosing(true)
    window.setTimeout(() => onClose(remember), 180)
  }

  const count = report.processes.length
  const remaining = result?.report.processes.length ?? count
  const allClosed = !!result && remaining === 0

  return createPortal(
    <div
      className={cn('nexus-conflict-overlay', closing && 'is-closing')}
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-title"
    >
      <div className="nexus-conflict-scrim" aria-hidden="true" />
      <div className="nexus-conflict-card">
        <div className="flex items-start justify-between gap-4 border-b border-border/60 p-5 sm:p-6">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="nexus-conflict-icon flex size-11 shrink-0 items-center justify-center rounded-2xl border border-foreground/30 bg-foreground/10 text-foreground">
              <ShieldAlert className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="nexus-eyebrow">NETLYFLY · STARTUP CHECK</div>
              <h2
                id="conflict-title"
                className="mt-1.5 text-[20px] font-semibold leading-tight tracking-tight"
              >
                {result
                  ? allClosed
                    ? t('conflicts.cleanTitle')
                    : t('conflicts.partialTitle')
                  : t('conflicts.title')}
              </h2>
              <p className="mt-1.5 max-w-lg text-[12px] leading-relaxed text-muted-foreground">
                {result
                  ? allClosed
                    ? t('conflicts.cleanDesc')
                    : t('conflicts.partialDesc', { count: remaining })
                  : t('conflicts.desc')}
              </p>
            </div>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            className="shrink-0 rounded-full text-muted-foreground"
            onClick={result ? finish : dismiss}
            disabled={busy}
            aria-label={t('actions.close')}
          >
            <X className="size-4" />
          </Button>
        </div>

        {!result && (
          <>
            <div className="max-h-[320px] overflow-y-auto px-5 py-4 sm:px-6">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  {t('conflicts.found', { count })}
                </span>
                <span className="rounded-full border border-border/60 bg-foreground/[0.03] px-2 py-0.5 text-[10px] text-muted-foreground">
                  {t('conflicts.ownSafe')}
                </span>
              </div>
              <div className="space-y-3">
                {grouped.map(([category, processes]) => {
                  const meta = categoryMeta[category]
                  const Icon = meta.icon
                  return (
                    <div
                      key={category}
                      className="rounded-xl border border-border/60 bg-foreground/[0.018] p-2.5"
                    >
                      <div className="flex items-center gap-2 px-1 pb-1.5">
                        <Icon className={cn('size-3.5', meta.tone)} />
                        <span className="text-[11px] font-semibold">
                          {t(`conflicts.categories.${category}`)}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {processes.length}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {processes.map((proc) => (
                          <div
                            key={`${proc.pid}-${proc.name}`}
                            className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-1 text-[11.5px]"
                          >
                            <span className="min-w-0 truncate font-medium">{proc.name}</span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              PID {proc.pid}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-border/60 bg-foreground/[0.018] px-3 py-2.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  {t('conflicts.hint')}
                </p>
              </div>
            </div>

            <div className="border-t border-border/60 p-4 sm:px-6">
              <button
                type="button"
                role="checkbox"
                aria-checked={remember}
                onClick={() => setRemember((value) => !value)}
                disabled={busy}
                className={cn(
                  'app-nodrag flex items-center gap-2 rounded-lg py-1 pr-2 text-[11px] transition-colors disabled:opacity-50',
                  remember
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span
                  className={cn(
                    'flex size-4 items-center justify-center rounded-[5px] border transition-colors',
                    remember
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border/80 bg-transparent'
                  )}
                >
                  {remember && <Check className="size-3" strokeWidth={3} />}
                </span>
                {t('conflicts.remember')}
              </button>
              <p className="mt-1 pl-6 text-[10px] leading-relaxed text-muted-foreground/80">
                {t('conflicts.rememberHint')}
              </p>

              <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-center rounded-full px-4 text-muted-foreground"
                  onClick={dismiss}
                  disabled={busy}
                >
                  {t('conflicts.doNothing')}
                </Button>
                <Button
                  size="sm"
                  className="rounded-full px-5"
                  onClick={() => onCloseProcesses(remember)}
                  disabled={busy}
                >
                  {busy ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <X className="size-3.5" />
                  )}
                  {busy ? t('conflicts.closing') : t('conflicts.closeAll')}
                </Button>
              </div>
            </div>
          </>
        )}

        {result && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-3">
              {allClosed ? (
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-foreground" />
              ) : (
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                  {allClosed
                    ? t('conflicts.cleanBody')
                    : t('conflicts.partialBody', { closed: result.closed, left: remaining })}
                </p>
                {result.errors.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {result.errors.slice(0, 4).map((error) => (
                      <li key={error} className="break-words text-[11px] text-destructive">
                        {error}
                      </li>
                    ))}
                  </ul>
                )}
                {result.protected.length > 0 && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-border/60 bg-foreground/[0.018] px-3 py-2.5">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                        {t('conflicts.protectedNote')}
                      </p>
                      <p className="mt-1 break-words font-mono text-[10px] text-muted-foreground/80">
                        {result.protected.join(' · ')}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <Button size="sm" className="rounded-full px-5" onClick={finish}>
                {t('conflicts.continue')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

export default ConflictOverlay
