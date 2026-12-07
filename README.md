<h1 align="center">Netlyfly</h1>

<p align="center">
  <strong>Telegram, обход DPI и WARP. Один аккуратный интерфейс.</strong><br />
  Приложение для Windows, которое объединяет Telegram WS-прокси,<br />
  обход DPI, раздельное туннелирование WARP и понятную диагностику.
</p>

<p align="center">
  <a href="https://github.com/sezzynq-tweaking/netlyfly/releases/latest"><img src="https://img.shields.io/github/v/release/sezzynq-tweaking/netlyfly?style=flat-square&color=6D5EF5&label=release" alt="Последний релиз" /></a>
  <a href="https://github.com/sezzynq-tweaking/netlyfly/releases"><img src="https://img.shields.io/github/downloads/sezzynq-tweaking/netlyfly/total?style=flat-square&color=303036&label=downloads" alt="Скачивания" /></a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-303036?style=flat-square" alt="Windows 10 и 11, x64" />
  <img src="https://img.shields.io/badge/language-RU%20%2F%20EN%20%2F%20UK-303036?style=flat-square" alt="Русский, английский и украинский" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-303036?style=flat-square" alt="Лицензия GPL-3.0" /></a>
</p>

<p align="center">
  <a href="#about">О приложении</a> ·
  <a href="#download">Скачать</a> ·
  <a href="#screenshots">Скриншоты</a> ·
  <a href="#telegram">Telegram</a> ·
  <a href="#zapret">Zapret</a> ·
  <a href="#warp">WARP</a> ·
  <a href="#settings">Настройки</a> ·
  <a href="#development">Разработка</a>
</p>

<p align="center">
  <img src="./docs/preview-ru.png" alt="Netlyfly — Telegram, обход DPI и WARP в одном приложении" width="100%" />
</p>

<a id="download"></a>

## Скачать

| Файл | Что это |
| :--- | :------ |
| **`Netlyfly-1.0-setup.exe`** | Установщик для Windows 10/11 x64 |
| **`Netlyfly-1.0-portable.7z`** | Портативная версия — распакуйте и запустите `Netlyfly.exe` |
| **`SHA256SUMS.txt`** | Контрольные суммы SHA-256 |

