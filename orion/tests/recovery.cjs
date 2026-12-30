const assert = require('node:assert/strict')
const { category, rules } = require('../connection.cjs')

const guard = setTimeout(() => {
  throw Error('Playback promise never settled')
}, 3000)
global.localStorage = { getItem: () => null, setItem() {} }
async function test() {
  assert.equal(category('i1.sndcdn.com'), 'cover')
  assert.equal(category('api-widget.soundcloud.com'), 'track')
  assert.equal(category('playback.media-streaming.soundcloud.cloud', 'fetch'), 'audio')
  assert.equal(category('cf-media.sndcdn.com', 'xhr'), 'audio')
  assert.equal(category('i1.sndcdn.com.invalid'), undefined)
  assert.deepEqual(rules({ mode: 'system' }), { mode: 'system' })
  for (const mode of ['http', 'socks5']) {
    assert.equal(rules({ mode, port: 8080, host: 'remote' }).proxyRules, mode + '://127.0.0.1:8080')
  }
  for (const port of [-1, 0, 1.05, 65536, '8080', null]) assert.throws(() => rules({ mode: 'http', port }))
  assert.throws(() => rules({ mode: 'socks', port: 9999 }))

  const { CloudAudio } = await import('../src/cloudAudio.ts')
  const { matchingSounds, fromSong, queriesFor } = await import('../src/ranking.ts')
  const song = { artist: 'MACAN, Kiliana', title: 'Нас укроет ночь', duration: 0, id: 21 }
  const a = {
    id: 'sc:1',
    cloud: '1',
    artist: 'MACAN',
    uploader: 'MACAN',
    title: song.title + ' (feat. Kiliana)',
    duration: 165,
  }
  const b = { ...a, id: 'sc:2', cloud: '2', duration: 169 }
  const wrong = { ...a, artist: 'Кто-то ещё' }
  const repost = {
    ...b,
    id: 'sc:3',
    cloud: '3',
    uploader: 'Somebody',
    artist: song.artist,
    title: song.title,
  }
  const hits = [repost, a, a, b, wrong]
  assert.deepEqual(matchingSounds(song, hits), [a, b])
  assert.deepEqual(matchingSounds(song, hits, new Set(['1'])), [b, repost])
  assert.deepEqual(queriesFor(song), ['MACAN Kiliana Нас укроет ночь', 'MACAN Нас укроет ночь'])
  const collab = { artist: 'Платина & Dora', title: 'Сан Ларан', duration: 205 }
  const upload = { ...a, title: 'Сан Ларан - Platina & Dora', artist: 'Uploader', duration: 200 }
  assert.deepEqual(matchingSounds(collab, [upload]), [upload])
  assert.deepEqual(
    matchingSounds(collab, [
      { ...upload, title: 'Сан Ларан - Другой артист' },
      { ...upload, title: upload.title + ' (Remix)' },
      { ...upload, duration: 154 },
    ]),
    [],
  )
  const feat = { artist: 'Платина', title: 'Ламбо (feat. Feduk)', duration: 208 }
  const credited = { ...a, title: 'ламбо', artist: 'Платина, FEDUK', duration: 208 }
  assert.deepEqual(matchingSounds(feat, [credited]), [credited])
  const frames = new Set(),
    listeners = new Set(),
    timers = new Map()
  let n = 0
  global.document = {
    createElement: () => ({
      contentWindow: { postMessage() {} },
      remove() {
        frames.delete(this)
      },
    }),
    getElementById: () => ({
      append(frame) {
        frames.add(frame)
      },
    }),
  }
  global.window = {
    setTimeout(cb, ms) {
      timers.set(++n, { cb, ms })
      return n
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    addEventListener(_type, listener) {
      listeners.add(listener)
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener)
    },
    orion: { searchPage: async () => ({ hits, stats: { total: hits.length, available: hits.length } }) },
  }
  const fire = (frame, event, value) => {
    const id = frame.src.split('=').at(-1)
    for (const listener of [...listeners])
      listener({
        source: frame.contentWindow,
        origin: 'orion-player://embed',
        data: { orionSound: id, event, value },
      })
  }
  const idle = () => new Promise((resolve) => setImmediate(resolve))
  const signals = { status() {}, pause() {}, error() {}, end() {}, progress() {} }
  const audio = new CloudAudio(fromSong(song), signals)
  let playing = false
  const started = audio.play().then(() => (playing = true))
  await idle()
  assert.equal(audio.duration, 165)
  const first = audio.frame
  fire(first, 'ready')
  fire(first, 'play')
  fire(first, 'progress', 0)
  await idle()
  assert.equal(playing, false)
  ;[...timers.values()].find((e) => e.ms === 42000).cb()
  await idle()
  assert.equal(frames.size, 1)
  assert.equal(audio.track.id, 'catalog:21')
  assert.equal(audio.track.cloud, '2')
  fire(first, 'progress', 5)
  fire(first, 'error')
  await idle()
  assert.equal(playing, false)
  fire(audio.frame, 'ready')
  fire(audio.frame, 'progress', 0.25)
  await started
  assert.ok(playing)
  audio.dispose()
  const direct = new CloudAudio(a, signals)
  const result = assert.rejects(direct.play(), /недоступна/)
  await idle()
  fire(direct.frame, 'error')
  await idle()
  assert.equal(direct.track.cloud, '2')
  fire(direct.frame, 'error')
  await idle()
  if (direct.frame) {
    assert.equal(direct.track.cloud, '3')
    fire(direct.frame, 'error')
  }
  await result
  direct.dispose()
  const script = new CloudAudio({ ...a, direct: true }, signals)
  const failed = assert.rejects(script.play(), /плеер SoundCloud/)
  await idle()
  fire(script.frame, 'service')
  await failed
  script.dispose()
  const early = new CloudAudio(fromSong(song), signals)
  const cancelled = assert.rejects(early.play(), /Остановлено/)
  early.dispose()
  await cancelled
  await idle()
  assert.equal(frames.size + listeners.size + timers.size, 0)
  console.log('Matching, backup recording, cancellation, timeout, proxy and network categories passed')
}
test()
  .then(() => clearTimeout(guard))
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
