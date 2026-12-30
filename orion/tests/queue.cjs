const test = require('node:test')
const assert = require('node:assert/strict')
const { profile } = require('../portraits.cjs')
const { embedUrl, embedded } = require('../cloud.cjs')
const tracks = ['a', 'b', 'c'].map((id, i) => ({
  id,
  artist: 'Мой артист',
  title: 'Песня ' + id,
  cloud: String(100 + i),
  duration: 180,
}))
const [a, b, c] = tracks
const state = { queue: tracks, current: a, pos: 22, duration: 180 }
const memory = new Map()
global.localStorage = { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) }
test('очередь, следующий, перемещение и восстановление без автозапуска', async () => {
  const { moveItem, enqueue, saveQueue, loadQueue, shuffle } = await import('../src/library.ts')
  assert.deepEqual(moveItem(tracks, 2, 1), [a, c, b])
  assert.deepEqual(enqueue(state, [a, c], true), [a, c, b])
  assert.deepEqual(enqueue(state, [b, b]), [a, c, b])
  assert.equal(new Set(shuffle(tracks)).size, 3)
  saveQueue(state)
  const restored = loadQueue({ playing: false, queue: [] })
  assert.equal(restored.pos, 22)
  assert.equal(restored.playing, false)
  assert.equal(restored.current.id, 'a')
  assert.equal(restored.queue.length, 3)
})
test('импорт ограничивает типы и диапазоны, пути и ID', async () => {
  const { parseBackup } = await import('../src/library.ts')
  const payload = {
    format: 'orion-1',
    playlists: [{ name: 'Тест', tracks: [a, a] }],
    settings: { look: { accent: '#112233', mode: 'dark', artwork: 'silk' }, volume: 3, sound: { fade: 55 } },
  }
  const parsed = parseBackup(JSON.stringify(payload))
  assert.equal(parsed.playlists[0].tracks.length, 1)
  assert.equal(parsed.settings.volume, 1)
  assert.equal(parsed.settings.sound.fade, 12)
  payload.playlists[0].tracks = [{ ...a, local: true, id: '../file.wav' }]
  assert.throws(() => parseBackup(JSON.stringify(payload)))
  assert.throws(() => parseBackup('{"format":"no"}'))
})
test('частичные совпадения, ё, перестановка и пропуск буквы', async () => {
  const { matches } = await import('../src/library.ts')
  assert.equal(matches('Тёмная ночь', 'темн ноч'), true)
  assert.equal(matches('OsamaSon Habits', 'osamason hbits'), true)
  assert.equal(matches('Playboi Carti', 'carti palyboi'), true)
  assert.equal(matches('OsamaSon Habits', 'несуществующий'), false)
})
test('oEmbed принимает только публичные ссылки и точное имя владельца', async () => {
  const url = 'https://soundcloud.com/osamason'
  const author = {
    author_name: 'osamason',
    author_url: url,
    thumbnail_url: 'https://i1.sndcdn.com/avatars-good-t500x500.jpg',
    html: 'https://api.soundcloud.com/users/234',
  }
  assert.equal(profile(author, 'OsamaSon', url).url, author.thumbnail_url)
  assert.equal(profile(author, 'Другое имя', url), undefined)
  assert.equal(
    profile({ ...author, thumbnail_url: 'https://i1.sndcdn.com/artworks-123.jpg' }, 'OsamaSon', url),
    undefined,
  )
  assert.throws(() => embedUrl(url + '?secret_token=example'))
  assert.throws(() => embedUrl('https://soundcloud.com.invalid/a/b'))
  const hit = embedded(
    {
      ...author,
      title: 'Habits by osamason',
      html: 'https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F2184739619&x=1',
    },
    url + '/habits',
  ).hits[0]
  assert.equal(hit.cloud, '2184739619')
  assert.equal(hit.verifyDuration, true)
  const { chooseSound } = await import('../src/ranking.ts')
  assert.equal(chooseSound({ artist: 'OsamaSon', title: 'Habits', duration: 200 }, [hit]), hit)
  assert.equal(chooseSound({ artist: 'Другой', title: 'Habits', duration: 200 }, [hit]), undefined)
})
test('дедупликация, отмена и свободный слот для клика', async () => {
  const { Pool } = await import('../src/requests.ts')
  let running = 0,
    peak = 0
  const started = [],
    jobs = new Map(),
    cancelled = []
  const pool = new Pool(3, (id) => cancelled.push(id))
  const run = (name) => () =>
    new Promise((resolve) => {
      started.push(name)
      peak = Math.max(peak, ++running)
      jobs.set(name, () => {
        running--
        resolve(name)
      })
    })
  const abort = new AbortController()
  const a = pool.request('a', 2, abort.signal, run('a')).catch((e) => e.name)
  const twin = pool.request('a', 0, undefined, run('dup'))
  const b = pool.request('b', 2, undefined, run('b'))
  const c = pool.request('c', 2, undefined, run('c'))
  const click = pool.request('user', 0, undefined, run('user'))
  abort.abort()
  await new Promise(setImmediate)
  assert.deepEqual(started, ['a', 'b', 'user'])
  assert.equal(cancelled.length, 0)
  jobs.get('a')()
  jobs.get('b')()
  jobs.get('user')()
  await new Promise(setImmediate)
  jobs.get('c')()
  assert.equal(peak, 3)
  assert.deepEqual(await Promise.all([a, twin, b, c, click]), ['AbortError', 'a', 'b', 'c', 'user'])
})
test('временный сбой не удаляет кэш подтверждённого источника', async () => {
  const { OnlineSources, remember } = await import('../src/sources.ts')
  const { newInfo } = await import('../src/lookup.ts')
  remember(a)
  const original = memory.get('orion.playbackCache.v1')
  const resolver = new OnlineSources({ ...a, cloud: undefined }, newInfo())
  const next = await resolver.next(
    () => true,
    () => {},
  )
  assert.equal(next.cloud, a.cloud)
  resolver.cancel()
  assert.equal(memory.get('orion.playbackCache.v1'), original)
})

test('импорт не прикрепляет к записи каталога посторонний ID плеера', async () => {
  const { parseBackup } = await import('../src/library.ts')
  const input = {
    format: 'orion-1',
    playlists: [
      {
        name: 'Проверка',
        tracks: [
          { ...a, id: 'catalog:777', lookup: { id: 5, artistId: 7, duration: 185 } },
          { ...b, id: 'catalog:999' },
        ],
      },
    ],
  }
  const [catalog, publicTrack] = parseBackup(JSON.stringify(input)).playlists[0].tracks
  assert.equal(catalog.id, 'catalog:5')
  assert.equal(catalog.cloud, undefined)
  assert.equal(publicTrack.id, 'sc:' + b.cloud)
})