Файлы лежат в [последнем релизе](https://github.com/sezzynq-tweaking/netlyfly/releases/latest). Для Zapret и WARP приложение запросит права администратора.

<a id="about"></a>

## О приложении

**Netlyfly** — локальный центр управления тремя сетевыми инструментами:

| Возможность | Что делает |
| :---------- | :--------- |
| **Telegram WS-прокси** | Подключает Telegram через локальный MTProto-прокси и WebSocket, помогая звонкам, видео и файлам работать стабильнее. |
| **Zapret / обход DPI** | Запускает стратегии `winws` / `winws2` (Zapret 1.x и 2.0) + WinDivert, чтобы YouTube, Discord, игры и другие сервисы работали без VPN. |
| **Cloudflare WARP** | Импортирует `.conf` WireGuard или AmneziaWG и поднимает туннель с раздельным туннелированием по адресам, программам и процессам. |
| **Тест стратегий** | Подбирает рабочий вариант под вашу сеть и показывает результат по каждому сервису. |
| **Списки хостов и IP** | Позволяет дополнять и заменять список обрабатываемых доменов и адресов. |
| **Трей и автозапуск** | Позволяет держать приложение в фоне и включать нужные компоненты при входе в Windows. |

При первом запуске приложение предлагает войти, создать аккаунт или продолжить как гость. Аккаунт нужен только для сообщества и облачного профиля — все сетевые функции работают локально.

<a id="screenshots"></a>

## Скриншоты

<p align="center">
  <img src="./docs/showcase-ru.png" alt="Экраны Telegram, Zapret и Cloudflare WARP" width="100%" />
</p>

Больше кадров — в [`docs/screenshots-ru`](./docs/screenshots-ru) (русский интерфейс) и [`docs/screenshots`](./docs/screenshots) (English UI). Английские версии промо-картинок: [`docs/preview.png`](./docs/preview.png) и [`docs/showcase.png`](./docs/showcase.png).

<a id="telegram"></a>

## Telegram

На странице **Telegram** доступны:

- запуск, остановка и перезапуск локального прокси;
- готовая ссылка для подключения и кнопка открытия в Telegram;
- редактирование хоста, порта и 32-символьного MTProto-ключа;
- генерация нового ключа и ссылки одной кнопкой;
- обновление TgWsProxy из интерфейса.

Вставьте ссылку в Telegram → **Настройки** → **Продвинутые настройки** → **Тип соединения**, либо нажмите кнопку автоматического подключения.

<a id="zapret"></a>

## Zapret

Netlyfly запускает стратегии на основе **winws** / **winws2** (Zapret 1.x и 2.0) и **WinDivert**. Выбранная стратегия сохраняется между запусками.

- **Тестирование** проверяет доступность целей без обхода, сравнивает стратегии и перепроверяет лидеров.
- **Готовый профиль** применяет встроенные списки доменов и IP; сначала выберите стратегию.
- **Режим «весь трафик»** по умолчанию выключен: обход применяется к спискам хостов и IP и включается вручную на странице Zapret.
- **Обновления Zapret** устанавливаются только из официального репозитория Flowseal с проверкой контрольной суммы.
- **Безопасность**: сторонние сборки и «готовые конфиги» с форумов могут содержать майнеры, стилеры и рекламу казино — не запускайте их.

Для чистых результатов отключите VPN и другие средства обхода на время теста.

<a id="warp"></a>

## Cloudflare WARP

Netlyfly принимает конфигурации Cloudflare WARP (WireGuard) и AmneziaWG:

- импорт `.conf` в один клик;
- автоматическое применение параметров обфускации AmneziaWG;
- раздельное туннелирование по адресам, программам и процессам;
- предупреждение о конфликте WARP и Zapret;
- безопасная работа: ключи хранятся только в локальном конфиге.

Конфигурацию можно получить на [one.one.one.one](https://one.one.one.one/), [warpgenerator.com](https://warpgenerator.com/en/), в [wgcf](https://github.com/ViRb3/wgcf) или на [awgconfig.com](https://awgconfig.com/en). Импортируйте файлы только из источников, которым доверяете.

<a id="settings"></a>

## Настройки

| Раздел | Параметры |
| :----- | :-------- |
| **Внешний вид** | Системная, светлая и тёмная темы, шесть мягких палитр, снег и его интенсивность. |
| **Запуск** | Автозапуск приложения, тихий старт, автозапуск Telegram, Zapret и WARP. |
| **Интерфейс** | Три языка: русский, английский и украинский. |
| **Дополнительно** | Отключение аппаратного ускорения и перезапуск приложения. |

Кнопка сворачивания оставляет окно в панели задач. Закрытие окна скрывает приложение в трей — компоненты продолжат работать. Полный выход — через меню трея «Выйти из Netlyfly».

<a id="data"></a>

## Данные приложения

Production-профиль: **`%APPDATA%\netlyfly`**. Dev-профиль: **`%APPDATA%\netlyfly-dev`**.

При первом запуске Netlyfly переносит настройки из старой папки `%APPDATA%\nexus`, если она существует.

Основные настройки хранятся в `config.yaml` — включая параметры Telegram и импортированный профиль WARP. Не публикуйте этот файл целиком: в нём есть секретные ключи.

<a id="start"></a>

## Установка

**Требования:** Windows 10/11 x64 и подтверждение запроса прав администратора (нужно для WinDivert).

1. Соберите установщик командой `pnpm build:win` или запустите `build.bat`.
2. Запустите `dist\Netlyfly_x64.exe` и выберите папку установки.
3. Включите Telegram, Zapret и/или WARP на главной странице.
4. Для Zapret выберите стратегию, дождитесь теста и включите компонент.

TgWsProxy и Zapret больше не поставляются внутри установщика. При первом включении Netlyfly скачивает свежие версии из официальных репозиториев, чтобы у вас всегда были актуальные бинарники и стратегии.

Готовые файлы `Netlyfly-1.0-setup.exe`, `Netlyfly-1.0-portable.7z` и контрольные суммы `SHA256SUMS.txt` лежат в [разделе Releases](https://github.com/sezzynq-tweaking/netlyfly/releases/latest). Проверка хеша:

```powershell
Get-FileHash .\Netlyfly-1.0-setup.exe -Algorithm SHA256
```

<a id="development"></a>

## Разработка

**Electron · React 19 · TypeScript · Vite · Tailwind CSS 4 · Zustand · electron-builder / NSIS**

Нужны Windows x64, Node.js и **pnpm 10.33.0**.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Также доступен `dev.bat`. Проверка типов и сборка:

```powershell
pnpm typecheck
pnpm build:win
```

Готовые файлы появляются в `dist\`: установщик `Netlyfly_x64.exe`, portable-архив `Netlyfly_x64-portable.7z` и распакованная сборка.

<details>
<summary><strong>Структура проекта</strong></summary>

```text
src/main/       Компоненты, конфигурация, обновления и системные функции
src/preload/    Ограниченный мост между Electron и интерфейсом
src/renderer/   Страницы, компоненты, темы и локализация
src/shared/     Общие типы и утилиты
resources/      Ядро WARP, профиль и иконки; TgWsProxy и Zapret загружаются отдельно
build/          Иконки и сценарии установщика NSIS
scripts/        Сборка и обслуживание ресурсов
```

</details>

<a id="credits"></a>

## Открытый код и авторство

Netlyfly распространяется под **GNU General Public License v3.0**. Условия — в [LICENSE](./LICENSE), сведения об авторстве — в [COPYRIGHT](./COPYRIGHT), полный перечень сторонних компонентов — в [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).

| Проект | Использование в Netlyfly |
| :----- | :----------------------- |
| [Flowseal / tg-ws-proxy](https://github.com/Flowseal/tg-ws-proxy) | Telegram WS-прокси. |
| [Flowseal / zapret-discord-youtube](https://github.com/Flowseal/zapret-discord-youtube) | Набор стратегий и ресурсов Zapret. |
| [bol-van / zapret](https://github.com/bol-van/zapret) | Движок обхода DPI `winws`. |
| [WinDivert](https://reqrypt.org/windivert.html) | Перехват сетевых пакетов в Windows. |
| [amnezia-box](https://github.com/amnezia-vpn/amnezia-box) | Ядро WARP на основе sing-box с AmneziaWG. |

Netlyfly вырос из открытого проекта **Slipgate** и сохраняет благодарность его авторам — **lazzy & cherry**.

---

<p align="center">
  <strong>Netlyfly</strong><br />
  Telegram · Zapret · Cloudflare WARP
</p>
