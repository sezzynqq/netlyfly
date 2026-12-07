import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { Label } from '@renderer/components/ui/label'
import { Switch } from '@renderer/components/ui/switch'
import { Button } from '@renderer/components/ui/button'
import { appRelaunch, communityOpenAdmin } from '@renderer/utils/ipc'
import { COMMUNITY_PROFILE_EVENT, communityAdminProfile } from '@renderer/lib/community'
import BasePage from '@renderer/components/base/base-page'
import { cn } from '@renderer/lib/utils'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@renderer/components/ui/accordion'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CirclePower,
  Languages,
  LayoutGrid,
  Monitor,
  Moon,
  Palette,
  Power,
  RotateCw,
  Rows3,
  Snowflake,
  Sun
} from 'lucide-react'
import { changeUiLanguage, normalizeUiLanguage, supportedUiLanguages } from '@renderer/i18n'
import type { UiLanguage } from '@renderer/locales/ui'

const themes: AppTheme[] = ['system', 'light', 'dark']
const themeMeta: Record<
  AppTheme,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  system: { label: 'settings.system', icon: Monitor },
  light: { label: 'settings.light', icon: Sun },
  dark: { label: 'settings.dark', icon: Moon }
}

const palettes: {
  key: AppPalette
  label: string
  swatches: [string, string, string]
}[] = [
  { key: 'pearl', label: 'settings.palettePearl', swatches: ['#f4f2ec', '#3a3a3c', '#d8d5cc'] },
  {
    key: 'porcelain',
    label: 'settings.palettePorcelain',
    swatches: ['#f8f7f4', '#2c2c2e', '#e3e1db']
  },
  { key: 'ash', label: 'settings.paletteAsh', swatches: ['#eaeaec', '#2b2d30', '#c9ccd0'] },
  { key: 'paper', label: 'settings.palettePaper', swatches: ['#ffffff', '#111214', '#e6e6e6'] },
  {
    key: 'graphite',
    label: 'settings.paletteGraphite',
    swatches: ['#2b2c2f', '#f1f1f2', '#4b4d52']
  },
  { key: 'slate', label: 'settings.paletteSlate', swatches: ['#e6e9ee', '#232833', '#c3c9d4'] },
  { key: 'stone', label: 'settings.paletteStone', swatches: ['#ecebe8', '#2a2926', '#cfccc6'] },
  { key: 'noir', label: 'settings.paletteNoir', swatches: ['#0c0c0e', '#f4f4f5', '#2a2a2e'] },
  { key: 'sand', label: 'settings.paletteSand', swatches: ['#f3ede2', '#4a3a28', '#d9c9b2'] },
  { key: 'sage', label: 'settings.paletteSage', swatches: ['#eef1e9', '#33452f', '#c5d0bd'] },
  { key: 'clay', label: 'settings.paletteClay', swatches: ['#f3e9e3', '#5a3428', '#dfc3b5'] },
  { key: 'mauve', label: 'settings.paletteMauve', swatches: ['#f2eaef', '#4a3342', '#d9c2d0'] },
  { key: 'mist', label: 'settings.paletteMist', swatches: ['#eceef0', '#2f3538', '#c6ccd0'] },
  { key: 'ocean', label: 'settings.paletteOcean', swatches: ['#e8f0f3', '#1f3d47', '#bcd6de'] },
  { key: 'forest', label: 'settings.paletteForest', swatches: ['#e9efe7', '#27402c', '#c3d5bd'] }
]

const layouts: {
  key: HomeLayout
  label: string
  desc: string
  icon: React.ComponentType<{ className?: string }>
}[] = [
  {
    key: 'classic',
    label: 'settings.layoutClassic',
    desc: 'settings.layoutClassicDesc',
    icon: LayoutGrid
  },
  {
    key: 'solo',
    label: 'settings.layoutSolo',
    desc: 'settings.layoutSoloDesc',
    icon: CirclePower
  },
  {
    key: 'list',
    label: 'settings.layoutList',
    desc: 'settings.layoutListDesc',
    icon: Rows3
  }
]

const sidebarPositions: {
  key: SidebarPosition
  label: string
}[] = [
  { key: 'left', label: 'settings.sidebarLeft' },
  { key: 'right', label: 'settings.sidebarRight' },
  { key: 'top', label: 'settings.sidebarTop' },
  { key: 'bottom', label: 'settings.sidebarBottom' }
]

