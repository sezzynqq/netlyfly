export interface CompressImageOptions {
  /** Longest side of the result. Images are scaled down, never up. */
  maxWidth?: number
  maxHeight?: number
  /** Crop to a centered square before resizing (used for avatars). */
  square?: boolean
  /** Square side in pixels. Only used together with `square`. */
  squareSize?: number
  quality?: number
  /** Reject the result when its base64 payload is larger than this. */
  maxDataLength?: number
}

const SOURCE_LIMIT = 10 * 1024 * 1024

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
    reader.readAsDataURL(file)
  })
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('Не удалось открыть изображение'))
    element.src = source
  })
}

/**
 * Reads a local image, crops/scales it in a canvas and returns a compact data
 * URL. Everything stays on the device: no upload happens until the resulting
 * string is stored in Postgres with the post/announcement.
 */
export async function imageFileToDataUrl(
  file: File,
  options: CompressImageOptions = {}
): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error('Выберите изображение PNG, JPEG или WebP')
  }
  if (file.size > SOURCE_LIMIT) {
    throw new Error('Файл слишком большой — максимум 10 МБ')
  }

  const image = await loadImage(await readFile(file))
  const quality = options.quality ?? 0.82
  const maxDataLength = options.maxDataLength ?? 900_000

  const render = (level: number): string => {
    let sourceX = 0
    let sourceY = 0
    let sourceWidth = image.naturalWidth
    let sourceHeight = image.naturalHeight

    if (options.square) {
      const side = Math.min(sourceWidth, sourceHeight)
      sourceX = (sourceWidth - side) / 2
      sourceY = (sourceHeight - side) / 2
      sourceWidth = side
      sourceHeight = side
    }

    const maxWidth = options.square ? (options.squareSize ?? 192) : (options.maxWidth ?? 1280)
    const maxHeight = options.square ? (options.squareSize ?? 192) : (options.maxHeight ?? 1280)
    const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight)
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Не удалось подготовить изображение')
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height)
    return canvas.toDataURL('image/webp', level)
  }

  const levels = [quality, 0.7, 0.58, 0.45]
  let result = ''
  for (const level of levels) {
    result = render(level)
    if (result.length <= maxDataLength) return result
  }

  // Last resort: halve the dimensions once before giving up.
  const imageElement = image
  const maxWidth = options.square ? (options.squareSize ?? 192) : Math.round((options.maxWidth ?? 1280) / 2)
  const maxHeight = options.square ? (options.squareSize ?? 192) : Math.round((options.maxHeight ?? 1280) / 2)
  const scale = Math.min(1, maxWidth / imageElement.naturalWidth, maxHeight / imageElement.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(imageElement.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(imageElement.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Не удалось подготовить изображение')
  context.drawImage(imageElement, 0, 0, canvas.width, canvas.height)
  result = canvas.toDataURL('image/webp', 0.5)
  if (result.length <= maxDataLength) return result

  throw new Error('Фото слишком большое даже после сжатия — выберите другое')
}
