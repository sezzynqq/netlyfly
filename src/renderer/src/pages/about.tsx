import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Cloud,
  ExternalLink,
  LifeBuoy,
  Newspaper
} from 'lucide-react'
import BasePage from '@renderer/components/base/base-page'
import TelegramIcon from '@renderer/components/telegram-icon'
import DiscordIcon from '@renderer/components/discord-icon'
import ZapretIcon from '@renderer/components/zapret-icon'
import { getAppVersion, openExternal } from '@renderer/utils/ipc'

const ZAPRET_URL = 'https://github.com/Flowseal/zapret-discord-youtube'
const TGWS_URL = 'https://github.com/Flowseal/tg-ws-proxy'
const CLOUDFLARE_URL = 'https://one.one.one.one/'
const TELEGRAM_URL = 'https://t.me/netlyfly_app'
const DISCORD_URL = 'https://discord.gg/EZxmDf2tUe'
const versionFallback = '1.0'

const About: React.FC = () => {
  const { t } = useTranslation('ui')
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    getAppVersion()
      .then(setVersion)
      .catch(() => setVersion(null))
  }, [])

  const displayVersion = version ? version.replace(/\.0$/, '') : versionFallback

  const sources = [
    { label: t('about.sourceZapret'), icon: ZapretIcon, url: ZAPRET_URL },
    { label: t('about.sourceTgws'), icon: TelegramIcon, url: TGWS_URL },
    { label: t('about.sourceWarp'), icon: Cloud, url: CLOUDFLARE_URL }
  ]

  const support = [
    {
      label: t('about.supportTelegramDesc'),
      url: TELEGRAM_URL,
      channel: 'Telegram',
      brand: 'text-[#229ED9]'
    },
    {
      label: t('about.supportDiscordDesc'),
      url: DISCORD_URL,
      channel: 'Discord',
      brand: 'text-[#5865F2]'
    }
  ]

  return (
    <BasePage title={t('about.title')}>
      <div className="nexus-stagger mx-auto w-full max-w-3xl space-y-5 px-6 py-8">
        <header className="nexus-glass relative overflow-hidden p-7 sm:p-9">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full bg-primary/10 blur-3xl"
          />
          <div className="relative flex flex-col gap-7 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="mt-3 text-[46px] font-semibold leading-none tracking-[-0.055em]">
                Netlyfly
              </h1>
              <p className="mt-4 max-w-xl text-[13px] leading-relaxed text-foreground/90">
                {t('about.intro1')}
              </p>
              <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
                {t('about.productNote')}
              </p>
            </div>

            <div className="flex shrink-0 gap-8 sm:flex-col sm:gap-5 sm:text-right">
              <div>
                <div className="nexus-eyebrow">{t('about.versionLabel')}</div>
                <div className="mt-1.5 text-[22px] font-semibold leading-none tracking-tight">
                  {displayVersion}
                </div>
              </div>
              <div>
                <div className="nexus-eyebrow">{t('about.authorLabel')}</div>
                <div className="mt-1.5 text-[13px] font-medium leading-none">sezzynq</div>
              </div>
            </div>
          </div>
        </header>

        <div className="grid gap-5 md:grid-cols-2">
          <section className="nexus-glass flex flex-col p-6">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-foreground/[0.03] text-muted-foreground">
                <LifeBuoy className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold tracking-tight">
                  {t('about.supportTitle')}
                </h2>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  {t('about.supportDesc')}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {support.map(({ label, url, channel, brand }) => (
                <button
                  key={channel}
                  type="button"
                  onClick={() => void openExternal(url)}
                  className="group flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-foreground/[0.02] px-3.5 py-3 text-left transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-border hover:bg-foreground/[0.045]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    {channel === 'Telegram' ? (
                      <TelegramIcon filled className={`size-5 shrink-0 ${brand}`} />
                    ) : (
                      <DiscordIcon className={`size-5 shrink-0 ${brand}`} />
                    )}
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-medium">{channel}</span>
                      <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                        {label}
                      </span>
                    </span>
                  </span>
                  <ExternalLink className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
                </button>
              ))}
            </div>

            <p className="mt-auto pt-4 text-[10.5px] leading-relaxed text-muted-foreground/70">
              {t('about.intro2')}
            </p>
          </section>

          <div className="flex flex-col gap-5">
            <section className="nexus-glass p-6">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                  <Newspaper className="size-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold tracking-tight">
                    {t('about.newsTitle')}
                  </h2>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                    {t('about.newsDesc')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void openExternal(TELEGRAM_URL)}
                className="nexus-btn-outline mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border/70 px-4 py-2.5 text-[12.5px] font-medium transition-colors hover:bg-muted/40"
              >
                {t('about.newsButton')}
                <ExternalLink className="size-3.5" />
              </button>
            </section>

            <section className="nexus-glass p-6">
              <h2 className="text-[15px] font-semibold tracking-tight">
                {t('about.sourceTitle')}
              </h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {t('about.sourceDesc')}
              </p>
              <div className="mt-3 -mx-2 space-y-0.5">
                {sources.map(({ label, icon: Icon, url }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => void openExternal(url)}
                    className="group flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-foreground/[0.035]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-[12px] font-medium">
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    <ExternalLink className="size-3 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 px-1 pt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground/70">
          <span>{t('about.footer', { version: displayVersion })}</span>
        </footer>
      </div>
    </BasePage>
  )
}

export default About
