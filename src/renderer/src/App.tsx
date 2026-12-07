import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useRoutes } from 'react-router-dom'
import { toast } from 'sonner'
import { useTheme } from 'next-themes'
import i18n, { changeUiLanguage, normalizeUiLanguage } from './i18n'
import routes from '@renderer/routes'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { applyTheme, conflictsCheck, conflictsClose, setNativeTheme } from '@renderer/utils/ipc'
import { SidebarProvider } from '@renderer/components/ui/sidebar'
import AppSidebar from '@renderer/components/app-sidebar'
import AppUpdateOverlay from '@renderer/components/app-update-overlay'
import WelcomeOverlay from '@renderer/components/welcome-overlay'
import AnnouncementDialog from '@renderer/components/announcement-dialog'
import ComponentSetupOverlay from '@renderer/components/component-setup-overlay'
import ConflictOverlay from '@renderer/components/conflict-overlay'
import WindowControls from '@renderer/components/window-controls'
import SnowCanvas from '@renderer/components/snow-canvas'
import { platform } from '@renderer/utils/init'
import { attachLogsStore } from '@renderer/store/logs-store'
import { attachTgwsStore } from '@renderer/store/tgws-store'
import { attachZapretStore } from '@renderer/store/zapret-store'
import { attachZapretTestStore } from '@renderer/store/zapret-test-store'
import { attachWarpStore } from '@renderer/store/warp-store'

// ---- Remembered conflict decision ------------------------------------------
// The startup plate appears every launch while a third-party tool is running.
// Once the user picks "close" or "do nothing" and asks us to remember it, the
// same decision is applied automatically on the next start.
const CONFLICT_CHOICE_KEY = 'netlyfly.conflicts.choice.v1'
type ConflictChoice = 'close' | 'ignore'

function readConflictChoice(): ConflictChoice | null {
  try {
    const value = localStorage.getItem(CONFLICT_CHOICE_KEY)
    return value === 'close' || value === 'ignore' ? value : null
  } catch {
    return null
  }
}

function writeConflictChoice(choice: ConflictChoice): void {
  try {
    localStorage.setItem(CONFLICT_CHOICE_KEY, choice)
  } catch {
    /* storage may be unavailable */
  }
}

