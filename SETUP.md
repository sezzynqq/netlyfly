# Netlyfly — установка и сборка

> **Актуально на 26.11.2026.** Этот файл описывает текущее состояние проекта
> (`package.json` → `1.0.0`, Electron 37, electron-vite). Если вы читаете его
> позже и структура проекта изменилась — ориентируйтесь на `package.json`.

## Что это

Netlyfly — одно окно для трёх инструментов:

| Инструмент | Что делает | Где настроить |
| --- | --- | --- |
| **Telegram Proxy** | Локальный MTProto-прокси `TgWsProxy` + готовая ссылка для Telegram | Раздел «Telegram» |
| **Zapret** | Обход DPI (WinDivert) по выбранной стратегии | Раздел «Zapret» |
| **Cloudflare WARP** | Туннель WireGuard / AmneziaWG | Раздел «Cloudflare WARP» |

Всё работает локально: аккаунт не нужен, ключи и профили хранятся только на
компьютере.

## Быстрый старт (установщик)

1. Запустите `Netlyfly-1.0-setup.exe` из корня проекта (свежая сборка
   создаётся командой ниже и копируется туда автоматически).
2. Установите приложение. При первом запуске Netlyfly предложит закрыть
   сторонние процессы (Zapret, TgWsProxy, WARP, INCY, HAPP, VPN), которые могут
   мешать работе. Можно выбрать «Ничего не делать».
3. Откройте нужный раздел и нажмите кнопку питания.

## Сборка из исходников

### Требования

- Windows 10/11 x64
- Node.js 20+ и pnpm (или corepack)
- ~4 ГБ свободного места (зависимости + Electron)

В этом окружении Node.js лежит в переносной папке:

```
%LOCALAPPDATA%\nexus-build-tools\node-v22.14.0-win-x64
```

### Команды

```bat
:: из корня проекта
pnpm install
pnpm typecheck
pnpm build:win
```

Либо просто запустите `setup.bat` — он сам найдёт Node.js, включит pnpm,
установит зависимости, проверит типы и соберёт установщик.

Результат сборки:

```
dist\Netlyfly_x64.exe          — установщик (NSIS)
dist\Netlyfly_x64-portable.7z  — портативная версия
dist\win-unpacked\             — распакованное приложение
```

Для удобства `setup.bat` в конце копирует свежий установщик в корень проекта
как `Netlyfly-<major.minor>-setup.exe` (например, `Netlyfly-1.0-setup.exe`).

## Структура

```
src/main/        Electron main: ядра Zapret, TgWsProxy, WARP, IPC
src/preload/     Мост renderer ↔ main
src/renderer/    React-интерфейс (страницы, компоненты, стили)
src/shared/      Общие типы
resources/       Бинарники: tgws/, zapret/, warp/, иконки
build/           Иконки и ресурсы electron-builder
scripts/         Служебные скрипты сборки
```

## Частые проблемы

**«Cloudflare не выдал профиль автоматически»**
Бесплатный API Cloudflare иногда ограничивает запросы. В разделе WARP
появится карточка с кнопками-генераторами:
`warp-generation.github.io`, `gen.llimonix.pw`,
`lanrat.github.io/wireguard-warp-generator`, `warp-generator.vercel.app`.
Создайте `.conf` вручную и нажмите «Импортировать .conf».

**Telegram-прокси не запускается**
Первый запуск `TgWsProxy` может занять несколько секунд (распаковка,
антивирус). Netlyfly ждёт до 30 секунд и делает одну повторную попытку.
Лог прокси: `%APPDATA%\netlyfly\runtime\tgws\tgws-proxy.log`.

**Порт занят**
Закройте сторонний прокси/Telegram-клиент или перезапустите приложение —
Netlyfly сам завершает зависшие экземпляры `TgWsProxy_windows.exe`.

**Сторонние процессы мешают**
При старте приложение показывает список найденных Zapret/TgWsProxy/WARP/INCY/
HAPP/VPN процессов. Нажмите «Закрыть всё» или «Ничего не делать».

## Полезные команды

```bat
pnpm dev            :: запуск в режиме разработки
pnpm typecheck      :: проверка типов main + renderer
pnpm build:win      :: production-сборка установщика
pnpm lint           :: ESLint
```

## Лицензия

GPL-3.0. Сторонние компоненты и их лицензии перечислены в
`THIRD-PARTY-NOTICES.md`.
