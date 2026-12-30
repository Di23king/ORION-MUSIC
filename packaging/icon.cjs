// Render the ORION orbit mark to a multi-size, 32-bit Windows icon.
const fs = require('node:fs')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
function pixel(x, y) {
  const r = Math.hypot(x, y)
  const edge = Math.hypot(Math.max(0, Math.abs(x) - 0.53), Math.max(0, Math.abs(y) - 0.53))
  if (edge > 0.44) return
  const halo = Math.max(0, 1 - Math.hypot(x + 0.42, y + 0.5) * 0.64)
  const a = 0.83 * x - 0.56 * y,
    b = 0.56 * x + 0.83 * y
  const orbit = Math.abs(Math.hypot(a / 0.85, b / 0.28) - 1)
  if (orbit < 0.086 && (b > 0 || r > 0.48)) return [137, 230, 255]
  if (Math.abs(r - 0.48) < 0.091) return [248, 246, 255]
  if (Math.hypot(x - 0.57, y + 0.43) < 0.112) return [149, 238, 255]
  return [36 + halo * 114, 21 + halo * 52, 63 + halo * 168]
}
const frames = sizes.map((size, i) => {
  const buf = Buffer.alloc(40 + 4 * size * size + Math.ceil(size / 32) * 4 * size)
  buf.writeUInt32LE(40, 0)
  buf.writeUInt32LE(size, 4)
  buf.writeUInt32LE(size * 2, 8)
  buf.writeUInt16LE(1, 12)
  buf.writeUInt16LE(32, 14)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let count = 0,
        r = 0,
        g = 0,
        b = 0
      for (let n = 0; n < 16; n++) {
        const c = pixel(
          (2 * (x + ((n % 4) + 0.5) / 4)) / size - 1,
          (2 * (y + (Math.floor(n / 4) + 0.5) / 4)) / size - 1,
        )
        if (c) {
          count++
          r += c[0]
          g += c[1]
          b += c[2]
        }
      }
      const p = 40 + 4 * ((size - y - 1) * size + x)
      if (count) buf.set([b / count, g / count, r / count, (255 * count) / 16], p)
    }
  const slot = 6 + 16 * i
  header[slot] = header[slot + 1] = size % 256
  header.writeUInt16LE(1, slot + 4)
  header.writeUInt16LE(32, slot + 6)
  header.writeUInt32LE(buf.length, slot + 8)
  header.writeUInt32LE(offset, slot + 12)
  offset += buf.length
  return buf
})
fs.writeFileSync('orion/orion.ico', Buffer.concat([header, ...frames]))
