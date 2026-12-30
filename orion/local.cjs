// Read bounded ID3v2 or FLAC metadata only from files registered in the native chooser.
const fs = require('node:fs/promises')
const limit = 4 * 1024 * 1024
const cache = new Map()
function image(bytes) {
  if (bytes.length > limit) return
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { bytes, type: 'image/jpeg' }
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { bytes, type: 'image/png' }
}
function syncsafe(data, i) {
  return (
    (data[i] & 127) * 2097152 + (data[i + 1] & 127) * 16384 + (data[i + 2] & 127) * 128 + (data[i + 3] & 127)
  )
}
function tagText(data) {
  const encoding = ['windows-1252', 'utf-16le', 'utf-16be', 'utf-8'][data[0]]
  if (!encoding) return ''
  return new TextDecoder(data[0] === 1 && data[1] === 254 ? 'utf-16be' : encoding)
    .decode(data.subarray(1, 1025))
    .split('\0')[0]
    .trim()
    .slice(0, 200)
}
function parseTags(data) {
  const tags = Object.create(null)
  const magic = data.toString('ascii', 0, 4)
  if (magic.startsWith('ID3') && [3, 4].includes(data[3]) && !(data[5] & 0xc0)) {
    const end = Math.min(data.length, syncsafe(data, 6) + 10)
    for (let i = 10; i + 10 <= end; ) {
      const code = data.toString('ascii', i, i + 4)
      const size = data[3] === 4 ? syncsafe(data, i + 4) : data.readUInt32BE(i + 4)
      if (!size || size > end - i - 10) break
      const body = data.subarray(i + 10, i + 10 + size)
      i += 10 + size
      const field = { TIT2: 'title', TPE1: 'artist', TCON: 'genre', TLEN: 'duration' }[code]
      if (field) {
        const value = tagText(body)
        if (field === 'duration') {
          if (/^\d{1,10}$/.test(value)) tags.duration = Math.round(Number(value) / 1000)
        } else if (value) tags[field] = value
      }
      if (code === 'APIC') {
        const type = body.indexOf(0, 1) + 1
        if (!type || ![0, 3].includes(body[type])) continue
        const width = body[0] === 1 || body[0] === 2 ? 2 : 1
        let j = type + 1
        while (j + width <= body.length && (body[j] || (width === 2 && body[j + 1]))) j += width
        tags.picture = image(body.subarray(j + width))
      }
    }
  } else if (magic === 'fLaC') {
    for (let i = 4; i + 4 <= data.length; ) {
      const kind = data[i] & 127,
        last = data[i] & 128
      const size = data.readUIntBE(i + 1, 3)
      if (size > data.length - i - 4) break
      const body = data.subarray(i + 4, i + 4 + size)
      i += size + 4
      if (kind === 0 && size >= 18) {
        const rate = body.readUIntBE(10, 3) >>> 4
        if (rate) tags.duration = Math.round(((body[13] & 15) * 4294967296 + body.readUInt32BE(14)) / rate)
      }
      if (kind === 4 && size >= 8) {
        let j = 4 + body.readUInt32LE(0)
        if (j + 4 > size) break
        const count = Math.min(body.readUInt32LE(j), 1024)
        j += 4
        for (let n = 0; n < count && j + 4 <= size; n++) {
          const len = body.readUInt32LE(j)
          j += 4
          if (len > size - j) break
          const m = /^(TITLE|ARTIST|GENRE)=(.+)$/i.exec(body.toString('utf8', j, j + Math.min(len, 800)))
          if (m) tags[m[1].toLowerCase()] = m[2].trim().slice(0, 200)
          j += len
        }
      }
      if (kind === 6 && size >= 32 && [0, 3].includes(body.readUInt32BE(0))) {
        let j = 8 + body.readUInt32BE(4)
        if (j + 4 > size) break
        j += 4 + body.readUInt32BE(j) + 16
        if (j + 4 > size) break
        const len = body.readUInt32BE(j)
        if (j + 4 + len <= size) tags.picture = image(body.subarray(j + 4, j + 4 + len))
      }
      if (last) break
    }
  }
  return tags
}
async function scan(name) {
  if (!/\.(mp3|flac)$/i.test(name)) return {}
  const file = await fs.open(name, 'r')
  try {
    const head = Buffer.alloc(10)
    await file.read(head, 0, 10, 0)
    let size = 0
    if (head.toString('ascii', 0, 3) === 'ID3') size = 10 + syncsafe(head, 6)
    if (head.toString('ascii', 0, 4) === 'fLaC') {
      const block = Buffer.alloc(4)
      size = 4
      while (size <= limit) {
        if ((await file.read(block, 0, 4, size)).bytesRead !== 4) break
        size += 4 + block.readUIntBE(1, 3)
        if (block[0] & 128) break
      }
    }
    if (!size) return {}
    const buf = Buffer.alloc(Math.min(limit, size))
    const { bytesRead } = await file.read(buf, 0, buf.length, 0)
    return parseTags(buf.subarray(0, bytesRead))
  } finally {
    await file.close()
  }
}
async function enrich(item, file) {
  if (!file) return item
  const { picture, ...tags } = await scan(file).catch(() => ({}))
  if (picture) {
    if (cache.size >= 8) cache.delete(cache.keys().next().value)
    cache.set(item.id, picture)
  }
  return { ...item, ...tags, cover: picture ? 'orion-track://art/' + item.id : undefined }
}
async function artwork(id, file) {
  if (!file) return new Response(null, { status: 404 })
  const picture = cache.get(id) || (await scan(file).catch(() => ({}))).picture
  if (!picture) return new Response(null, { status: 404 })
  return new Response(picture.bytes, {
    headers: {
      'Content-Type': picture.type,
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    },
  })
}
module.exports = { enrich, artwork, parseTags }
