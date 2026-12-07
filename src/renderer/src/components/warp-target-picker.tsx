import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Popover } from 'radix-ui'
import {
  Activity,
  AppWindow,
  Check,
  ChevronDown,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import {
  warpFileIcons,
  warpListTargets,
  warpPickApps,
  type WarpTarget,
  type WarpTargetList
} from '@renderer/utils/ipc'

interface WarpTargetPickerProps {
  apps: string[]
  processes: string[]
  onChange: (next: { apps: string[]; processes: string[] }) => void
  disabled?: boolean
}

const EMPTY: WarpTargetList = { apps: [], processes: [] }

const baseName = (value: string): string => value.split(/[\\/]/).pop() || value

const categoryLabel = (category: string, t: (key: string) => string): string => {
  if (category === 'running') return t('warp.targetsRunning')
  if (category === 'installed') return t('warp.targetsInstalled')
  return category
}

const TargetIcon: React.FC<{ target: WarpTarget; className?: string }> = ({
  target,
  className
}) => {
  if (target.icon) {
    return (
      <img
        src={target.icon}
        alt=""
        className={cn('size-6 shrink-0 rounded-[5px] object-contain', className)}
        draggable={false}
      />
    )
  }
  const Icon = target.kind === 'process' ? Activity : AppWindow
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-[5px] bg-foreground/[0.06] text-muted-foreground',
        className
      )}
    >
      <Icon className="size-3.5" />
    </span>
  )
}

