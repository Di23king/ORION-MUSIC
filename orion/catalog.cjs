// Catalog metadata only. Audio is handled separately by the provider widget.
const cache = new Map()
const pending = new Map()
const markets = new Map()
const artistNames = new Map()
const normName = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .trim()
function belongs(s, id, name) {
  return (
    s.artistId === id ||
    (!!name &&
      [
        s.artist,
        ...s.artist.split(/\s*(?:,|&| feat\.? | x | ft\.? )\s*/i),
        ...(s.title.match(/\(feat\.? ([^)]+)\)/i)?.[1] || '').split(/,|&/),
      ].some((v) => normName(v) === normName(name)))
  )
}
let chartAlbums = []
function rememberChart(rows) {
  chartAlbums = rows.slice(0, 25)
}
function market(kind, value) {
  return typeof value === 'string'
    ? /[а-яё]/i.test(value)
      ? 'ru'
      : 'us'
    : markets.get((kind === 'album' ? 'album' : 'artist') + value) || 'us'
}
function rememberMarket(kind, id, country) {
  if (markets.size >= 5000) markets.delete(markets.keys().next().value)
  markets.set(kind + id, country)
}
function albumRows(id, rows) {
  return select(
    'album',
    rows.filter((x) => x.collectionId === id),
  )
}
const operations = new Map([
  ['artist', 'musicArtist'],
  ['findAlbums', 'album'],
  ['albums', 'album'],
  ['top', 'song'],
  ['album', 'song'],
  ['songs', 'song'],
])
const checkId = (id) => Number.isSafeInteger(id) && id > 0
const short = (s) => (typeof s === 'string' ? s.trim().slice(0, 200) : '')
function catalogUrl(kind, value) {
  const entity = operations.get(kind)
  if (!entity) throw Error('Неизвестный тип запроса')
  if (kind === 'artist' || kind === 'songs' || kind === 'findAlbums') {
    if (typeof value !== 'string' || value.length > 150 || !value.trim())
      throw Error('Проверь поисковый запрос')
    return (
      'https://itunes.apple.com/search?term=' +
      encodeURIComponent(value.trim()) +
      '&entity=' +
      entity +
      '&limit=' +
      (kind === 'artist' ? 5 : 15) +
      '&country=us'
    )
  }
  if (!checkId(value)) throw Error('Некорректный ID')
  return (
    'https://itunes.apple.com/lookup?id=' +
    value +
    '&entity=' +
    entity +
    '&limit=' +
    (kind === 'album' || kind === 'albums' ? 200 : 50) +
    '&country=us'
  )
}
function select(kind, rows) {
  const list = []
  const seen = new Set()
  for (const x of rows) {
    if (!x || !short(x.artistName)) continue
    let item
    const name = short(x.artistName)
    if (kind === 'artist' && x.wrapperType === 'artist') {
      item = { id: x.artistId, name, genre: short(x.primaryGenreName) }
    } else if (
      (kind === 'albums' || kind === 'findAlbums') &&
      x.wrapperType === 'collection' &&
      short(x.collectionName)
    ) {
      item = {
        id: x.collectionId,
        title: short(x.collectionName),
        artist: name,
        date: short(x.releaseDate).slice(0, 10),
        genre: short(x.primaryGenreName),
        artistId: x.artistId,
        count: x.trackCount || 0,
        year: short(x.releaseDate).slice(0, 4),
        cover: (typeof x.artworkUrl100 === 'string' ? x.artworkUrl100 : '').replace('100x100bb', '600x600bb'),
      }
    } else if (['album', 'top', 'songs'].includes(kind) && x.kind === 'song' && short(x.trackName)) {
      item = {
        id: x.trackId,
        date: short(x.releaseDate).slice(0, 10),
        isrc: short(x.isrc) || undefined,
        title: short(x.trackName),
        artist: name,
        artistId: x.artistId,
        genre: short(x.primaryGenreName),
        year: short(x.releaseDate).slice(0, 4),
        album: short(x.collectionName),
        albumId: x.collectionId,
        cover: (typeof x.artworkUrl100 === 'string' ? x.artworkUrl100 : '').replace('100x100bb', '600x600bb'),
        number: x.trackNumber || 0,
        disc: x.discNumber || 1,
        duration: Math.round((x.trackTimeMillis || 0) / 1000),
      }
    }
    if (!item || !checkId(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    list.push(item)
  }
  return kind === 'album' ? list.sort((a, b) => a.disc - b.disc || a.number - b.number) : list
}
// A general search can omit records that the artist lookup has already returned.
function rankAlbums(query, results, discographies) {
  const clean = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const phrase = clean(query)
  if (!phrase) return results
  const tokens = phrase.split(' ')
  const hits = new Map()
  for (const album of [...results, ...discographies]) {
    if (hits.has(album.id)) continue
    const name = clean(album.title.replace(/ - (single|ep)$/i, ''))
    const text = clean(album.artist) + ' ' + name
    if (!tokens.every((term) => text.includes(term))) continue
    const score = name === phrase || text === phrase ? 3 : name.includes(phrase) ? 2 : 1
    hits.set(album.id, { album, score })
  }
  return [...hits.values()].sort((a, b) => b.score - a.score).map((hit) => hit.album)
}
async function getCatalog(kind, value, signal) {
  if (kind === 'top') {
    let error
    const songs = await request(kind, value, signal).catch((err) => {
      error = err
      return []
    })
    const name = artistNames.get(value)
    const valid = (s) => belongs(s, value, name)
    const list = songs.filter(valid)
    if (list.length >= 5 || signal?.aborted) return list
    const albums = await request('albums', value, signal).catch(() => [])
    const seen = new Set(list.map((s) => s.id))
    for (const album of albums.filter(valid).slice(0, 6)) {
      if (signal?.aborted) throw signal.reason
      for (const row of await request('album', album.id, signal).catch(() => [])) {
        if (valid(row) && !seen.has(row.id)) {
          seen.add(row.id)
          list.push(row)
        }
      }
      if (list.length >= 15) break
    }
    if (!list.length && error) throw error
    return list
  }
  const results = await request(kind, value, signal)
  if (kind !== 'findAlbums' && kind !== 'songs') return results
  const norm = (s) =>
    s
      .toLowerCase()
      .normalize('NFKC')
      .replace(/ё/g, 'е')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const phrase = norm(value)
  const words = phrase.split(' ')
  const score = (x) => {
    const author = norm(x.artist),
      title = norm(x.title.replace(/\s*\(feat\..*$/i, ''))
    const text = author + ' ' + title
    return (
      (text === phrase || title + ' ' + author === phrase
        ? 100
        : author === phrase
          ? 70
          : title === phrase
            ? 50
            : 0) +
      words.filter((w) => (' ' + text + ' ').includes(' ' + w + ' ')).length * 5 +
      (x.artistId && phrase.startsWith(author + ' ') ? 8 : 0)
    )
  }
  const known = kind === 'findAlbums' ? [...chartAlbums] : []
  const group = kind === 'songs' ? 'top' : 'albums'
  for (const entry of cache.values()) {
    if (entry.kind === group && entry.until > Date.now()) known.push(...entry.data)
  }
  const matched = (rows) => rows.filter((x) => words.every((w) => norm(x.artist + ' ' + x.title).includes(w)))
  if (
    words.length >= 2 &&
    !(kind === 'songs'
      ? [...results, ...known].some((x) => score(x) >= 100)
      : matched([...results, ...known]).length) &&
    !signal?.aborted
  ) {
    const first = words.slice(0, Math.min(2, words.length - 1)).join(' ')
    try {
      let names = await request('artist', first, signal)
      if (first !== words[0] && !names.some((a) => phrase.startsWith(norm(a.name) + ' ')))
        names = await request('artist', words[0], signal)
      const hit = names
        .filter((a) => phrase.startsWith(norm(a.name) + ' '))
        .sort((a, b) => b.name.length - a.name.length)[0]
      if (hit) known.push(...(await request(group, hit.id, signal)))
    } catch {
      if (signal?.aborted) throw signal.reason
    }
  }
  if (kind === 'findAlbums') return rankAlbums(value, results, known)
  const rows = [...new Map([...results, ...matched(known)].map((t) => [t.id, t])).values()]
  return rows.sort((a, b) => score(b) - score(a))
}
async function request(kind, value, signal) {
  const first = market(kind, value)
  const url = catalogUrl(kind, value).replace('country=us', 'country=' + first)
  const entry = cache.get(url)
  if (entry && entry.until > Date.now()) return entry.data
  if (signal?.aborted) throw signal.reason
  const run = async (signal) => {
    const { net } = require('electron')
    const timeout = AbortSignal.timeout(18000)
    const fetchRows = async (country, offset = 0) => {
      const link = url.replace(/country=\w+/, 'country=' + country) + (offset ? '&offset=' + offset : '')
      const response = await net.fetch(link, {
        credentials: 'omit',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      if (!response.ok) throw Error('Каталог временно недоступен')
      const data = await response.json()
      if (!Array.isArray(data.results)) throw Error('Неожиданный ответ каталога')
      return data.results
    }
    let results = []
    let failure
    for (const country of [first, first === 'us' ? 'ru' : 'us']) {
      const rows = await fetchRows(country).catch((err) => {
        if (signal?.aborted) throw err
        failure = err
        return []
      })
      const owner = rows.find((x) => x.wrapperType === 'artist' && x.artistId === value)
      if (owner?.artistName) artistNames.set(value, owner.artistName)
      const previous = results
      results = kind === 'album' ? albumRows(value, rows) : select(kind, rows)
      if (kind === 'albums' || kind === 'top') {
        if (kind === 'albums') {
          for (let offset = 200; results.length >= offset && offset < 2000; offset += 200) {
            const more = await fetchRows(country, offset).catch(() => [])
            rows.push(...more)
            const next = select(kind, rows)
            if (next.length <= results.length) break
            results = next
          }
        }
        results = [...new Map([...previous, ...results].map((x) => [x.id, x])).values()]
      }
      if (!results.length) continue
      if (kind === 'album') {
        const count = rows.find((x) => x.collectionId === value && x.wrapperType === 'collection')?.trackCount
        while (results.length < count && results.length >= 199 && results.length < 2000) {
          const next = await fetchRows(country, results.length)
          const more = albumRows(value, rows.concat(next))
          if (more.length <= results.length) break
          rows.push(...next)
          results = more
        }
      }
      for (const row of results) {
        if (row.count !== undefined) rememberMarket('album', row.id, country)
        if (row.albumId) rememberMarket('album', row.albumId, country)
        if (row.name) artistNames.set(row.id, row.name)
        if (row.name) rememberMarket('artist', row.id, country)
      }
      if (kind !== 'albums' && !(kind === 'top' && results.length < 50)) break
    }
    if (signal?.aborted) throw signal.reason
    if (!results.length && failure) throw failure
    if (cache.size >= 80) cache.delete(cache.keys().next().value)
    cache.set(url, { kind, data: results, until: Date.now() + 1000 * 60 * (results.length ? 30 : 2) })
    return results
  }
  let task = pending.get(url)
  if (!task) {
    const controller = new AbortController()
    task = { controller, users: 0 }
    pending.set(url, task)
    task.result = run(controller.signal).finally(() => {
      if (pending.get(url) === task) pending.delete(url)
    })
  }
  task.users++
  return new Promise((resolve, reject) => {
    let complete = false
    const finish = (fn, value) => {
      if (complete) return
      complete = true
      signal?.removeEventListener('abort', cancel)
      task.users--
      if (!task.users && pending.get(url) === task) {
        pending.delete(url)
        task.controller.abort()
      }
      fn(value)
    }
    const cancel = () => finish(reject, signal.reason)
    signal?.addEventListener('abort', cancel, { once: true })
    task.result.then(
      (x) => finish(resolve, x),
      (error) => finish(reject, error),
    )
  })
}
module.exports = {
  belongs,
  rememberChart,
  rememberMarket,
  albumRows,
  market,
  getCatalog,
  catalogUrl,
  select,
  rankAlbums,
}