const auroraPresets = [
  '#ffffff',
  '#e7e7ea',
  '#cfcfd5',
  '#b3b3bb',
  '#96969f',
  '#7a7a83',
  '#5c5c64',
  '#3a3a40'
] as const

// A miniature window with the navigation rail painted on one side. This reads
// far faster than an arrow and matches the actual layout the user will get.
const SidebarDiagram: React.FC<{ position: SidebarPosition; active: boolean }> = ({
  position,
  active
}) => {
  const rail = cn(
    'absolute rounded-[3px] transition-colors',
    active ? 'bg-primary/85' : 'bg-muted-foreground/45',
    position === 'left' && 'left-[2px] top-[2px] bottom-[2px] w-[5px]',
    position === 'right' && 'right-[2px] top-[2px] bottom-[2px] w-[5px]',
    position === 'top' && 'left-[2px] right-[2px] top-[2px] h-[5px]',
    position === 'bottom' && 'left-[2px] right-[2px] bottom-[2px] h-[5px]'
  )
  return (
    <span className="relative block h-9 w-14 rounded-md border border-border/70 bg-background/45">
      <span className={rail} />
      <span className="absolute inset-[7px] rounded-[2px] border border-border/40 bg-foreground/[0.03]" />
    </span>
  )
}

const snowPresets = [
  { value: 25, label: 'settings.quiet' },
  { value: 55, label: 'settings.medium' },
  { value: 85, label: 'settings.heavy' }
] as const

const languageLabel: Record<UiLanguage, string> = {
  'ru-RU': 'Русский',
  'en-US': 'English',
  'uk-UA': 'Українська'
}

interface SettingsSectionProps {
  value: string
  icon: React.ComponentType<{ className?: string }>
  title: string
  description?: string
  badge?: string
  children: React.ReactNode
}

const SettingsSection: React.FC<SettingsSectionProps> = ({
  value,
  icon: Icon,
  title,
  description,
  badge,
  children
}) => (
  <AccordionItem value={value} className="nexus-glass rounded-2xl border-0 px-4 sm:px-5">
    <AccordionTrigger className="py-4 hover:no-underline">
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-foreground/[0.03] text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold tracking-tight">{title}</span>
          {description && (
            <span className="mt-0.5 block text-[11px] font-normal leading-relaxed text-muted-foreground">
              {description}
            </span>
          )}
        </span>
        {badge && (
          <span className="ml-auto hidden shrink-0 rounded-full border border-border/70 bg-foreground/[0.03] px-2 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline">
            {badge}
          </span>
        )}
      </span>
    </AccordionTrigger>
    <AccordionContent className="space-y-5 pb-5">{children}</AccordionContent>
  </AccordionItem>
)

interface GroupProps {
  icon?: React.ComponentType<{ className?: string }>
  label: string
  children: React.ReactNode
  hint?: string
}

const Group: React.FC<GroupProps> = ({ icon: Icon, label, children, hint }) => (
  <div>
    <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
      {Icon && <Icon className="size-4" />}
      {label}
    </div>
    {children}
    {hint && (
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/80">{hint}</p>
    )}
  </div>
)

interface ToggleRowProps {
  label: string
  description?: string
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  onChange,
  disabled = false
}) => (
  <div
    className={cn(
      'flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-foreground/[0.015] px-3.5 py-3 transition-colors hover:bg-muted/30',
      disabled && 'opacity-55'
    )}
  >
    <div className="min-w-0">
      <Label className="text-[13px] font-medium">{label}</Label>
      {description && (
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
      )}
    </div>
    <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
  </div>
)

