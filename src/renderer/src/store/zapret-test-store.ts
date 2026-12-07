import { create } from 'zustand'
import { toast } from 'sonner'
import i18n from '@renderer/i18n'
import {
  zapretGetStrategyTestResults,
  zapretIsStrategyTestRunning,
  type StrategyTestProgress,
  type StrategyTestReport
} from '@renderer/utils/ipc'
import { POWER_ON_BANNER_STYLE } from '@renderer/lib/utils'

interface ZapretTestStore {
  progress: StrategyTestProgress | null
  report: StrategyTestReport | null
  isRunning: boolean
  set: (patch: Partial<ZapretTestStore>) => void
}

export const useZapretTestStore = create<ZapretTestStore>((set) => ({
  progress: null,
  report: null,
  isRunning: false,
  set: (patch) => set(patch)
}))

let listener: ((event: unknown, payload: StrategyTestProgress) => void) | null = null
let lastToastedRanAt: number | null = null

export const attachZapretTestStore = (): (() => void) => {
  // Hard reset duplicate listeners under HMR / StrictMode.
  window.electron.ipcRenderer.removeAllListeners('zapret:testProgress')

  listener = (_e, p) => {
    const isRunning = p.phase === 'starting' || p.phase === 'testing'
    useZapretTestStore.getState().set({
      progress: p,
      isRunning,
      report: p.report ?? useZapretTestStore.getState().report
    })

    // Single global completion notification — appears on whichever tab
    // the user is currently looking at. Same vivid-green styling as the
    // other "power-on" success toasts (zapret install, copy-link, etc).
    if (p.phase === 'completed' && p.report && p.report.ranAt !== lastToastedRanAt) {
      lastToastedRanAt = p.report.ranAt
      const passed = Object.values(p.report.results).filter((r) => r.passed).length
      const total = Object.keys(p.report.results).length
      const best = p.report.bestStrategy
      const autoApplied = Boolean(p.report.autoApplied && best)
      if (autoApplied && best) {
        toast.success(i18n.t('zapret.autoBestApplied', { ns: 'ui' }), {
          description: i18n.t('zapret.autoBestAppliedDesc', {
            ns: 'ui',
            strategy: best,
            score: Math.round((p.report.results[best]?.score ?? 0) * 10)
          }),
          style: POWER_ON_BANNER_STYLE,
          duration: 6000
        })
      } else {
        const description =
          total > 0
            ? [
                i18n.t('zapret.testCompletedDesc', { ns: 'ui', passed, total }),
                best ? i18n.t('zapret.testCompletedBest', { ns: 'ui', strategy: best }) : null
              ]
                .filter(Boolean)
                .join('. ')
            : undefined
        toast.success(i18n.t('zapret.testCompleted', { ns: 'ui' }), {
          description,
          style: POWER_ON_BANNER_STYLE,
          duration: 6000
        })
      }
    }
    if (p.phase === 'error') {
      toast.error(i18n.t('zapret.testError', { ns: 'ui' }), {
        description: p.message,
        duration: 6000
      })
    }
  }
  window.electron.ipcRenderer.on('zapret:testProgress', listener)

  // Hydrate initial state. If a sweep is currently running we mark
  // isRunning=true so the strategies card is locked out immediately
  // even before the next 'testing' tick lands.
  Promise.all([
    zapretGetStrategyTestResults().catch(() => null),
    zapretIsStrategyTestRunning().catch(() => false)
  ]).then(([report, running]) => {
    useZapretTestStore.getState().set({
      report: report ?? null,
      isRunning: running,
      progress: running ? { phase: 'testing' } : null
    })
  })

  return () => {
    if (listener) {
      window.electron.ipcRenderer.removeListener('zapret:testProgress', listener)
      listener = null
    }
  }
}
