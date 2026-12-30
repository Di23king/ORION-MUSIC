const { embedUrl } = require('./cloud.cjs')
const cache = new Map()
const waiting = new Map()
async function cached(key, load, refresh = false) {
  const hit = cache.get(key)
  if (!refresh && hit?.expires > Date.now()) return hit.value
  if (waiting.has(key)) return waiting.get(key)
  const job = load()
    .then((value) => {
      if (cache.size >= 150) cache.delete(cache.keys().next().value)
      cache.set(key, { value, expires: Date.now() + (value ? 3600000 : 120000) })
      return value
    })
    .finally(() => waiting.delete(key))
  waiting.set(key, job)
  return job
}
async function json(url) {
  const r = await require('electron').net.fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    headers: {
      'User-Agent': 'ORION-Music/1.1.1 (personal Windows library)',
      'X-User-Agent': 'ORION Music/1.1 (Windows desktop player)',
      'Api-User-Agent': 'ORION Music/1.1 (Windows desktop player)',
    },
    signal: AbortSignal.timeout(5500),
  })
  if (r.status === 404) return
  if (!r.ok) throw Error('Нет ответа сервиса')
  return r.json()
}
const norm = (v) =>
  String(v || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\d]/gu, '')
async function artistData(id) {
  if (!Number.isSafeInteger(id) || id < 1) return
  return cached('entity' + id, async () => {
    const q =
      'SELECT ?a ?sc ?p ?mb WHERE { ?a wdt:P2850 "' +
      id +
      '" . OPTIONAL {?a wdt:P3040 ?sc} OPTIONAL {?a wdt:P18 ?p} OPTIONAL {?a wdt:P434 ?mb} } LIMIT 12'
    const data = await json('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q))
    const rows = data?.results?.bindings || []
    if (!rows.length || new Set(rows.map((r) => r.a.value)).size !== 1) return
    const values = (key) => [...new Set(rows.map((row) => row[key]?.value).filter(Boolean))]
    const handles = values('sc')
    const ids = values('mb')
    return {
      handle: handles.length === 1 ? handles[0] : undefined,
      images: values('p'),
      mbid: ids.length === 1 ? ids[0] : undefined,
    }
  })
}
async function identity(id) {
  if (!Number.isSafeInteger(id) || id < 1) return
  return cached('artist' + id, async () => {
    const data = await artistData(id)
    let handle = data?.handle
    if (!handle && /^[a-f0-9-]{36}$/.test(data?.mbid)) {
      const artist = await brainz('artist/' + data.mbid + '?inc=url-rels')
      const matches = artist?.relations
        ?.map((r) => r.url?.resource)
        .filter((s) => /^https:\/\/soundcloud\.com\/[\w-]+\/?$/.test(s))
      if (artist?.id === data.mbid && matches?.length === 1) handle = matches[0].split('/')[3]
    }
    if (!handle || !/^[a-z0-9_-]{2,100}$/.test(handle)) return
    const link = 'https://soundcloud.com/' + handle
    const info = await json(embedUrl(link))
    if (info?.author_url?.replace(/\/$/, '') === link && /users(?:%2F|\/)/i.test(info.html)) return handle
  })
}
async function lyrics(args) {
  const { clean, find } = require('./lyrics.cjs')
  const song = clean(args)
  if (!song) return
  return cached('lrc:' + JSON.stringify(song), () => find(song, json), args.refresh === true)
}
let nextSlot = 0,
  cooldown = 0
async function brainz(path) {
  const now = Date.now()
  if (now < cooldown || nextSlot - now > 2100) return
  const slot = Math.max(now, nextSlot)
  nextSlot = slot + 1100
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now))
  try {
    return await json('https://musicbrainz.org/ws/2/' + path + '&fmt=json')
  } catch (error) {
    cooldown = Date.now() + 30000
    throw error
  }
}
function exactRecording(rows, artist, title, duration) {
  const hits = rows.filter(
    (x) =>
      norm(x.title) === norm(title) &&
      Math.abs(x.length / 1000 - duration) <= 3 &&
      !x.disambiguation &&
      norm(x['artist-credit']?.map((y) => y.name).join(' ')) === norm(artist),
  )
  return hits.length === 1 ? hits[0] : undefined
}
async function recording({ artist, title, duration }) {
  if (
    ![artist, title].every((x) => typeof x === 'string' && x.length < 180 && norm(x)) ||
    !Number.isFinite(duration) ||
    duration < 1
  )
    return
  return cached('mb' + JSON.stringify([artist, title, duration]), async () => {
    const literal = (x) => x.replace(/["\\]/g, ' ')
    const q = 'recording:"' + literal(title) + '" AND artist:"' + literal(artist) + '"'
    const list = await brainz('recording?limit=15&query=' + encodeURIComponent(q))
    const match = exactRecording(list?.recordings || [], artist, title, duration)
    if (!/^[a-f0-9-]{36}$/.test(match?.id)) return
    const row = await brainz('recording/' + match.id + '?inc=url-rels+isrcs')
    if (row?.id !== match.id) return
    const links =
      row.relations
        ?.map((r) => r.url?.resource)
        .filter((link) => /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/.test(link)) || []
    return {
      mbid: row.id,
      isrc: row.isrcs?.length === 1 ? row.isrcs[0] : undefined,
      links: links.slice(0, 2),
    }
  })
}
function linkedSet(release, id) {
  if (!id || !Number.isSafeInteger(id) || id < 1 || release?.status !== 'Official') return
  const urls = (release.relations || []).map((r) => r.url?.resource).filter((s) => typeof s === 'string')
  if (
    !urls.some(
      (s) =>
        /^https:\/\/music\.apple\.com\/[a-z]{2}\/album\/(?:[^/?]+\/)?\d+(?:\?|$)/.test(s) &&
        s.split('?')[0].endsWith('/' + id),
    )
  )
    return
  const sets = urls.filter((s) => /^https:\/\/soundcloud\.com\/[\w-]{2,100}\/sets\/[a-z0-9-]{1,140}$/.test(s))
  if (sets.length !== 1) return
  const [, , , handle, , slug] = sets[0].split('/')
  return { handle, slug }
}
async function releaseSet({ albumId, album, artist }) {
  if (
    ![album, artist].every((s) => typeof s === 'string' && s.length <= 200 && norm(s)) ||
    !Number.isSafeInteger(albumId) ||
    albumId < 1
  )
    return
  return cached('set' + albumId, async () => {
    const title = album.replace(/ - (Single|EP)$/i, '')
    const quote = (s) => '"' + s.replace(/["\\]/g, ' ') + '"'
    const q = 'release:' + quote(title) + ' AND artist:' + quote(artist)
    const data = await brainz('release?limit=8&query=' + encodeURIComponent(q))
    const hits = data?.releases?.filter(
      (r) =>
        r.status === 'Official' &&
        norm(r.title) === norm(title) &&
        norm(r['artist-credit']?.map((x) => x.name).join(' ')) === norm(artist) &&
        /^[a-f0-9-]{36}$/.test(r.id),
    )
    for (const hit of hits?.slice(0, 2) || []) {
      const row = await brainz('release/' + hit.id + '?inc=url-rels')
      if (row?.id !== hit.id) continue
      const result = linkedSet(row, albumId)
      if (result) return result
    }
  })
}
async function releaseArt({ artist, title, album, duration }) {
  if (
    ![artist, title, album].every((s) => typeof s === 'string' && s.length <= 200 && norm(s)) ||
    !Number.isFinite(duration) ||
    duration < 1
  )
    return
  return cached('release' + JSON.stringify([artist, album, title, duration]), async () => {
    const quote = (s) => '"' + s.replace(/["\\]/g, ' ') + '"'
    const q =
      'recording:' +
      quote(title) +
      ' AND artist:' +
      quote(artist) +
      ' AND release:' +
      quote(album.replace(/ - (Single|EP)$/i, ''))
    const data = await brainz('recording?limit=12&query=' + encodeURIComponent(q))
    const match = exactRecording(data?.recordings || [], artist, title, duration)
    const releases =
      match?.releases?.filter(
        (r) => r.status === 'Official' && norm(r.title) === norm(album.replace(/ - (Single|EP)$/i, '')),
      ) || []
    if (releases.length !== 1 || !/^([a-f0-9-]{36})$/.test(releases[0].id)) return
    return 'https://coverartarchive.org/release/' + releases[0].id + '/front-1200'
  })
}
async function albumLink({ handle, slug }) {
  if (!/^[a-z0-9_-]{2,100}$/.test(handle) || !/^[a-z0-9-]{1,140}$/.test(slug)) return
  const owner = 'https://soundcloud.com/' + handle
  const link = owner + '/sets/' + slug
  return cached(link, async () => {
    const data = await json('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(link))
    if (data?.author_url === owner && /playlists(?:%2F|\/)/i.test(data.html)) return link
  })
}
module.exports = {
  releaseSet,
  linkedSet,
  releaseArt,
  artistData,
  identity,
  lyrics,
  recording,
  albumLink,
  exactRecording,
}