const Settings: React.FC = () => {
  const { t, i18n } = useTranslation('ui')
  const { appConfig, patchAppConfig } = useAppConfig()
  const [adminAccess, setAdminAccess] = useState(false)

  useEffect(() => {
    let alive = true
    const check = (): void => {
      communityAdminProfile()
        .then((profile) => {
          if (alive) setAdminAccess(profile?.role === 'admin')
        })
        .catch(() => {
          if (alive) setAdminAccess(false)
        })
    }
    check()
    window.addEventListener(COMMUNITY_PROFILE_EVENT, check)
    return () => {
      alive = false
      window.removeEventListener(COMMUNITY_PROFILE_EVENT, check)
    }
  }, [])

  const snowEnabled = appConfig?.snow === true
  const snowIntensity = appConfig?.snowIntensity ?? 55
  const currentLanguage = normalizeUiLanguage(i18n.resolvedLanguage)
  const currentTheme = appConfig?.appTheme ?? 'system'
  const currentPalette = appConfig?.appPalette ?? 'pearl'
  const currentAurora = appConfig?.auroraColor ?? '#ffffff'
  const currentLayout = appConfig?.homeLayout ?? 'classic'
  const currentSidebar = appConfig?.sidebarPosition ?? 'left'
  const cardOrder: HomeCardKey[] = appConfig?.homeOrder ?? ['telegram', 'zapret', 'warp']

  const pickLanguage = async (language: UiLanguage): Promise<void> => {
    await changeUiLanguage(language)
    await patchAppConfig({ language })
  }

  const cardLabel = (key: HomeCardKey): string =>
    key === 'warp' ? t('home.warpRow') : key === 'zapret' ? 'Zapret' : 'Telegram'

  const moveCard = (index: number, direction: -1 | 1): void => {
    const target = index + direction
    if (target < 0 || target >= cardOrder.length) return
    const next = [...cardOrder]
    ;[next[index], next[target]] = [next[target], next[index]]
    void patchAppConfig({ homeOrder: next })
  }

  return (
    <BasePage title={t('settings.title')}>
      <div className="nexus-stagger mx-auto max-w-3xl px-6 py-6">
        <Accordion type="single" collapsible className="space-y-3">
          <SettingsSection
            value="appearance"
            icon={Palette}
            title={t('settings.appearance')}
            description={t('settings.appearanceDesc')}
          >
            <Group icon={Monitor} label={t('settings.theme')}>
              <div className="grid grid-cols-3 gap-2.5">
                {themes.map((theme) => {
                  const active = currentTheme === theme
                  const { label, icon: Icon } = themeMeta[theme]
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => patchAppConfig({ appTheme: theme })}
                      className={cn(
                        'nexus-choice flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-left',
                        active
                          ? 'is-active border-primary/40 bg-primary/5'
                          : 'border-border/70 hover:bg-muted/40'
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-4 shrink-0',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                        {t(label)}
                      </span>
                      {active && <Check className="size-4 shrink-0 text-primary" />}
                    </button>
                  )
                })}
              </div>
            </Group>

            <Group icon={Palette} label={t('settings.palette')} hint={t('settings.paletteDesc')}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {palettes.map((palette) => {
                  const active = currentPalette === palette.key
                  return (
                    <button
                      key={palette.key}
                      type="button"
                      onClick={() => patchAppConfig({ appPalette: palette.key })}
                      className={cn(
                        'nexus-choice group relative cursor-pointer overflow-hidden rounded-xl border p-2 text-left',
                        active
                          ? 'is-active border-primary/40 bg-primary/5'
                          : 'border-border/70 hover:bg-muted/40'
                      )}
                    >
                      <span
                        className="flex h-12 w-full flex-col overflow-hidden rounded-lg border border-black/[0.06]"
                        style={{ backgroundColor: palette.swatches[0] }}
                      >
                        <span
                          className="mt-auto h-3.5 w-full"
                          style={{ backgroundColor: palette.swatches[2] }}
                        />
                        <span
                          className="h-2 w-full"
                          style={{ backgroundColor: palette.swatches[1] }}
                        />
                      </span>
                      <span className="mt-1.5 flex items-center justify-between gap-1">
                        <span className="truncate text-[11.5px] font-medium">
                          {t(palette.label)}
                        </span>
                        {active && <Check className="size-3.5 shrink-0 text-primary" />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Group>

            <Group
              icon={Palette}
              label={t('settings.auroraColor')}
              hint={t('settings.auroraColorDesc')}
            >
              <div className="flex flex-wrap items-center gap-3">
                <label
                  className="nexus-choice relative flex size-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border"
                  style={{ backgroundColor: currentAurora }}
                  title={t('settings.auroraColor')}
                >
                  <input
                    type="color"
                    value={currentAurora}
                    onChange={(event) => patchAppConfig({ auroraColor: event.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                    aria-label={t('settings.auroraColor')}
                  />
                  <span className="pointer-events-none size-3 rounded-full bg-white/85 shadow-sm" />
                </label>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  {auroraPresets.map((color) => {
                    const active = currentAurora.toLowerCase() === color
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => patchAppConfig({ auroraColor: color })}
                        className={cn(
                          'size-7 rounded-full border-2 transition-transform hover:scale-110',
                          active ? 'border-foreground/80' : 'border-transparent'
                        )}
                        style={{ backgroundColor: color }}
                        title={color}
                        aria-label={color}
                        aria-pressed={active}
                      />
                    )
                  })}
                </div>
                <span className="nexus-mono rounded-full border border-border/70 bg-foreground/[0.03] px-2.5 py-1 text-[11px] uppercase text-muted-foreground">
                  {currentAurora}
                </span>
              </div>
            </Group>

            <Group icon={LayoutGrid} label={t('settings.cardLayout')} hint={t('settings.cardLayoutDesc')}>
              <div className="grid gap-2 sm:grid-cols-2">
                {layouts.map((layoutOption) => {
                  const active = currentLayout === layoutOption.key
                  const Icon = layoutOption.icon
                  return (
                    <button
                      key={layoutOption.key}
                      type="button"
                      onClick={() => patchAppConfig({ homeLayout: layoutOption.key })}
                      className={cn(
                        'nexus-choice flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left',
                        active
                          ? 'is-active border-primary/40 bg-primary/5'
                          : 'border-border/70 hover:bg-muted/40'
                      )}
                    >
                      <Icon
                        className={cn(
                          'mt-0.5 size-4 shrink-0',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-medium">
                          {t(layoutOption.label)}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted-foreground">
                          {t(layoutOption.desc)}
                        </span>
                      </span>
                      {active && <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />}
                    </button>
                  )
                })}
              </div>
            </Group>

            <Group
              icon={ArrowUp}
              label={t('settings.cardOrder')}
              hint={t('settings.cardOrderDesc')}
            >
              <div className="overflow-hidden rounded-xl border border-border/70">
                {cardOrder.map((key, index) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 border-b border-border/60 bg-foreground/[0.015] px-3.5 py-2 last:border-b-0"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="nexus-mono flex size-5 items-center justify-center rounded-md border border-border/70 text-[10px] text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="text-[12.5px] font-medium">{cardLabel(key)}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                        onClick={() => moveCard(index, -1)}
                        disabled={index === 0}
                        title={t('settings.moveUp')}
                        aria-label={t('settings.moveUp')}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                        onClick={() => moveCard(index, 1)}
                        disabled={index === cardOrder.length - 1}
                        title={t('settings.moveDown')}
                        aria-label={t('settings.moveDown')}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            </Group>

            <Group
              icon={ArrowLeft}
              label={t('settings.sidebar')}
              hint={t('settings.sidebarDesc')}
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {sidebarPositions.map((position) => {
                  const active = currentSidebar === position.key
                  return (
                    <button
                      key={position.key}
                      type="button"
                      onClick={() => patchAppConfig({ sidebarPosition: position.key })}
                      className={cn(
                        'nexus-choice flex cursor-pointer flex-col items-center gap-2 rounded-xl border px-2 py-2.5 text-center',
                        active
                          ? 'is-active border-primary/40 bg-primary/5'
                          : 'border-border/70 hover:bg-muted/40'
                      )}
                      aria-pressed={active}
                    >
                      <SidebarDiagram position={position.key} active={active} />
                      <span
                        className={cn(
                          'text-[12px] font-medium',
                          active ? 'text-primary' : 'text-foreground/85'
                        )}
                      >
                        {t(position.label)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Group>

            <div className="space-y-2">
              <ToggleRow
                label={t('settings.snow')}
                description={t('settings.snowDesc')}
                checked={snowEnabled}
                onChange={(v) => patchAppConfig({ snow: v })}
              />
              {snowEnabled && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-foreground/[0.015] px-3.5 py-3">
                  <div className="flex items-center gap-2">
                    <Snowflake className="size-4 text-muted-foreground" />
                    <div>
                      <Label className="text-[13px] font-medium">{t('settings.intensity')}</Label>
                      <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                        {t('settings.intensityDesc')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {snowPresets.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => patchAppConfig({ snowIntensity: preset.value })}
                        className={cn(
                          'rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors',
                          snowIntensity === preset.value
                            ? 'border-primary/50 bg-primary text-primary-foreground'
                            : 'border-border/70 text-muted-foreground hover:bg-muted/60'
                        )}
                        aria-pressed={snowIntensity === preset.value}
                      >
                        {t(preset.label)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </SettingsSection>

          <SettingsSection
            value="language"
            icon={Languages}
            title={t('settings.language')}
            description={t('settings.languageDesc')}
          >
            <div className="grid gap-2 sm:grid-cols-3">
              {supportedUiLanguages.map((language) => {
                const active = currentLanguage === language
                return (
                  <button
                    key={language}
                    type="button"
                    onClick={() => void pickLanguage(language)}
                    className={cn(
                      'nexus-choice flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-left',
                      active
                        ? 'is-active border-primary/40 bg-primary/5'
                        : 'border-border/70 hover:bg-muted/40'
                    )}
                  >
                    <span className="text-[13px] font-medium">{languageLabel[language]}</span>
                    <span
                      className={cn(
                        'size-2 rounded-full',
                        active ? 'bg-primary' : 'bg-muted-foreground/25'
                      )}
                    />
                  </button>
                )
              })}
            </div>
          </SettingsSection>

          <SettingsSection
            value="startup"
            icon={Power}
            title={t('settings.startup')}
            description={t('settings.startupDesc')}
          >
            <div className="space-y-2">
              <ToggleRow
                label={t('settings.autoLaunch')}
                description={t('settings.autoLaunchDesc')}
                checked={appConfig?.autoLaunch ?? false}
                onChange={(v) => patchAppConfig({ autoLaunch: v })}
              />
              <ToggleRow
                label={t('settings.silentStart')}
                description={t('settings.silentStartDesc')}
                checked={appConfig?.silentStart ?? false}
                onChange={(v) => patchAppConfig({ silentStart: v })}
              />
              <ToggleRow
                label={t('settings.autoTelegram')}
                description={t('settings.autoTelegramDesc')}
                checked={appConfig?.tgws?.autoStart ?? false}
                onChange={(v) => patchAppConfig({ tgws: { ...appConfig!.tgws!, autoStart: v } })}
              />
              <ToggleRow
                label={t('settings.autoZapret')}
                description={t('settings.autoZapretDesc')}
                checked={appConfig?.zapret?.autoStart ?? false}
                onChange={(v) => patchAppConfig({ zapret: { ...appConfig!.zapret!, autoStart: v } })}
              />
              <ToggleRow
                label={t('settings.autoWarp')}
                description={t('settings.autoWarpDesc')}
                checked={appConfig?.warp?.autoStart ?? false}
                onChange={(v) =>
                  patchAppConfig({
                    warp: { ...(appConfig?.warp ?? { enabled: false }), autoStart: v }
                  })
                }
              />
            </div>
          </SettingsSection>

          <SettingsSection
            value="advanced"
            icon={Monitor}
            title={t('settings.advanced')}
            description={t('settings.advancedDesc')}
          >
            <div className="space-y-2">
              <ToggleRow
                label={t('settings.disableGpu')}
                description={t('settings.disableGpuDesc')}
                checked={appConfig?.disableGPU ?? false}
                onChange={(v) => patchAppConfig({ disableGPU: v })}
              />
              {adminAccess && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-foreground/[0.015] px-3.5 py-3">
                  <div>
                    <Label className="text-[13px] font-medium">{t('settings.adminPanel')}</Label>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                      {t('settings.adminPanelDesc')}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => void communityOpenAdmin()}
                  >
                    <Monitor className="size-3.5" />
                    {t('settings.adminPanelButton')}
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-foreground/[0.015] px-3.5 py-3">
                <div>
                  <Label className="text-[13px] font-medium">{t('settings.relaunch')}</Label>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                    {t('settings.relaunchDesc')}
                  </p>
                </div>
                <Button size="sm" variant="outline" className="rounded-full" onClick={() => appRelaunch()}>
                  <RotateCw className="size-3.5" />
                  {t('settings.relaunchButton')}
                </Button>
              </div>
            </div>
          </SettingsSection>
        </Accordion>
      </div>
    </BasePage>
  )
}

export default Settings
