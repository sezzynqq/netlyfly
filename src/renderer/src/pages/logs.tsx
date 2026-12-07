import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso'
import { useLogsStore, formatLogTime } from '@renderer/store/logs-store'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { ArrowDownToLine, ScrollText, Search, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import BasePage from '@renderer/components/base/base-page'

const sourceMeta: Record<CoreSource, { label: string; chip: string; dot: string }> = {
  tgws: {
    label: 'telegram',
    chip: 'bg-foreground/12 text-foreground',
    dot: 'bg-foreground'
  },
  zapret: {
    label: 'zapret',
    chip: 'bg-foreground/12 text-foreground',
    dot: 'bg-foreground'
  },
  warp: {
    label: 'warp',
    chip: 'bg-foreground/12 text-foreground',
    dot: 'bg-foreground'
  },
  app: {
    label: 'система',
    chip: 'bg-muted text-muted-foreground',
    dot: 'bg-muted-foreground/60'
  }
}

const typeClass: Record<string, string> = {
  error: 'text-foreground',
  warn: 'text-foreground/80',
  info: 'text-muted-foreground',
  debug: 'text-muted-foreground/60'
}

const Logs: React.FC = () => {
  const clearLogs = useLogsStore((s) => s.clear)
  const [logs, setLogs] = useState<ControllerLog[]>(() => useLogsStore.getState().logs)
  const [filter, setFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState<CoreSource | 'all'>('all')
  const [trace, setTrace] = useState(true)
  const traceRef = useRef(trace)
  const virtuosoRef = useRef<VirtuosoHandle>(null)

  const filteredLogs = useMemo(() => {
    const fl = filter.toLowerCase()
    return logs.filter((log) => {
      if (sourceFilter !== 'all' && log.source !== sourceFilter) return false
      if (!fl) return true
      return log.payload.toLowerCase().includes(fl) || log.type.toLowerCase().includes(fl)
    })
  }, [logs, filter, sourceFilter])

  const toggleTrace = useCallback(() => {
    setTrace((prev) => {
      const next = !prev
      traceRef.current = next
      if (next) setLogs([...useLogsStore.getState().logs])
      return next
    })
  }, [])

  useEffect(() => {
    if (!trace) return
    virtuosoRef.current?.scrollToIndex({
      index: filteredLogs.length - 1,
      behavior: 'smooth',
      align: 'end'
    })
  }, [filteredLogs, trace])

  useEffect(() => {
    return useLogsStore.subscribe((state) => {
      if (traceRef.current) setLogs([...state.logs])
    })
  }, [])

  return (
    <BasePage
      title="Логи"
      subtitle="События Telegram, Zapret и приложения"
      contentClassName="flex flex-col"
      header={
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          title="Очистить логи"
          aria-label="Очистить логи"
          onClick={() => {
            clearLogs()
            setLogs([])
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex flex-col gap-2 px-4 py-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/70" />
            <Input
              className="h-8 pl-8 text-sm"
              value={filter}
              placeholder="Поиск по сообщениям…"
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(['all', 'tgws', 'zapret', 'app'] as const).map((s) => {
              const active = sourceFilter === s
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSourceFilter(s)}
                  className={cn(
                    'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-brand/50 bg-brand/12 text-foreground'
                      : 'border-border/70 bg-background/25 text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                  )}
                >
                  {s !== 'all' && (
                    <span className={cn('size-1.5 rounded-full', sourceMeta[s].dot)} />
                  )}
                  {s === 'all' ? 'все' : sourceMeta[s].label}
                </button>
              )
            })}
            <div className="mx-1 h-5 w-px shrink-0 bg-border/70" />
            <Button
              size="sm"
              variant={trace ? 'default' : 'outline'}
              className="h-7 shrink-0 px-2.5 text-[11px]"
              title="Следовать за хвостом"
              onClick={toggleTrace}
            >
              <ArrowDownToLine className="size-3.5" />
              Хвост
            </Button>
          </div>
        </div>

        <div className="relative min-h-0 flex-1 border-t border-border/50 bg-background/20">
          {filteredLogs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground/70">
              <ScrollText className="size-8 opacity-60" />
              <p className="text-sm font-medium">Логов пока нет</p>
              <p className="text-xs">События компонентов появятся здесь автоматически.</p>
            </div>
          ) : (
            <div className="h-full font-mono text-xs">
              <Virtuoso
                ref={virtuosoRef}
                data={filteredLogs}
                initialTopMostItemIndex={filteredLogs.length - 1}
                followOutput={trace}
                itemContent={(_i, log) => (
                  <div
                    className={cn(
                      'flex items-baseline gap-2 border-b border-border/25 px-4 py-1.5 transition-colors hover:bg-accent/25',
                      log.type === 'error' && 'bg-foreground/[0.04]',
                      log.type === 'warn' && 'bg-foreground/[0.04]'
                    )}
                  >
                    <span className="shrink-0 tabular-nums text-muted-foreground/70">
                      {formatLogTime(log.time)}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none',
                        sourceMeta[log.source].chip
                      )}
                    >
                      {sourceMeta[log.source].label}
                    </span>
                    <span
                      className={cn(
                        'w-10 shrink-0 font-semibold',
                        typeClass[log.type] ?? 'text-muted-foreground'
                      )}
                    >
                      {log.type}
                    </span>
                    <span className="break-all whitespace-pre-wrap text-foreground/85">
                      {log.payload}
                    </span>
                  </div>
                )}
              />
            </div>
          )}
        </div>
      </div>
    </BasePage>
  )
}

export default Logs
