/**
 * Shared helpers for the Zapret / TgWsProxy version pickers.
 *
 * GitHub release bodies from both Flowseal repositories are written in
 * Russian, but they are full of Markdown, links, contributor credits and
 * funding blocks. The UI only needs a short, readable paragraph per version,
 * so this module strips the noise and keeps the meaningful changelog lines.
 */

export interface ComponentRelease {
  version: string
  tag: string
  notes: string
  assetName?: string
  assetUrl?: string
  assetSize?: number
  publishedAt?: string
  releaseUrl?: string
}

export interface GitHubAsset {
  name: string
  browser_download_url: string
  size: number
}

export interface GitHubRelease {
  tag_name?: string
  name?: string
  html_url?: string
  body?: string
  published_at?: string
  assets?: GitHubAsset[]
}

const CYRILLIC = /[\u0400-\u04FF]/

// Hand-written Russian summaries for the releases most users will see today.
// They double as a guarantee that the picker always contains a Russian
// description even if upstream changes its release template to English.
const CURATED_NOTES: Record<string, string> = {
  '1.10.4':
    'Обновлены fake-фейки TLS для стратегий ALT11, ALT12, EXP и SIMPLE FAKE ALT2. Свежие списки IPSet, новые fake-файлы для TLS и QUIC, улучшена совместимость с Happ.',
  '1.10.3':
    'Переработаны диапазоны портов GameFilter (исправлена работа RTMP), обновлены списки GitHub для IPv4 и IPv6, а также улучшена диагностика.',
  '1.10.2':
    'Добавлена стратегия ALT13 с рандомным ip_id, обновлены hosts Discord и списки general/exclude.',
  '1.10.1':
    'Исправлены фейки для нестандартных TCP-портов, добавлены стратегии SIMPLE FAKE, EXP и ALT11, обновлены IPSet и поддержка Discord Canary/PTB.',
  '1.10.0':
    'Новый формат bin-файлов для стратегий, обновлён general (EXP), добавлены фейки для Discord UDP (Voice) и улучшены hosts Telegram.',
  '1.9.9d':
    'Стабилизация стратегий и списков, исправления совместимости с WinDivert и обновления фейков.',
  'v1.12.0':
    'Переработана обработка медленных соединений, добавлен автоматический fallback на HTTP для CF-проксирования при TimeoutError, улучшены FakeTLS ClientHello и cooldown worker-пула.',
  'v1.11.4':
    'Исправлена совместимость с другими ОС и внесены небольшие улучшения стабильности.',
  'v1.11.3':
    'TLS больше не добавляет X25519MLKEM768 в ClientHello — это уменьшает срабатывание DPI и ошибки TimeoutError. Улучшен Fake TLS.',
  'v1.11.2':
    'Оптимизирована работа с прокси, добавлен резервный запуск при недоступности локального прокси, обновлён CF-worker pool и исправлена работа с буфером обмена.',
  'v1.11.1':
    'Исправлена обработка ошибки 404 при проксировании, из-за которой соединение могло зависать.'
}

function cleanLine(line: string): string {
  return line
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_~`>#]/g, '')
    .replace(/^\s*[-+•]\s*/, '')
    .replace(/^\s*\d+[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Turn a raw GitHub release body into a compact Russian description.
 * The fallback is intentionally generic but still Russian, so the version
 * picker never shows an empty or English-only row.
 */
export function describeRelease(body: string | undefined, tag: string): string {
  const curated = CURATED_NOTES[tag.replace(/^v/i, '')] ?? CURATED_NOTES[tag]
  if (curated) return curated

  if (!body) return 'Техническое обновление: исправления стабильности и совместимости.'

  const lines = body
    .replace(/\r/g, '')
    .split('\n')
    .map(cleanLine)
    .filter((line) => {
      if (!line) return false
      if (/full changelog/i.test(line)) return false
      if (/new contributors/i.test(line)) return false
      if (/funding|поддержать|донат|sourceforge/i.test(line)) return false
      if (/^(what'?s changed|изменения)$/i.test(line)) return false
      if (/^by @/i.test(line)) return false
      if (/^@\S+/.test(line)) return false
      return true
    })

  const bullets = lines.slice(0, 5)
  let text = bullets.join('. ').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').trim()
  if (!text) return 'Техническое обновление: исправления стабильности и совместимости.'

  if (text.length > 360) {
    const cut = text.slice(0, 360)
    const stop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf(';'), cut.lastIndexOf(','))
    text = `${cut.slice(0, stop > 220 ? stop : 340).trim()}…`
  }

  if (!CYRILLIC.test(text)) {
    return 'Техническое обновление: исправления стабильности, совместимости и безопасности.'
  }

  return text.endsWith('.') || text.endsWith('…') ? text : `${text}.`
}
