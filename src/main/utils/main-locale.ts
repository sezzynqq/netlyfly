/**
 * Main-process strings. The renderer owns the full i18n dictionary, but the
 * tray menu and Windows notifications are built in the main process and need
 * their own small, dependency-free copy.
 */
export type MainLocale = 'ru' | 'en' | 'uk'

interface MainStrings {
  state: Record<CoreStatusState, string>
  tray: {
    showWindow: string
    hideWindow: string
    start: string
    stop: string
    reconnect: string
    quit: string
    tooltip: string
    telegram: string
    zapret: string
    warp: string
  }
  notify: {
    hiddenTitle: string
    hiddenBody: string
  }
  profile: {
    dialogTitle: string
  }
  warp: {
    configDialogTitle: string
    appsDialogTitle: string
  }
}

const dictionaries: Record<MainLocale, MainStrings> = {
  ru: {
    state: {
      stopped: 'выключено',
      starting: 'запуск',
      running: 'работает',
      stopping: 'остановка',
      error: 'ошибка'
    },
    tray: {
      showWindow: 'Показать окно',
      hideWindow: 'Скрыть окно',
      start: 'Запустить',
      stop: 'Остановить',
      reconnect: 'Переподключить',
      quit: 'Выйти из Netlyfly',
      tooltip: 'Netlyfly',
      telegram: 'Telegram',
      zapret: 'Zapret',
      warp: 'Cloudflare WARP'
    },
    notify: {
      hiddenTitle: 'Netlyfly свёрнут в трей',
      hiddenBody:
        'Приложение работает в фоне. Нажмите на значок Netlyfly в трее, чтобы открыть окно.'
    },
    profile: {
      dialogTitle: 'Выберите папку с профилем списков'
    },
    warp: {
      configDialogTitle: 'Выберите конфигурацию WireGuard / AmneziaWG (.conf)',
      appsDialogTitle: 'Выберите программы для туннеля'
    }
  },
  en: {
    state: {
      stopped: 'off',
      starting: 'starting',
      running: 'running',
      stopping: 'stopping',
      error: 'error'
    },
    tray: {
      showWindow: 'Show window',
      hideWindow: 'Hide window',
      start: 'Start',
      stop: 'Stop',
      reconnect: 'Reconnect',
      quit: 'Quit Netlyfly',
      tooltip: 'Netlyfly',
      telegram: 'Telegram',
      zapret: 'Zapret',
      warp: 'Cloudflare WARP'
    },
    notify: {
      hiddenTitle: 'Netlyfly is in the tray',
      hiddenBody:
        'The app keeps running in the background. Click the Netlyfly tray icon to open the window.'
    },
    profile: {
      dialogTitle: 'Choose a folder with the list profile'
    },
    warp: {
      configDialogTitle: 'Choose a WireGuard / AmneziaWG config (.conf)',
      appsDialogTitle: 'Choose applications to tunnel'
    }
  },
  uk: {
    state: {
      stopped: 'вимкнено',
      starting: 'запуск',
      running: 'працює',
      stopping: 'зупинка',
      error: 'помилка'
    },
    tray: {
      showWindow: 'Показати вікно',
      hideWindow: 'Сховати вікно',
      start: 'Запустити',
      stop: 'Зупинити',
      reconnect: 'Перепідключити',
      quit: 'Вийти з Netlyfly',
      tooltip: 'Netlyfly',
      telegram: 'Telegram',
      zapret: 'Zapret',
      warp: 'Cloudflare WARP'
    },
    notify: {
      hiddenTitle: 'Netlyfly згорнуто в трей',
      hiddenBody: 'Додаток працює у фоні. Натисніть на значок Netlyfly у треї, щоб відкрити вікно.'
    },
    profile: {
      dialogTitle: 'Виберіть теку з профілем списків'
    },
    warp: {
      configDialogTitle: 'Виберіть конфігурацію WireGuard / AmneziaWG (.conf)',
      appsDialogTitle: 'Виберіть програми для тунелю'
    }
  }
}

export function normalizeMainLocale(value?: string | null): MainLocale {
  if (value?.startsWith('uk')) return 'uk'
  if (value?.startsWith('en')) return 'en'
  return 'ru'
}

let activeLocale: MainLocale = 'ru'

export function setMainLocale(value?: string | null): void {
  activeLocale = normalizeMainLocale(value)
}

export function getMainLocale(): MainLocale {
  return activeLocale
}

export function mainStrings(): MainStrings {
  return dictionaries[activeLocale]
}
