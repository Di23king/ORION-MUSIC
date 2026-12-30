const assert = require('node:assert/strict')
const { catalogUrl, select, rankAlbums } = require('../catalog.cjs')
async function test() {
  const { normalize, match, closeArtist } = await import('../src/discovery.ts')
  const { safeSound } = await import('../src/sound.ts')
  assert.equal(normalize('  КОМНАТА: Ёж'), 'комната еж')
  assert.equal(closeArtist({ name: 'Playboi Carti' }, 'playboy carti'), true)
  const known = { id: 1, title: 'Sosa Muzik', artist: 'Платина' }
  const unrelated = { id: 2, title: 'Другое', artist: 'Sosa' }
  const partial = { id: 3, title: 'Sosa Muzik Vol. 2', artist: 'Другой артист' }
  assert.deepEqual(rankAlbums('sosa muzik', [unrelated, partial], [known, known]), [known, partial])
  assert.deepEqual(rankAlbums('Платина Sosa Muzik', [unrelated], [known]), [known])
  assert.deepEqual(rankAlbums('Sosa muzik', [unrelated], []), [])
  const song = { artist: 'Artist & Two', title: 'Song', duration: 204 }
  const track = { title: 'Artist Two - Song', duration: 203, artist: 'user' }
  assert.equal(match(song, [track]), track)
  assert.equal(match(song, [{ ...track, title: 'Artist Two - Song (Remix)' }]), undefined)
  assert.equal(match(song, [{ ...track, duration: 20 }]), undefined)
  const local = { title: 'Song', artist: 'Artist', local: true, duration: 0 }
  assert.equal(match(song, [track, local]), local)
  assert.throws(() => catalogUrl('artist', ''))
  assert.throws(() => catalogUrl('top', '../album'))
  assert.throws(() => catalogUrl('not-real', 'music'))
  assert.equal(
    new URL(catalogUrl('artist', 'Артист & Песня / #1')).searchParams.get('term'),
    'Артист & Песня / #1',
  )
  assert.equal(
    select('album', [
      {
        trackId: 1,
        kind: 'song',
        trackNumber: 2,
        artistName: 'Two',
        trackName: 'Two',
        trackTimeMillis: 205000,
      },
      { trackId: 2, kind: 'song', trackNumber: 1, artistName: 'One', trackName: 'One' },
    ])[0].number,
    1,
  )
  const cfg = safeSound({ bands: [-33, 19, 0], pitch: 36, fade: -10, speed: 5 })
  assert.deepEqual(cfg.bands, [-12, 12, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.equal(cfg.pitch, 12)
  assert.equal(cfg.speed, 2)
  assert.equal(cfg.fade, 0)
  console.log('Catalog and sound tests passed.')
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
