import type { ImageAttachment } from '../../shared/types'

export type PendingImage = { id: string; url: string; attachment: ImageAttachment }

/** Claude reads images best at up to about 1568 px on the long side; larger ones are scaled down. */
const MAX_SIDE = 1568
/** The API's limit is 5 MB per image (base64); stay well under it. */
const MAX_BYTES = 3.5 * 1024 * 1024
const SUPPORTED = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

const readAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read the image'))
    img.src = url
  })

let counter = 0

/** Turns a pasted or dropped image file into an attachment, scaled down if needed. */
export async function imageFromFile(file: File): Promise<PendingImage> {
  let url = await readAsDataUrl(file)
  const img = await loadImage(url)
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const needsResize = scale < 1 || file.size > MAX_BYTES || !SUPPORTED.includes(file.type)

  if (needsResize) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    // Screenshots stay sharp as PNG; fall back to JPEG when PNG is too big.
    url = canvas.toDataURL('image/png')
    if (url.length * 0.75 > MAX_BYTES) url = canvas.toDataURL('image/jpeg', 0.88)
  }

  const [, mediaType, data] = /^data:([^;]+);base64,(.*)$/s.exec(url) ?? []
  return {
    id: `img${++counter}`,
    url,
    attachment: { mediaType: mediaType as ImageAttachment['mediaType'], data }
  }
}

/** Image files from a paste or drop, if any. */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return []
  return [...data.files].filter((f) => f.type.startsWith('image/'))
}