const WarpTargetPicker: React.FC<WarpTargetPickerProps> = ({
  apps,
  processes,
  onChange,
  disabled
}) => {
  const { t } = useTranslation('ui')
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<WarpTargetList>(EMPTY)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'all' | 'apps' | 'processes'>('all')
  const [fileIcons, setFileIcons] = useState<Record<string, string>>({})
  const loaded = useRef(false)

  const load = (force = false): void => {
    if (loading) return
    setLoading(true)
    warpListTargets(force)
      .then((value) => {
        setData(value)
        loaded.current = true
      })
      .catch(() => setData(EMPTY))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!open || loaded.current) return
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Manually picked .exe files never appear in the Start-menu/running-apps
  // scan, so their shell icon has to be resolved through a separate lookup.
  const requestedIcons = useRef(new Set<string>())
  useEffect(() => {
    const known = new Set(
      data.apps.filter((item) => item.path && item.icon).map((item) => item.path!.toLowerCase())
    )
    const missing = apps.filter((file) => {
      const key = file.toLowerCase()
      return !known.has(key) && !requestedIcons.current.has(key)
    })
    if (missing.length === 0) return
    for (const file of missing) requestedIcons.current.add(file.toLowerCase())
    let alive = true
    warpFileIcons(missing)
      .then((icons) => {
        if (!alive) return
        const normalized: Record<string, string> = {}
        for (const [file, icon] of Object.entries(icons)) normalized[file.toLowerCase()] = icon
        if (Object.keys(normalized).length > 0) {
          setFileIcons((prev) => ({ ...prev, ...normalized }))
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [apps, data.apps])

  const selected = useMemo(() => {
    const appItems = apps.map((file) => {
      const found = data.apps.find((item) => item.path?.toLowerCase() === file.toLowerCase())
      const target: WarpTarget = found ?? {
        id: `app:${file.toLowerCase()}`,
        kind: 'app' as const,
        name: baseName(file),
        category: 'installed',
        path: file
      }
      const icon = fileIcons[file.toLowerCase()] ?? target.icon
      return icon ? { ...target, icon } : target
    })
    const processItems = processes.map((name) => {
      const found = data.processes.find(
        (item) => item.process?.toLowerCase() === name.toLowerCase()
      )
      return (
        found ?? {
          id: `process:${name.toLowerCase()}`,
          kind: 'process' as const,
          name,
          category: 'running',
          process: name
        }
      )
    })
    return [...appItems, ...processItems]
  }, [apps, processes, data, fileIcons])

  const isSelected = (target: WarpTarget): boolean =>
    target.kind === 'app'
      ? apps.some((value) => value.toLowerCase() === (target.path ?? '').toLowerCase())
      : processes.some((value) => value.toLowerCase() === (target.process ?? '').toLowerCase())

  const toggle = (target: WarpTarget): void => {
    if (target.kind === 'app') {
      const file = target.path ?? ''
      if (!file) return
      const exists = apps.some((value) => value.toLowerCase() === file.toLowerCase())
      onChange({
        apps: exists
          ? apps.filter((value) => value.toLowerCase() !== file.toLowerCase())
          : [...apps, file],
        processes
      })
      return
    }
    const name = target.process ?? ''
    if (!name) return
    const exists = processes.some((value) => value.toLowerCase() === name.toLowerCase())
    onChange({
      apps,
      processes: exists
        ? processes.filter((value) => value.toLowerCase() !== name.toLowerCase())
        : [...processes, name]
    })
  }

  const browseApps = async (): Promise<void> => {
    if (disabled) return
    const files = await warpPickApps().catch(() => [])
    if (files.length === 0) return
    const merged = [...apps]
    for (const file of files) {
      if (!merged.some((value) => value.toLowerCase() === file.toLowerCase())) merged.push(file)
    }
    if (merged.length !== apps.length) onChange({ apps: merged, processes })
  }

  const pool = useMemo(() => {
    if (tab === 'apps') return data.apps
    if (tab === 'processes') return data.processes
    return [...data.apps, ...data.processes]
  }, [data, tab])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return pool
    return pool.filter((item) =>
      [item.name, item.path, item.process, item.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    )
  }, [pool, query])

  const groups = useMemo(() => {
    const map = new Map<string, WarpTarget[]>()
    for (const item of filtered.slice(0, 220)) {
      const key = item.category || 'installed'
      const list = map.get(key) ?? []
      list.push(item)
      map.set(key, list)
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === 'running') return 1
      if (b === 'running') return -1
      return a.localeCompare(b, 'ru')
    })
  }, [filtered])

  const tabs: { key: 'all' | 'apps' | 'processes'; label: string; count: number }[] = [
    { key: 'all', label: t('warp.targetsAll'), count: data.apps.length + data.processes.length },
    { key: 'apps', label: t('warp.targetsApps'), count: data.apps.length },
    { key: 'processes', label: t('warp.targetsProcesses'), count: data.processes.length }
  ]

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <Button
              type="button"
              variant="outline"
              className="min-w-0 flex-1 justify-between"
              disabled={disabled}
            >
              <span className="flex items-center gap-2">
                <Plus className="size-4" />
                {t('warp.targetsAdd')}
              </span>
              <ChevronDown className="size-4 text-muted-foreground" />
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="z-[400] flex max-h-[var(--radix-popover-content-available-height)] w-[min(580px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-[0_32px_80px_-32px_rgba(0,0,0,0.55)] outline-none"
            >
              <div className="flex items-center gap-1.5 border-b border-border/70 p-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    autoFocus
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('warp.targetsSearch')}
                    className="h-8 border-transparent bg-foreground/[0.04] pl-8 text-[12.5px] shadow-none"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  onClick={() => load(true)}
                  disabled={loading}
                  aria-label={t('warp.targetsRefresh')}
                >
                  <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                </Button>
              </div>

              <div className="flex gap-1 border-b border-border/70 p-2">
                {tabs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={cn(
                      'flex-1 rounded-lg px-2 py-1.5 text-[11.5px] font-medium transition-colors',
                      tab === item.key
                        ? 'bg-primary/12 text-primary'
                        : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground'
                    )}
                  >
                    {item.label}
                    {item.count > 0 && (
                      <span className="ml-1.5 text-[10px] tabular-nums opacity-60">
                        {item.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {loading && data.apps.length === 0 && data.processes.length === 0 ? (
                  <div className="flex h-32 items-center justify-center gap-2 text-[12px] text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    {t('warp.targetsLoading')}
                  </div>
                ) : groups.length === 0 ? (
                  <div className="flex h-32 items-center justify-center px-6 text-center text-[12px] text-muted-foreground">
                    {t('warp.targetsEmpty')}
                  </div>
                ) : (
                  groups.map(([category, items]) => (
                    <div key={category} className="mb-1">
                      <div className="sticky top-0 z-10 rounded-md bg-popover/95 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground backdrop-blur">
                        {categoryLabel(category, t)}
                      </div>
                      {items.map((item) => {
                        const active = isSelected(item)
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggle(item)}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors',
                              active ? 'bg-primary/10' : 'hover:bg-foreground/[0.055]'
                            )}
                          >
                            <TargetIcon target={item} />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-[12.5px] font-medium">
                                  {item.name}
                                </span>
                                {item.kind === 'process' && (
                                  <span className="shrink-0 rounded-full bg-foreground/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-foreground">
                                    {t('warp.targetsRunning')}
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">
                                {item.kind === 'process' ? item.process : item.path}
                              </span>
                            </span>
                            <span
                              className={cn(
                                'flex size-5 shrink-0 items-center justify-center rounded-full border',
                                active
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border text-transparent'
                              )}
                            >
                              <Check className="size-3" />
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-border/70 px-3 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
                {t('warp.targetsHint')}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 shrink-0"
          onClick={() => void browseApps()}
          disabled={disabled}
          title={t('warp.targetsBrowse')}
          aria-label={t('warp.targetsBrowse')}
        >
          <FolderOpen className="size-4" />
        </Button>
      </div>

      {selected.length === 0 ? (
        <p className="text-[11.5px] text-muted-foreground">{t('warp.targetsEmptySelection')}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <span
              key={item.id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-foreground/[0.035] py-0.5 pl-1 pr-1 text-[11.5px]"
            >
              <TargetIcon target={item} className="size-5 rounded-full" />
              <span className="max-w-[180px] truncate">{item.name}</span>
              <button
                type="button"
                onClick={() => toggle(item)}
                className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                aria-label={t('warp.targetsRemove')}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export default WarpTargetPicker
