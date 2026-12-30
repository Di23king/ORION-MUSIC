const url = 'https://rss.applemarketingtools.com/api/v2/ru/music/most-played/12/songs.json'
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 200) : '')
function parseChart(payload) {
  const songs = new Map()
  const rows = payload?.feed?.results
  if (Array.isArray(rows))
    for (const item of rows) {
      if (item?.kind !== 'songs') continue
      const id = Number(item.id),
        title = text(item.name),
        artist = text(item.artistName)
      if (!Number.isSafeInteger(id) || id < 1 || !title || !artist || songs.has(id)) continue
      const artistId = Number(item.artistId)
      songs.set(id, {
        id,
        title,
        artist,
        artistId: Number.isSafeInteger(artistId) && artistId > 0 ? artistId : 0,
        genre: text(item.genres?.[0]?.name),
        duration: 0,
        album: '',
        albumId: 0,
        cover: text(item.artworkUrl100).replace('100x100bb', '600x600bb'),
        disc: 1,
        number: 0,
      })
      if (songs.size === 12) break
    }
  if (!songs.size) throw Error('Чарт пуст')
  return [...songs.values()]
}
let cached, pending
async function getChart() {
  if (cached?.expires > Date.now()) return cached.songs
  if (pending) return pending
  pending = (async () => {
    const r = await require('electron').net.fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(10000),
    })
    if (!r.ok) throw Error('Чарт недоступен')
    const songs = parseChart(await r.json())
    cached = { songs, expires: Date.now() + 30 * 60 * 1000 }
    return songs
  })().finally(() => {
    pending = undefined
  })
  return pending
}
let albums, albumJob
async function getAlbums() {
  if (albums?.until > Date.now()) return albums.rows
  return (albumJob ??= (async () => {
    const r = await require('electron').net.fetch(url.replace('12/songs', '25/albums'), {
      credentials: 'omit',
      signal: AbortSignal.timeout(15000),
    })
    if (!r.ok) throw Error('Альбомы недоступны')
    const rows = (await r.json()).feed.results
      .filter((a) => a.kind === 'albums' && Number.isSafeInteger(+a.id) && text(a.name) && text(a.artistName))
      .map((a) => ({
        id: +a.id,
        title: text(a.name),
        artist: text(a.artistName),
        artistId: +a.artistId,
        year: text(a.releaseDate).slice(0, 4),
        genre: text(a.genres?.[0]?.name),
        count: 0,
        cover: text(a.artworkUrl100).replace('100x100bb', '600x600bb'),
      }))
    require('./catalog.cjs').rememberChart(rows)
    for (const row of rows) require('./catalog.cjs').rememberMarket('album', row.id, 'ru')
    albums = { rows, until: Date.now() + 1800000 }
    return rows
  })().finally(() => {
    albumJob = undefined
  }))
}
module.exports = { getChart, parseChart, getAlbums }
