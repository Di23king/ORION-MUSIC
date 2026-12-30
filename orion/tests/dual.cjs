const assert = require('node:assert/strict')
const { parseResults } = require('../video.cjs')
const { category, diagnosis } = require('../connection.cjs')

async function test() {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  const { mode, searchSources, identify } = await import('../src/sources.ts')
  const { chooseVideo, rankVideos } = await import('../src/youtube.ts')
  const { restoreTrack } = await import('../src/music.ts')
  const { lastAttempt } = await import('../src/lookup.ts')
  const { fromSong } = await import('../src/ranking.ts')
  const song = { id: 123, title: 'Нас укроет ночь', artist: 'MACAN & Kiliana', duration: 165 }
  const sc = { ...song, id: 'sc:1', cloud: '1' }
  const renderer = {
    videoId: 'abcdefghijk',
    ownerText: { simpleText: 'MACAN - Topic' },
    title: { runs: [{ text: song.title }] },
    lengthText: { simpleText: '2:49' },
  }
  const payload = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: [
          { videoRenderer: renderer },
          { videoRenderer: { ...renderer, videoId: 'bad' } },
          { videoRenderer: renderer },
        ],
      },
    },
  }
  const [yt, ...extra] = parseResults('<script>var ytInitialData = ' + JSON.stringify(payload) + ';</script>')
  assert.equal(yt.duration, 169)
  assert.equal(extra.length, 0)
  assert.equal(restoreTrack(yt).video, undefined)
  const upload = { ...yt, artist: 'reupload', title: song.artist + ' — ' + song.title, video: 'lmnopqrstuv' }
  assert.equal(identify(upload).artist, song.artist)
  const clip = { ...yt, title: song.title + ' (Official Music Video)' }
  assert.deepEqual(rankVideos('MACAN Kiliana Нас укроет ночь', [upload, clip, yt]), [yt, upload])
  assert.equal(
    chooseVideo(song, [
      clip,
      { ...yt, title: song.title + ' (Remix)' },
      { ...yt, duration: 46 },
      { ...yt, artist: 'Another - Topic' },
    ]),
    undefined,
  )
  assert.equal(chooseVideo(song, [upload, yt]), yt)
  const frames = new Set(),
    handlers = new Set(),
    timers = new Map(),
    commands = []
  let serial = 0,
    source = 'auto',
    numSC = 0,
    numYT = 0
  global.localStorage = { getItem: (k) => (k === 'orion1.onlineSource' ? JSON.stringify(source) : null) }
  const searchPage = async () => {
    numSC++
    return { hits: [sc], stats: { total: 1, available: 1 } }
  }
  const videos = async () => {
    numYT++
    return [yt]
  }
  global.window = {
    orion: { videos, searchPage },
    addEventListener: (_, fn) => handlers.add(fn),
    removeEventListener: (_, fn) => handlers.delete(fn),
    setTimeout(fn, ms) {
      timers.set(++serial, { fn, ms })
      return serial
    },
    clearTimeout(key) {
      timers.delete(key)
    },
  }
  global.document = {
    createElement: () => ({
      contentWindow: {
        postMessage({ orionSound, action }) {
          commands.push([orionSound, action])
        },
      },
      remove() {
        frames.delete(this)
      },
    }),
    getElementById: () => ({
      append(el) {
        frames.add(el)
      },
    }),
  }
  const idle = () => new Promise((r) => setImmediate(r))
  function send(frame, event, value) {
    assert.ok(frame)
    const id = (frame.className === 'yt-frame' ? 'yt:' : '') + frame.src.split('=').pop()
    for (const fn of [...handlers])
      fn({
        origin: 'orion-player://embed',
        source: frame.contentWindow,
        data: { orionSound: id, event, value, code: 150 },
      })
  }
  const signals = { status() {}, pause() {}, end() {}, error() {}, progress() {} }
  function clean(audio) {
    audio.dispose()
    assert.equal(frames.size + handlers.size + timers.size, 0)
  }
  assert.equal(mode(), 'soundcloud')
  const audio = new CloudAudio(fromSong(song), signals, 2)
  await idle()
  assert.equal(frames.size, 1)
  send(audio.frame, 'ready', song.duration)
  assert.ok(!commands.some((c) => c[1] === 'play'))
  const playing = audio.play()
  send(audio.frame, 'play')
  send(audio.frame, 'seek', 15)
  send(audio.frame, 'progress', 15)
  assert.ok(audio.paused)
  send(audio.frame, 'progress', 15.3)
  await playing
  assert.ok(!audio.paused)
  assert.ok(Object.values(lastAttempt().times).every((x) => x >= 0))
  assert.equal(lastAttempt().cache, 'Готовый виджет')
  assert.match(diagnosis(lastAttempt()).join(' '), /SoundCloud/)
  clean(audio)
  source = 'youtube'
  assert.deepEqual(await searchSources('MACAN', mode(), () => {}), [sc])
  assert.equal(numYT, 0)
  assert.ok(numSC > 0)
  console.log('Legacy migration, SoundCloud-only playback and paused preparation passed')
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
