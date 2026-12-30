const test = require('node:test')
const assert = require('node:assert/strict')
const memory = new Map()
global.localStorage = { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) }
test('LRC, смещение, несколько отметок и обычный текст', async () => {
  const { parseLyrics, lineAt } = await import('../src/lrc.ts')
  const rows = parseLyrics('[ar:Artist]\r\n[offset:+120]\n[00:02.12][00:12.120]A\n[00:06.12]B')
  assert.deepEqual(
    rows.map((x) => x.at),
    [2, 6, 12],
  )
  assert.equal(lineAt(rows, 1.9), -1)
  assert.equal(lineAt(rows, 12), 2)
  assert.equal(lineAt(rows, 6.1), 1)
  assert.equal(lineAt(parseLyrics('A\nB'), 8), -1)
  assert.equal(parseLyrics('A\nB').length, 2)
})
test('Регион и фильтрация соседнего релиза', () => {
  const { market, rememberMarket, albumRows } = require('../catalog.cjs')
  const id = 6851359024
  rememberMarket('album', id, 'ru')
  assert.equal(market('album', id), 'ru')
  assert.equal(market('artist', 'Платина'), 'ru')
  const t = { collectionId: id, trackId: 10, artistName: 'Автор', trackName: 'Трек', kind: 'song' }
  assert.equal(albumRows(id, [t, { ...t, trackId: 12, collectionId: 44 }, t]).length, 1)
})
test('Индекс сохраняет проверку и отделяет ISRC и версии', async () => {
  const { hydrate, confirmed } = await import('../src/records.ts')
  const { chooseSound } = await import('../src/ranking.ts')
  const song = { artist: 'Artist', title: 'Title', duration: 180, isrc: 'ABC123' }
  const row = { ...song, cloud: '11', id: 'sc:11', permalink: 'https://soundcloud.com/artist/title' }
  const item = { ...song, id: 'catalog:22', lookup: song }
  assert.equal(hydrate(item).cloud, undefined)
  confirmed(row)
  assert.equal(hydrate(item).cloud, '11')
  assert.ok(hydrate(item).verifiedAt)
  assert.equal(chooseSound(song, [{ ...row, isrc: 'DEF222' }]), undefined)
  assert.equal(chooseSound(song, [{ ...row, title: 'Title (Live)' }]), undefined)
  assert.equal(hydrate({ ...item, duration: 50, lookup: { ...song, duration: 50 } }).cloud, undefined)
})
test('Волна исключает скрытые и понижает недавние', async () => {
  const { wave, mark } = await import('../src/wave.ts')
  const tracks = ['A', 'B', 'C'].map((id) => ({ id, title: id, artist: id, duration: 150 }))
  mark(tracks[0], { hidden: true })
  const q = wave(tracks, [], [tracks[1]], [], [], Date.now())
  assert.deepEqual(
    q.map((x) => x.id),
    ['C', 'B'],
  )
})
test('MusicBrainz отклоняет неоднозначную запись', () => {
  const { exactRecording } = require('../providers.cjs')
  const row = { title: 'One', length: 180000, 'artist-credit': [{ name: 'Artist' }] }
  assert.equal(exactRecording([row], 'Artist', 'One', 180), row)
  assert.equal(exactRecording([row, row], 'Artist', 'One', 180), undefined)
  assert.equal(exactRecording([row], 'Artist', 'One', 20), undefined)
})

test('Публичная ссылка без токена проходит oEmbed и не подтверждается до запуска', async () => {
  const { searchSources } = await import('../src/sources.ts')
  const { recordings } = await import('../src/records.ts')
  const song = { artist: 'Artist Key', title: 'Real song', duration: 124, id: 37, artistId: 11 }
  const before = recordings().length
  const calls = []
  global.window = {
    orion: {
      metadata: async () => [song],
      searchPage: async (q, general, id, link) => {
        calls.push(link)
        if (!link) return { requiresAccess: true, hits: [], stats: {} }
        return {
          hits: [
            {
              id: 'sc:999',
              cloud: '999',
              artist: song.artist,
              title: song.title,
              permalink: link,
              duration: 0,
              verifyDuration: true,
            },
          ],
          stats: {},
        }
      },
    },
  }
  const hits = await searchSources('Artist Key Real song', 'soundcloud', () => {})
  assert.equal(calls.length, 2)
  assert.equal(hits[0].permalink, 'https://soundcloud.com/artistkey/real-song')
  assert.equal(hits[0].verifyDuration, true)
  assert.equal(recordings().length, before)
})

