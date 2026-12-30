const test = require('node:test')
const assert = require('node:assert/strict')
const { parseTags, artwork } = require('../local.cjs')
const u32 = (n, le = false) => {
  const b = Buffer.alloc(4)
  if (le) b.writeUInt32LE(n)
  else b.writeUInt32BE(n)
  return b
}
const id3 = (code, payload) =>
  Buffer.concat([Buffer.from(code), u32(payload.length), Buffer.alloc(2), payload])
const image = Buffer.from('89504e470d0a1a0a', 'hex')
test('ID3v2.3 — название, артист, обложка, безопасное усечение', async () => {
  const text = (code, name) => id3(code, Buffer.concat([Buffer.of(3), Buffer.from(name)]))
  const payload = Buffer.concat([
    text('TIT2', 'Песня'),
    text('TPE1', 'Артист'),
    id3('APIC', Buffer.concat([Buffer.of(0), Buffer.from('image/png\0'), Buffer.of(3, 0), image])),
  ])
  const file = Buffer.concat([Buffer.from('ID3'), Buffer.of(3, 0, 0), u32(payload.length), payload])
  const tags = parseTags(file)
  assert.equal(tags.title, 'Песня')
  assert.equal(tags.artist, 'Артист')
  assert.equal(tags.picture.type, 'image/png')
  assert.deepEqual(tags.picture.bytes, image)
  for (let n = 0; n < file.length; n++) assert.doesNotThrow(() => parseTags(file.subarray(0, n)))
  assert.equal((await artwork('../invalid')).status, 404)
})
test('FLAC — Vorbis comments и ограничение длины блока', () => {
  const field = Buffer.from('GENRE=Ambient')
  const payload = Buffer.concat([u32(0), u32(1, true), u32(field.length, true), field])
  const header = Buffer.from('fLaC')
  const file = Buffer.concat([header, Buffer.of(132, 0, 0, payload.length), payload])
  assert.equal(parseTags(file).genre, 'Ambient')
  for (let n = 0; n < file.length; n++) assert.doesNotThrow(() => parseTags(file.subarray(0, n)))
  assert.equal(parseTags(Buffer.concat([header, Buffer.of(6, 255, 255, 255)])).picture, undefined)
})
