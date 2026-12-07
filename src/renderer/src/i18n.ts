import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import localizedFormat from 'dayjs/plugin/localizedFormat'
import 'dayjs/locale/zh-cn'
import 'dayjs/locale/ru'
import 'dayjs/locale/en'
import 'dayjs/locale/uk'

// Legacy dictionaries (kept for older screens that still use the default
// translation namespace).
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'
import ruRU from './locales/ru-RU'

// The redesigned Netlyfly interface lives in its own `ui` namespace so it can
// carry Russian, English and Ukrainian at once without touching legacy keys.
import { uiResources, type UiLanguage } from './locales/ui'

const resources = {
  'zh-CN': { translation: zhCN, ui: uiResources['en-US'] },
  'en-US': { translation: enUS, ui: uiResources['en-US'] },
  'ru-RU': { translation: ruRU, ui: uiResources['ru-RU'] },
  'uk-UA': { translation: enUS, ui: uiResources['uk-UA'] }
}

export const supportedUiLanguages: UiLanguage[] = ['ru-RU', 'en-US', 'uk-UA']

export const normalizeUiLanguage = (value?: string | null): UiLanguage => {
  if (value === 'en-US' || value === 'uk-UA' || value === 'ru-RU') return value
  if (value?.startsWith('uk')) return 'uk-UA'
  if (value?.startsWith('en')) return 'en-US'
  return 'ru-RU'
}

const getSavedLanguage = (): string => {
  const saved = localStorage.getItem('language')
  if (saved && ['zh-CN', 'en-US', 'ru-RU', 'uk-UA'].includes(saved)) {
    return saved
  }

  // Try to detect the system language.
  const systemLang = navigator.language || 'ru-RU'
  if (systemLang.startsWith('zh')) return 'zh-CN'
  if (systemLang.startsWith('uk')) return 'uk-UA'
  if (systemLang.startsWith('ru')) return 'ru-RU'
  if (systemLang.startsWith('en')) return 'en-US'

  return 'ru-RU'
}

const savedLanguage = getSavedLanguage()

// Configure dayjs globally.
dayjs.extend(relativeTime)
dayjs.extend(localizedFormat)
const dayjsLocaleMap: Record<string, string> = {
  'zh-CN': 'zh-cn',
  'en-US': 'en',
  'ru-RU': 'ru',
  'uk-UA': 'uk'
}
export const applyDayjsLanguage = (language: string): void => {
  dayjs.locale(dayjsLocaleMap[language] || 'en')
}
applyDayjsLanguage(savedLanguage)

i18n.use(initReactI18next).init({
  resources,
  lng: savedLanguage,
  fallbackLng: 'ru-RU',
  ns: ['translation', 'ui'],
  defaultNS: 'translation',
  interpolation: {
    escapeValue: false
  },
  react: {
    useSuspense: false
  }
})

/**
 * Switch the whole interface language: i18next, dayjs, the persisted marker,
 * the tray/menu locale in the main process and the app config (done by the
 * caller when needed).
 */
export async function changeUiLanguage(language: UiLanguage): Promise<void> {
  await i18n.changeLanguage(language)
  localStorage.setItem('language', language)
  applyDayjsLanguage(language)
  await window.electron.ipcRenderer.invoke('setLanguage', language)
}

// Sync the saved language to the main process on boot (tray, notifications).
window.electron.ipcRenderer.invoke('setLanguage', savedLanguage)

export default i18n