test('Участники релиза совпадают по ID или отдельному имени', () => {
  const { belongs } = require('../catalog.cjs')
  const track = { artist: 'Другой & VILLIAN', artistId: 5, title: 'Дуэт' }
  assert.equal(belongs(track, 11, 'VILLIAN'), true)
  assert.equal(belongs({ ...track, artist: 'NotVillian' }, 11, 'VILLIAN'), false)
  assert.equal(belongs({ ...track, artist: 'Другой', title: 'Песня (feat. VILLIAN)' }, 11, 'VILLIAN'), true)
  assert.equal(belongs(track, 5, 'Another'), true)
})
test('Связь релиза требует точного ID и единственного публичного сета', () => {
  const { linkedSet } = require('../providers.cjs')
  const row = {
    status: 'Official',
    relations: [
      'https://music.apple.com/ru/album/1836427637',
      'https://soundcloud.com/kaiangel-9mice/sets/kai-angel-damage',
    ].map((resource) => ({ url: { resource } })),
  }
  assert.deepEqual(linkedSet(row, 1836427637), { handle: 'kaiangel-9mice', slug: 'kai-angel-damage' })
  assert.equal(linkedSet(row, 1), undefined)
  assert.equal(linkedSet({ ...row, status: 'Bootleg' }, 1836427637), undefined)
  assert.equal(linkedSet({ ...row, relations: [...row.relations, row.relations[1]] }, 1836427637), undefined)
})
test('Предпросмотр и неподходящая версия не считаются записью', async () => {
  const { chooseSound } = await import('../src/ranking.ts')
  const { recordingLinks } = await import('../src/sources.ts')
  const song = { artist: 'Kai Angel & 9mice', title: 'Track (feat. Artist)', duration: 159 }
  const hit = { artist: 'Kai Angel', title: 'TRACK', cloud: '32', duration: 161 }
  assert.equal(chooseSound(song, [hit]), hit)
  assert.equal(chooseSound(song, [{ ...hit, title: 'TRACK (snippet)' }]), undefined)
  assert.equal(chooseSound(song, [{ ...hit, title: 'TRACK (live)' }]), undefined)
  assert.equal(chooseSound(song, [{ ...hit, duration: 30 }]), undefined)
  assert.ok(recordingLinks(song).includes('https://soundcloud.com/kaiangel-9mice/track'))
})
test('Временная ошибка исключает трек только на период ожидания', async () => {
  const { wave, mark } = await import('../src/wave.ts')
  const song = { id: 'retry-later', title: 'One', duration: 10, artist: 'A' }
  const now = Date.now()
  mark(song, { reason: 'Проверь подключение', at: now })
  assert.equal(wave([song], [], [], [], [], now + 50000).length, 0)
  assert.equal(wave([song], [], [], [], [], now + 100000).length, 1)
})
test('Разрешены только нужные узлы Wikimedia и адрес оригинала релиза', async () => {
  const { safeCover } = await import('../src/music.ts')
  const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/test.jpg'
  assert.equal(safeCover(thumb), thumb)
  assert.equal(safeCover(thumb.replace('.org/', '.org.invalid/')), undefined)
  assert.equal(safeCover('https://coverartarchive.org/other/path'), undefined)
})

test('CSV и JSON, экранирование, длительность и дедупликация', async () => {
  const { parseList, playlistLink } = await import('../src/importList.ts')
  const a = parseList(
    'Track Name,Artist Name(s),Duration (ms),ISRC\n"One, two",B,120000,ABC\nAnother,B,130000,ABC',
  )
  assert.equal(a.tracks.length, 1)
  assert.equal(a.tracks[0].duration, 120)
  assert.equal(a.tracks[0].title, 'One, two')
  const b = parseList(
    JSON.stringify({
      playlist: { title: 'Тест', tracks: [{ title: 'Песня', artists: [{ name: 'Я' }], durationMs: 45000 }] },
    }),
  )
  assert.equal(b.tracks[0].artist, 'Я')
  assert.equal(b.tracks[0].duration, 45)
  assert.throws(() => playlistLink('https://youtube.com.other.example/?list=fake'))
  assert.equal(playlistLink('https://music.youtube.com/playlist?list=PLabcdefgh').youtube, 'PLabcdefgh')
  assert.equal(playlistLink('https://soundcloud.com/artist/sets/first').album, 'first')
})
test('Исключение работает между каталогами, сохраняется и отменяется', async () => {
  const { wave, mark } = await import('../src/wave.ts')
  const a = { id: 'hidden1', artist: 'Artist', title: 'Track', duration: 120, isrc: 'XY123' }
  const b = { ...a, id: 'hidden2', title: 'TRACK!' }
  mark(a, { hidden: true })
  assert.ok(memory.get('orion11.feedback').includes('hidden1'))
  assert.equal(wave([b], [], [], [], [], Date.now()).length, 0)
  mark(b, { hidden: false })
  assert.equal(wave([a, b], [], [], [], [], Date.now()).length, 1)
})

test('Публичный VK и код виджета без исполнения HTML', async () => {
  const { playlistLink } = await import('../src/importList.ts')
  for (const input of [
    '<div id="vk_playlist_524115407_146"></div>',
    'https://vk.ru/music/playlist/524115407_146',
    'https://m.vk.com/audio?act=audio_playlist524115407_146',
  ])
    assert.equal(playlistLink(input).vk, '524115407_146')
  assert.throws(() => playlistLink('https://vk.ru.example/music/playlist/1_2'))
})
test('Связь скорости и высоты в обе стороны', async () => {
  const { initial, tune } = await import('../src/sound.ts')
  assert.equal(tune(initial, 'speed', 2).pitch, 12)
  assert.equal(tune(initial, 'pitch', -12).speed, 0.5)
  assert.equal(tune({ ...initial, linked: false }, 'pitch', 5).speed, 1)
})

test('Текст без длительности, другой релиз, шум в названии, защита от чужого артиста', async () => {
  const { clean, choose, find } = require('../lyrics.cjs')
  const song = clean({ artist: 'Группа - Topic', title: 'Группа — Песня (Official Video)', album: 'Сборник' })
  const item = {
    artistName: 'Группа',
    trackName: 'Песня',
    albumName: 'Сингл',
    duration: 179,
    syncedLyrics: '[00:02.30]Строчка первая\n[00:04.25]Вторая строка',
  }
  assert.equal(choose([item], song), item.syncedLyrics)
  assert.equal(choose([{ ...item, artistName: 'Другая группа' }], song), undefined)
  assert.equal(choose([item], { ...song, duration: 210 }), undefined)
  assert.equal(choose([{ ...item, syncedLyrics: '[00:00.00]...' }], song), undefined)
  let n = 0
  const result = await find(song, async () => {
    if (!n++) throw Error('offline')
    return [item]
  })
  assert.equal(n, 2)
  assert.equal(result, item.syncedLyrics)
})
