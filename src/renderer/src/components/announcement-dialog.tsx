import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Megaphone, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { getActiveAnnouncement, type ActiveAnnouncement } from '@renderer/lib/community'

const SEEN_KEY = 'netlyfly.announcement.launch'
const WELCOME_KEY = 'netlyfly.welcome.v1'
const LEGACY_WELCOME_KEY = 'nexus.welcome.v1'

const welcomePending = (): boolean => {
  if (localStorage.getItem(WELCOME_KEY) === '1') return false
  if (localStorage.getItem(LEGACY_WELCOME_KEY) === '1') return false
  return true
}

/**
 * Shows the latest active announcement once per app launch. If the first-run
 * welcome screen is still open the dialog waits for `netlyfly:welcome-done`,
 * so the two overlays never appear on top of each other.
 */
const AnnouncementDialog: React.FC = () => {
  const [announcement, setAnnouncement] = useState<ActiveAnnouncement | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (sessionStorage.getItem(SEEN_KEY) === '1') return
    let cancelled = false
    let timer: number | undefined

    const show = async (): Promise<void> => {
      const next = await getActiveAnnouncement()
      if (cancelled || !next) return
      sessionStorage.setItem(SEEN_KEY, '1')
      setAnnouncement(next)
      setOpen(true)
    }

    const onWelcomeDone = (): void => {
      window.removeEventListener('netlyfly:welcome-done', onWelcomeDone)
      timer = window.setTimeout(() => void show(), 350)
    }

    if (welcomePending()) {
      window.addEventListener('netlyfly:welcome-done', onWelcomeDone)
    } else {
      timer = window.setTimeout(() => void show(), 700)
    }

    return () => {
      cancelled = true
      window.removeEventListener('netlyfly:welcome-done', onWelcomeDone)
      if (timer) window.clearTimeout(timer)
    }
  }, [])

  if (!open || !announcement) return null

  const close = (): void => setOpen(false)

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Объявление"
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={close} aria-hidden="true" />
      <div className="nexus-glass relative w-full max-w-[520px] overflow-hidden rounded-3xl border border-border/70 shadow-2xl">
        {announcement.image ? (
          <img
            src={announcement.image}
            alt="Объявление"
            className="max-h-72 w-full bg-foreground/[0.04] object-cover"
          />
        ) : (
          <div className="flex h-24 items-center justify-center bg-foreground/[0.04]">
            <Megaphone className="size-7 text-foreground" />
          </div>
        )}
        <div className="p-5">
          <div className="nexus-eyebrow">Объявление</div>
          <p className="mt-2 max-h-[50vh] overflow-auto whitespace-pre-line break-words text-[13px] leading-relaxed">
            {announcement.body}
          </p>
          <div className="mt-4 flex justify-end">
            <Button className="rounded-full" onClick={close}>
              Понятно
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/75"
          aria-label="Закрыть"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>,
    document.body
  )
}

export default AnnouncementDialog
