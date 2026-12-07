import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Cloud, Languages, LogIn, Send, UserPlus, Zap } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { changeUiLanguage, normalizeUiLanguage, supportedUiLanguages } from '@renderer/i18n'
import type { UiLanguage } from '@renderer/locales/ui'
import { getAppVersion } from '@renderer/utils/ipc'
import { cn } from '@renderer/lib/utils'
import { openAuthDialog } from '@renderer/components/auth-dialog'
import { COMMUNITY_PROFILE_EVENT, ensureProfile } from '@renderer/lib/community'

const WELCOME_KEY = 'netlyfly.welcome.v1'
const LEGACY_WELCOME_KEY = 'nexus.welcome.v1'
const hasSeenWelcome = (): boolean => {
  if (localStorage.getItem(WELCOME_KEY) === '1') return true
  if (localStorage.getItem(LEGACY_WELCOME_KEY) === '1') {
    localStorage.setItem(WELCOME_KEY, '1')
    return true
  }
  return false
}

const languageLabel: Record<UiLanguage, string> = {
  'ru-RU': 'Русский',
  'en-US': 'English',
  'uk-UA': 'Українська'
}

/**
 * A single first-run welcome screen. It is intentionally stored in
 * localStorage rather than the YAML config: no migration, no risk of showing
 * the tour again after a config reset, and it works for portable installs
 * without touching user files.
 *
 * Rendered through a portal so the fixed overlay always covers the whole
 * window, including the sidebar and title bar.
 */
const WelcomeOverlay: React.FC = () => {
  const { t, i18n } = useTranslation('ui')
  const { patchAppConfig } = useAppConfig()
  const [open, setOpen] = useState(() => !hasSeenWelcome())
  const [closing, setClosing] = useState(false)
  const [version, setVersion] = useState('1.0')

  useEffect(() => {
    getAppVersion()
      .then((v) => setVersion(v.replace(/\.0$/, '')))
      .catch(() => void 0)
  }, [])

  const finish = (): void => {
    if (closing) return
    setClosing(true)
    localStorage.setItem(WELCOME_KEY, '1')
    window.dispatchEvent(new Event('netlyfly:welcome-done'))
    window.setTimeout(() => setOpen(false), 260)
  }

  // If the user signs in or creates an account from this screen, close the
  // welcome card automatically so they land straight in the app. This effect
  // must stay above the `if (!open)` return so the hook order never changes.
  useEffect(() => {
    if (!open) return
    const onProfile = (): void => {
      ensureProfile()
        .then((profile) => {
          if (profile && !profile.is_guest) finish()
        })
        .catch(() => void 0)
    }
    window.addEventListener(COMMUNITY_PROFILE_EVENT, onProfile)
    return () => window.removeEventListener(COMMUNITY_PROFILE_EVENT, onProfile)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  const currentLanguage = normalizeUiLanguage(i18n.resolvedLanguage)

  const pickLanguage = async (language: UiLanguage): Promise<void> => {
    await changeUiLanguage(language)
    await patchAppConfig({ language })
  }

  const features = [
    { icon: Send, title: t('welcome.feature1Title'), desc: t('welcome.feature1Desc') },
    { icon: Zap, title: t('welcome.feature2Title'), desc: t('welcome.feature2Desc') },
    { icon: Cloud, title: t('welcome.feature3Title'), desc: t('welcome.feature3Desc') }
  ]

  return createPortal(
    <div
      className={cn('nexus-welcome', closing && 'is-closing')}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
    >
      <div className="nexus-welcome-scrim" aria-hidden="true" />
      <div className="nexus-welcome-card w-full max-w-[820px]">
        <div className="grid sm:grid-cols-[minmax(0,1fr)_250px]">
          <div className="min-w-0 p-7 sm:p-9">
            <div className="flex items-center gap-2.5">
              <span className="nexus-eyebrow">NETLYFLY</span>
              <span className="h-px w-7 bg-border" aria-hidden="true" />
              <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/80">
                {t('welcome.badge')}
              </span>
            </div>

            <h1
              id="welcome-title"
              className="mt-5 text-[42px] font-semibold leading-[0.92] tracking-[-0.05em]"
            >
              {t('welcome.title')}
            </h1>

            <p className="mt-4 max-w-[30rem] text-[15px] font-medium leading-snug text-foreground">
              {t('welcome.subtitle')}
            </p>
            <p className="mt-2 max-w-[32rem] text-[12.5px] leading-relaxed text-muted-foreground">
              {t('welcome.intro')}
            </p>

            <div className="mt-6 border-y border-border/60">
              {features.map(({ icon: Icon, title, desc }, index) => (
                <div
                  key={title}
                  className={cn(
                    'flex items-start gap-3 py-3.5',
                    index > 0 && 'border-t border-border/60'
                  )}
                >
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border/70 bg-foreground/[0.035] text-foreground/75">
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold leading-tight">{title}</div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                      {desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <aside className="flex min-w-0 flex-col justify-between gap-7 border-t border-border/60 bg-foreground/[0.018] p-6 sm:border-l sm:border-t-0 sm:p-7">
            <div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Languages className="size-3.5" />
                <span className="nexus-eyebrow">{t('welcome.language')}</span>
              </div>
              <div className="mt-3 space-y-1">
                {supportedUiLanguages.map((language) => {
                  const active = currentLanguage === language
                  return (
                    <button
                      key={language}
                      type="button"
                      onClick={() => void pickLanguage(language)}
                      className={cn(
                        'nexus-choice flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-[12.5px] font-medium',
                        active
                          ? 'is-active text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {languageLabel[language]}
                      <span
                        className={cn(
                          'size-1.5 rounded-full transition-colors',
                          active ? 'bg-foreground' : 'bg-muted-foreground/25'
                        )}
                      />
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="nexus-eyebrow">{t('welcome.accountTitle')}</div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  {t('welcome.accountDesc')}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    className="h-10 rounded-full px-3 text-[12px]"
                    onClick={() => openAuthDialog('signin')}
                  >
                    <LogIn className="size-3.5" />
                    {t('welcome.signIn')}
                  </Button>
                  <Button
                    className="h-10 rounded-full px-3 text-[12px]"
                    onClick={() => openAuthDialog('signup')}
                  >
                    <UserPlus className="size-3.5" />
                    {t('welcome.signUp')}
                  </Button>
                </div>
              </div>

              <Button
                variant="ghost"
                className="h-10 w-full rounded-full text-muted-foreground"
                size="lg"
                onClick={finish}
              >
                {t('welcome.guest')}
                <ArrowRight className="size-4" />
              </Button>
              <p className="text-center text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
                {t('welcome.version', { version })}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default WelcomeOverlay