const App: React.FC = () => {
  const { appConfig } = useAppConfig()
  const {
    appTheme = 'dark',
    appPalette = 'noir',
    auroraColor = '#ffffff',
    sidebarPosition = 'left',
    customTheme
  } = appConfig || {}
  const snowEnabled = appConfig?.snow === true
  const snowIntensity = appConfig?.snowIntensity ?? 55
  const { setTheme, resolvedTheme } = useTheme()
  const page = useRoutes(routes)
  const location = useLocation()

  // ---- Startup conflict check --------------------------------------------
  // Foreign Zapret/WARP/proxy/VPN processes silently break our tunnels. The
  // check runs once shortly after the window appears, so it never competes
  // with first-paint or the welcome overlay.
  const [conflictReport, setConflictReport] = useState<ConflictReport | null>(null)
  const [conflictResult, setConflictResult] = useState<ConflictCloseResult | null>(null)
  const [conflictBusy, setConflictBusy] = useState(false)
  const conflictChecked = useRef(false)

  useEffect(() => {
    if (conflictChecked.current) return
    conflictChecked.current = true
    const timer = window.setTimeout(() => {
      conflictsCheck()
        .then(async (report) => {
          if (report.processes.length === 0) return
          const choice = readConflictChoice()
          if (choice === 'ignore') return

          if (choice === 'close') {
            // Apply the remembered decision without asking again. If some
            // service-backed processes refuse to close, show the result plate
            // so the user knows why a tunnel may still be blocked.
            try {
              const result = await conflictsClose()
              if (result.report.processes.length === 0) {
                toast.success(
                  i18n.t('conflicts.closedToast', { ns: 'ui', count: result.closed })
                )
              } else {
                setConflictReport(report)
                setConflictResult(result)
              }
            } catch {
              setConflictReport(report)
              setConflictResult(null)
            }
            return
          }

          setConflictReport(report)
          setConflictResult(null)
        })
        .catch(() => void 0)
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [])

  const closeConflictOverlay = useCallback((remember = false) => {
    if (remember) writeConflictChoice('ignore')
    setConflictReport(null)
    setConflictResult(null)
    setConflictBusy(false)
  }, [])

  const closeConflictProcesses = useCallback(
    async (remember = false) => {
      if (conflictBusy) return
      if (remember) writeConflictChoice('close')
      setConflictBusy(true)
      try {
        const result = await conflictsClose()
        setConflictResult(result)
        if (result.report.processes.length === 0) {
          toast.success(i18n.t('conflicts.closedToast', { ns: 'ui', count: result.closed }))
        } else if (result.closed > 0) {
          toast.warning(
            i18n.t('conflicts.partialToast', {
              ns: 'ui',
              closed: result.closed,
              left: result.report.processes.length
            })
          )
        } else {
          toast.error(i18n.t('conflicts.closeFailed'), {
            description: result.errors[0]
          })
        }
      } catch (e) {
        toast.error(i18n.t('conflicts.closeFailed'), {
          description: e instanceof Error ? e.message : String(e)
        })
      } finally {
        setConflictBusy(false)
      }
    },
    [conflictBusy]
  )

  useEffect(() => {
    const d1 = attachLogsStore()
    const d2 = attachTgwsStore()
    const d3 = attachZapretStore()
    const d4 = attachZapretTestStore()
    const d5 = attachWarpStore()
    return () => {
      d1()
      d2()
      d3()
      d4()
      d5()
    }
  }, [])

  useEffect(() => {
    setNativeTheme(appTheme)
    setTheme(appTheme)
  }, [appTheme, setTheme])

  // Palettes are plain data-attributes on <html>. next-themes owns the
  // light/dark class; this only swaps the colour tokens layered on top.
  useEffect(() => {
    document.documentElement.setAttribute('data-palette', appPalette)
    document.documentElement.setAttribute('data-nav', sidebarPosition)
    document.documentElement.style.setProperty('--aurora-color', auroraColor)
  }, [appPalette, sidebarPosition, auroraColor])

  // Cursor <-> background interaction. Values live on <html> as CSS custom
  // properties, so the aurora can parallax and a soft halo can follow the
  // pointer without touching React state on every mouse move. Only transforms
  // consume these values: a move never invalidates a background gradient, so
  // the glass surfaces above it are not re-blurred on every frame.
  useEffect(() => {
    const root = document.documentElement
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let frame = 0
    let px = 0
    let py = 0
    let lastX = 0
    let lastY = 0

    const commit = (): void => {
      frame = 0
      // Ignore sub-pixel jitter so a resting cursor stops all work.
      if (Math.abs(px - lastX) < 0.0015 && Math.abs(py - lastY) < 0.0015) return
      lastX = px
      lastY = py
      root.style.setProperty('--px', px.toFixed(3))
      root.style.setProperty('--py', py.toFixed(3))
    }

    const handleMove = (event: PointerEvent): void => {
      const nextX = (event.clientX / window.innerWidth) * 2 - 1
      const nextY = (event.clientY / window.innerHeight) * 2 - 1
      if (Math.abs(nextX - px) < 0.004 && Math.abs(nextY - py) < 0.004) return
      px = nextX
      py = nextY
      if (root.style.getPropertyValue('--pointer-glow') !== '1') {
        root.style.setProperty('--pointer-glow', '1')
      }
      if (!frame) frame = requestAnimationFrame(commit)
    }

    const handleLeave = (): void => {
      root.style.setProperty('--pointer-glow', '0')
    }

    window.addEventListener('pointermove', handleMove, { passive: true })
    window.addEventListener('pointerleave', handleLeave)
    window.addEventListener('blur', handleLeave)

    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerleave', handleLeave)
      window.removeEventListener('blur', handleLeave)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    applyTheme(customTheme || 'default.css').catch(() => {
      /* noop */
    })
  }, [customTheme])

  // Keep i18next in sync with the persisted config language. This also fixes
  // installs where the config was changed outside Settings.
  useEffect(() => {
    if (!appConfig?.language) return
    const next = normalizeUiLanguage(appConfig.language)
    if (normalizeUiLanguage(i18n.resolvedLanguage) !== next) {
      void changeUiLanguage(next)
    }
  }, [appConfig?.language])

  useEffect(() => {
    const handleShowError = (_e: unknown, title: string, message: string): void => {
      toast.error(title, { description: message })
    }
    window.electron.ipcRenderer.on('showError', handleShowError)
    return () => {
      window.electron.ipcRenderer.removeAllListeners('showError')
    }
  }, [])

  // Fix the classic Electron "sticky hover/focus" bug.
  useEffect(() => {
    let resetTimer: ReturnType<typeof setTimeout> | null = null

    const clearStuckState = (): void => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }
      const body = document.body
      body.classList.add('hover-reset')
      if (resetTimer) clearTimeout(resetTimer)
      // 120 ms is empirically reliable across 60/120/144 Hz displays.
      resetTimer = setTimeout(() => body.classList.remove('hover-reset'), 120)
    }

    window.addEventListener('blur', clearStuckState)
    window.addEventListener('focus', clearStuckState)
    const handleVisibilityIpc = (): void => clearStuckState()
    window.electron.ipcRenderer.on('window:visibility', handleVisibilityIpc)

    return () => {
      window.removeEventListener('blur', clearStuckState)
      window.removeEventListener('focus', clearStuckState)
      window.electron.ipcRenderer.removeAllListeners('window:visibility')
      if (resetTimer) clearTimeout(resetTimer)
    }
  }, [])

  return (
    <SidebarProvider
      defaultOpen={false}
      className="nexus-shell relative h-screen w-full overflow-hidden bg-background"
      data-nav={sidebarPosition}
      data-top-controls={platform !== 'darwin' && sidebarPosition === 'top' ? 'true' : undefined}
    >
      <div className="nexus-backdrop" aria-hidden="true">
        <div className="nexus-aurora-field">
          <div className="nexus-aurora nexus-aurora-a" />
          <div className="nexus-aurora nexus-aurora-b" />
          <div className="nexus-aurora nexus-aurora-c" />
        </div>
        <div className="nexus-pointer-glow" />
        <div className="nexus-backdrop-grid" />
        <div className="nexus-backdrop-grain" />
        <div className="nexus-backdrop-vignette" />
      </div>

      <SnowCanvas
        enabled={snowEnabled}
        intensity={snowIntensity}
        theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      />
      {platform === 'darwin' && (
        <div className="app-drag fixed -left-1 top-0.5 z-100 flex h-14.25 items-center pl-3">
          <WindowControls />
        </div>
      )}
      {sidebarPosition === 'top' && (
        <div id="nexus-top-title-slot" className="nexus-top-title-slot" />
      )}
      <AppSidebar />
      <div
        key={location.pathname}
        className="page-enter main relative z-10 h-full grow overflow-y-auto"
      >
        {page}
      </div>
      <WelcomeOverlay />
      <AnnouncementDialog />
      <ComponentSetupOverlay />
      <AppUpdateOverlay />
      <ConflictOverlay
        open={!!conflictReport}
        report={conflictReport}
        busy={conflictBusy}
        result={conflictResult}
        onClose={closeConflictOverlay}
        onCloseProcesses={(remember) => void closeConflictProcesses(remember)}
      />
    </SidebarProvider>
  )
}

export default App
