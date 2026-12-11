// Draws the app icon (a white ✻ on a light blue rounded square) and writes
// resources/icon.png (256 px) and resources/icon.ico (16–256 px).
// Plain Node, no packages: run with `node scripts/make-icon.mjs`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

// Colors: a light blue square, top to bottom, with a white mark. ICON_COLORS can
// override them as JSON {"top","bottom","border","mark"} (hex), to try other looks.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const COLORS = {
  top: '#bcd6f3',
  bottom: '#86aedd',
  border: '#6f99cc',
  mark: '#ffffff',
  ...JSON.parse(process.env.ICON_COLORS ?? '{}')
}
const TOP = hex(COLORS.top)
const BOTTOM = hex(COLORS.bottom)
const BORDER = hex(COLORS.border)
const MARK = hex(COLORS.mark)
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

/** Distance from point p to the segment a–b, and how far along it (0–1) the closest point is. */
function segment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return [Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t]
}

/** Color of a point in a 1×1 icon (coordinates 0–1), or null if outside. */
function shade(x, y) {
  // Rounded square.
  const r = 0.22
  const qx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0)
  const qy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0)
  const d = Math.hypot(qx, qy) - r
  if (d > 0) return null
  // Eight petals that widen toward their tips, like ✻.
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + Math.PI / 8
    const tipX = 0.5 + Math.cos(a) * 0.29
    const tipY = 0.5 + Math.sin(a) * 0.29
    const [dist, t] = segment(x, y, 0.5, 0.5, tipX, tipY)
    if (dist < 0.022 + 0.05 * t) return MARK
  }
  return d > -0.012 ? BORDER : mix(TOP, BOTTOM, y)
}

/** RGBA pixels for one size, with 4×4 supersampling for smooth edges. */
function render(size) {
  const px = Buffer.alloc(size * size * 4)
  const n = 4
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const c = shade((x + (sx + 0.5) / n) / size, (y + (sy + 0.5) / n) / size)
          if (!c) continue
          r += c[0]; g += c[1]; b += c[2]; a++
        }
      }
      const i = (y * size + x) * 4
      if (a) {
        px[i] = r / a; px[i + 1] = g / a; px[i + 2] = b / a
        px[i + 3] = (a / (n * n)) * 255
      }
    }
  }
  return px
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function png(size) {
  const px = render(size)
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * One icon image as a 32-bit bitmap (BITMAPINFOHEADER + bottom-up BGRA + empty AND mask),
 * the form every Windows API reads. PNG inside .ico is only safe for the 256 px size.
 */
function dib(size) {
  const px = render(size)
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // image + mask
  header.writeUInt16LE(1, 12) // planes
  header.writeUInt16LE(32, 14) // bits per pixel
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = (y * size + x) * 4
      const dst = ((size - 1 - y) * size + x) * 4
      pixels[dst] = px[src + 2]
      pixels[dst + 1] = px[src + 1]
      pixels[dst + 2] = px[src]
      pixels[dst + 3] = px[src + 3]
    }
  }
  const mask = Buffer.alloc((Math.ceil(size / 32) * 4) * size)
  return Buffer.concat([header, pixels, mask])
}

/** An .ico with bitmaps for the small sizes and a PNG for 256 px. */
function ico(sizes) {
  const images = sizes.map((s) => (s >= 256 ? png(s) : dib(s)))
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i
    header[e] = s >= 256 ? 0 : s
    header[e + 1] = s >= 256 ? 0 : s
    header.writeUInt16LE(1, e + 4) // planes
    header.writeUInt16LE(32, e + 6) // bits per pixel
    header.writeUInt32LE(images[i].length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += images[i].length
  })
  return Buffer.concat([header, ...images])
}

// ICON_OUT writes somewhere else (a folder path), for trying colors without replacing the icon.
const dir = process.env.ICON_OUT ? pathToFileURL(`${process.env.ICON_OUT}/`) : new URL('../resources/', import.meta.url)
mkdirSync(dir, { recursive: true })
writeFileSync(new URL('icon.png', dir), png(256))
writeFileSync(new URL('icon.ico', dir), ico([16, 20, 24, 32, 40, 48, 64, 128, 256]))
console.log(`wrote icon.png and icon.ico in ${dir.pathname}`)
