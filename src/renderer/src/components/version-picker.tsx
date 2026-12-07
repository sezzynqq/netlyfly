import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import {
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import {
  openExternal,
  tgwsListReleases,
  zapretListReleases,
  type ComponentRelease
} from '@renderer/utils/ipc'
import { cn } from '@renderer/lib/utils'

interface VersionPickerProps {
  kind: 'zapret' | 'tgws'
  installedVersion?: string
  onInstall: (release: ComponentRelease) => Promise<void>
  className?: string
}

const formatDate = (value?: string): string => {
  if (!value) return ''
  try {
    return new Date(value).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
  } catch {
    return ''
  }
}

const VersionPicker: React.FC<VersionPickerProps> = ({
  kind,
  installedVersion,
  onInstall,
  className
}) => {
  const { t } = useTranslation('ui')
  const [open, setOpen] = useState(false)
  const [releases, setReleases] = useState<ComponentRelease[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [installing, setInstalling] = useState<string | null>(null)

  const load = async (force = false): Promise<void> => {
    setLoading(true)
    setFailed(false)
    try {
      const list =
        kind === 'zapret'
          ? await zapretListReleases(force)
          : await tgwsListReleases(force)
      setReleases(list)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const toggle = (): void => {
    const next = !open
    setOpen(next)
    if (next && !releases && !loading) void load()
  }

  const install = async (release: ComponentRelease): Promise<void> => {
    if (installing) return
    setInstalling(release.version)
    try {
      await onInstall(release)
    } finally {
      setInstalling(null)
    }
  }

  return (
    <section className={cn('nexus-glass overflow-hidden rounded-2xl', className)}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-foreground/[0.02]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-foreground/[0.035] text-muted-foreground">
            <History className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold">{t('versions.title')}</span>
            <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
              {t('versions.installedShort', { version: installedVersion ?? '—' })} ·{' '}
              {t('versions.desc')}
            </span>
          </span>
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div className="border-t border-border/50 px-5 pb-5 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <div className="flex items-center gap-2 rounded-full border border-border/70 bg-foreground/[0.025] px-3 py-1.5 text-[11px]">
              <ShieldCheck className="size-3.5 text-foreground" />
              <span className="text-muted-foreground">{t('versions.installed')}</span>
              <span className="font-mono font-semibold">v{installedVersion ?? '—'}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-muted-foreground"
              onClick={() => void load(true)}
              disabled={loading || installing !== null}
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
              {t('versions.refresh')}
            </Button>
          </div>

          {loading && (
            <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-foreground/[0.02] px-3.5 py-4 text-[11.5px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t('versions.loading')}
            </div>
          )}

          {!loading && failed && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-foreground/25 bg-foreground/[0.06] px-3.5 py-3">
              <span className="text-[11.5px] text-muted-foreground">{t('versions.failed')}</span>
              <Button variant="outline" size="sm" onClick={() => void load(true)}>
                {t('versions.retry')}
              </Button>
            </div>
          )}

          {!loading && !failed && releases && releases.length === 0 && (
            <p className="rounded-xl border border-border/60 px-3.5 py-4 text-[11.5px] text-muted-foreground">
              {t('versions.empty')}
            </p>
          )}

          {!loading && !failed && releases && releases.length > 0 && (
            <div className="mt-3 max-h-[min(62vh,600px)] space-y-2.5 overflow-y-auto pr-1">
              {releases.map((release) => {
                const current =
                  !!installedVersion &&
                  release.version.replace(/^v/i, '') === installedVersion.replace(/^v/i, '')
                const isInstalling = installing === release.version
                return (
                  <div
                    key={release.tag}
                    className={cn(
                      'rounded-xl border px-4 py-3.5 transition-colors',
                      current
                        ? 'border-foreground/20 bg-foreground/[0.05]'
                        : 'border-border/70 bg-foreground/[0.02]'
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] font-semibold">v{release.version}</span>
                      {current && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-foreground/20 bg-foreground/[0.07] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-foreground">
                          <Check className="size-2.5" />
                          {t('versions.current')}
                        </span>
                      )}
                      {release.publishedAt && (
                        <span className="text-[10px] text-muted-foreground/75">
                          {formatDate(release.publishedAt)}
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        {release.releaseUrl && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="rounded-full text-muted-foreground"
                            title={t('versions.releasePage')}
                            aria-label={t('versions.releasePage')}
                            onClick={() =>
                              release.releaseUrl &&
                              void openExternal(release.releaseUrl).catch(() => void 0)
                            }
                          >
                            <ExternalLink className="size-3.5" />
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={current ? 'ghost' : 'outline'}
                          className="h-7 rounded-full px-2.5 text-[11px]"
                          disabled={current || !release.assetUrl || installing !== null}
                          onClick={() => void install(release)}
                        >
                          {isInstalling ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Download className="size-3" />
                          )}
                          {isInstalling
                            ? t('versions.installing')
                            : current
                              ? t('versions.current')
                              : t('versions.install')}
                        </Button>
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-[11.5px] leading-relaxed text-muted-foreground">
                      {release.notes}
                    </p>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export default VersionPicker
