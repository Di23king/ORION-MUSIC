const assert = require('node:assert/strict')
const { searchUrl, parseCloud } = require('../cloud.cjs')
const { parseChart } = require('../chart.cjs')
async function test() {
  const { restoreLibrary, source, provider, toggle } = await import('../src/music.ts')
  const { recordingQuery, chooseSound, rankSounds, fromSong } = await import('../src/ranking.ts')
  const item = { kind: 'songs', id: '17', artistId: '33', artistName: 'Artist', name: 'A Song' }
  const songs = parseChart({
    feed: { results: [null, item, item, { ...item, id: 'oops' }, { ...item, name: '' }] },
  })
  assert.equal(songs.length, 1)
  assert.equal(fromSong(songs[0]).id, 'catalog:17')
  assert.throws(() => parseChart({ feed: { results: [] } }))
  assert.throws(() => parseCloud('invalid'))
  assert.throws(() => searchUrl(' '))
  assert.equal(new URL(searchUrl('А & Б')).searchParams.get('q'), 'А & Б')
  const raw = {
    id: 1234,
    kind: 'track',
    streamable: true,
    sharing: 'public',
    public: true,
    policy: 'ALLOW',
    state: 'finished',
    embeddable_by: 'all',
    duration: 118465,
    full_duration: 118465,
    title: 'LIPSTICK',
    publisher_metadata: { artist: 'Kai Angel & 9mice' },
    artwork_url: 'https://example.invalid/cover.jpg',
  }
  const cases = [
    {},
    { public: false },
    { policy: 'BLOCK' },
    { streamable: false },
    { embeddable_by: 'me' },
    { duration: 30000 },
    { sharing: 'private' },
  ]
  const tracks = cases.map((o, i) => ({ data: { ...raw, id: raw.id + i, ...o } }))
  const hits = parseCloud(tracks)
  assert.equal(hits.length, 1)
  const hit = hits[0]
  assert.equal(hit.cover, undefined)
  assert.equal(hit.duration, 118)
  assert.equal(hit.cloud, '1234')
  const old = {
    id: 'legacy',
    artist: 'user name',
    title: 'Kai Angel, 9mice - LIPSTICK',
    duration: 118,
    cover: 'https://example.invalid/old.jpg',
  }
  const file = { id: 'file-id', artist: 'A', title: 'File', local: true, duration: 0 }
  const clip = {
    id: 'yt:aaaaaaaaaaa',
    video: 'aaaaaaaaaaa',
    title: 'Playboi Carti - Magnolia (Official Audio)',
    artist: 'Uploader',
    duration: 181,
  }
  const list = [old, file, clip, hit]
  const likes = restoreLibrary('favorites', list)
  const [song] = likes
  assert.equal(song.id, old.id)
  assert.equal(song.title, 'LIPSTICK')
  assert.equal(song.cover, undefined)
  assert.equal(song.lookup.duration, 118)
  assert.equal(provider(song), 'Подобрать')
  assert.throws(() => source(song))
  assert.throws(() => source(old))
  assert.equal(likes[1], file)
  assert.equal(likes[2].lookup.artist, 'Playboi Carti')
  assert.equal(likes[2].lookup.title, 'Magnolia')
  assert.equal(likes[2].video, undefined)
  assert.equal(likes[3], hit)
  assert.equal(source(file), 'orion-track://library/file-id')
  assert.deepEqual(restoreLibrary('recent', likes), likes)
  assert.deepEqual(restoreLibrary('playlists', [{ id: 'p', name: 'P', tracks: list }]), [
    { id: 'p', name: 'P', tracks: likes },
  ])
  assert.equal(old.artist, 'user name')
  const q = recordingQuery(song.lookup)
  assert.equal(q, 'Kai Angel 9mice LIPSTICK')
  const reject = [
    { ...hit, duration: 252 },
    { ...hit, title: 'LIPSTICK remix' },
    { ...hit, title: 'LIPSTICK (Animal Crossing)' },
    { ...hit, artist: 'Другой артист' },
  ]
  assert.equal(chooseSound(song.lookup, reject), undefined)
  assert.equal(chooseSound(song.lookup, [...reject, hit]), hit)
  assert.equal(rankSounds(q, [reject[1], hit])[0], hit)
  assert.deepEqual(toggle(likes, { ...hit, id: song.id }), [file, likes[2], hit])
  assert.equal(chooseSound(songs[0], [{ ...hit, title: 'Artist - A Song' }]).id, hit.id)
  console.log('Chart, collection upgrade, SoundCloud metadata, availability and matching passed')
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
