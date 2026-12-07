import { Button } from '@renderer/components/ui/button'
import { platform } from '@renderer/utils/init'
import WindowControls from '@renderer/components/window-controls'
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useAppConfig } from '@renderer/hooks/use-app-config'

const sidebarPaths = new Set([
  '/home',
  '/telegram',
  '/zapret',
  '/warp',
  '/settings',
  '/about',
  '/admin'
])
const isMac = platform === 'darwin'

interface Props {
  title?: React.ReactNode
  subtitle?: React.ReactNode
  header?: React.ReactNode
  children?: React.ReactNode
  contentClassName?: string
  showBackButton?: boolean
}

const BasePage = forwardRef<HTMLDivElement, Props>((props, ref) => {
  const location = useLocation()
  const navigate = useNavigate()
  const { appConfig } = useAppConfig()
  const isTopNav = (appConfig?.sidebarPosition ?? 'left') === 'top'
  const isSubPage = !sidebarPaths.has(location.pathname)

  const contentRef = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => {
    return contentRef.current as HTMLDivElement
  })

  // In the horizontal "top" layout the page plate lives above the navigation
  // rail. App renders an empty slot at the very top of the shell; the plate is
  // portalled into it so its title, page actions and window buttons stay in
  // the same React tree while sitting above the sidebar.
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!isTopNav) {
      setTopSlot(null)
      return
    }
    setTopSlot(document.getElementById('nexus-top-title-slot'))
  }, [isTopNav, location.pathname])

  const bar = (
    <div className="sticky top-0 z-40 h-14.25 w-full">
      <div
        className={cn(
          'nexus-glass-bar app-drag flex h-14.25 items-center justify-between border-b border-border/70 px-3',
          isMac && 'pl-[76px]'
        )}
      >
        <div className="title flex h-full min-w-0 items-center gap-2">
          {(isSubPage || props.showBackButton) && (
            <Button
              size="icon-sm"
              variant="ghost"
              className="app-nodrag -ml-1 rounded-md"
              onClick={() => navigate(-1)}
            >
              <ChevronLeft className="size-5" />
            </Button>
          )}
          {props.title && (
            <div className="truncate text-[14px] font-semibold tracking-tight">{props.title}</div>
          )}
          {props.subtitle && (
            <div className="hidden truncate text-[11.5px] text-muted-foreground sm:block">
              {props.subtitle}
            </div>
          )}
        </div>
        <div className="header app-nodrag flex h-full items-center gap-1">
          {props.header}
          {!isMac && (
            <span className="base-page-window-controls inline-flex shrink-0 items-center">
              <WindowControls />
            </span>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <div ref={contentRef} className="h-full w-full">
      {isTopNav ? topSlot && createPortal(bar, topSlot) : bar}
      <div
        className={cn(
          'base-page-content h-[calc(100vh-57px)] overflow-y-auto custom-scrollbar',
          props.contentClassName
        )}
      >
        {props.children}
      </div>
    </div>
  )
})

BasePage.displayName = 'BasePage'
export default BasePage
