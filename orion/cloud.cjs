// Public metadata only. The official widget is responsible for playing the selected track.
const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, 200) : '')
const safeId = (value) =>
  (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
  (typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value))
function searchUrl(text, general = false) {
  if (typeof text !== 'string' || !text.trim() || text.length > 150) throw Error('Проверь поисковый запрос')
  return (
    'https://api.soundcloud.com/tracks?q=' +
    encodeURIComponent(text.trim()) +
    '&limit=30' +
    (general ? '' : '&access=playable')
  )
}
function inspectCloud(rows) {
  if (!Array.isArray(rows)) throw Error('Нет ответа SoundCloud.')
  const tracks = new Map(),
    seen = new Set()
  const stats = { total: 0, available: 0, blocked: 0, preview: 0, embedding: 0, private: 0, incomplete: 0 }
  for (const entry of rows) {
    const t = entry?.data ?? entry
    const id = String(t?.id)
    if (seen.has(id)) continue
    if (safeId(t?.id)) seen.add(id)
    stats.total++
    if (!t || (t.kind && t.kind !== 'track') || !safeId(t.id)) {
      stats.incomplete++
      continue
    }
    if (t.public === false || t.sharing === 'private' || t.secret_token || t.private === true) {
      stats.private++
      continue
    }
    if (t.policy === 'BLOCK' || t.access === 'blocked' || t.streamable === false) {
      stats.blocked++
      continue
    }
    if (
      t.policy === 'SNIP' ||
      t.access === 'preview' ||
      (Number(t.duration) > 0 && Number(t.duration) + 2500 < Number(t.full_duration))
    ) {
      stats.preview++
      continue
    }
    if (t.embeddable_by && t.embeddable_by !== 'all') {
      stats.embedding++
      continue
    }
    const user = t.user
    const artist =
      clean(t.publisher_metadata?.artist) ||
      clean(user?.username) ||
      clean(t.user?.username) ||
      clean(t.publisher_metadata?.album_artist)
    const length = [t.duration, t.full_duration]
      .map((v) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v))
      .find((v) => Number.isFinite(v) && v >= 1000)
    // Reject explicit restrictions. The official widget decides actual availability.
    // Summary records may legitimately omit the ALLOW, public or finished fields.
    if (
      (t.sharing && t.sharing !== 'public') ||
      (t.state && t.state !== 'finished') ||
      !clean(t.title) ||
      !length
    ) {
      stats.incomplete++
      continue
    }
    const cover = clean(t.artwork_url)
    tracks.set(id, {
      id: 'sc:' + id,
      isrc: clean(t.isrc || t.publisher_metadata?.isrc) || undefined,
      cloud: id,
      title: clean(t.title),
      artist: artist || 'SoundCloud',
      duration: Math.round(length / 1000),
      uploader: clean(user?.username),
      permalink: clean(t.permalink_url),
      official: user?.verified === true,
      cover: /^https:\/\/i\d+\.sndcdn\.com\/[a-zA-Z0-9._-]+$/.test(cover) ? cover : undefined,
    })
    if (tracks.size >= 30) break
  }
  stats.available = tracks.size
  return { hits: [...tracks.values()], stats }
}
const parseCloud = (rows) => inspectCloud(rows).hits
const cache = new Map()
const clearResults = () => cache.clear()
function embedUrl(link) {
  if (typeof link !== 'string' || !/^https:\/\/soundcloud\.com\/[\w-]{1,100}(?:\/[\w-]{1,160})?$/.test(link))
    throw Error('Некорректная ссылка SoundCloud')
  return 'https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(link)
}
function embedded(data, link) {
  const page = inspectCloud([])
  const id = /api\.soundcloud\.com(?:%2F|\/)tracks(?:%2F|\/)([1-9]\d{0,14})(?:&|"|$)/i.exec(data?.html)?.[1]
  const artist = clean(data?.author_name)
  const title = clean(data?.title)
  const by = ' by ' + artist
  if (!id || !artist || !title || !title.endsWith(by)) return page
  page.hits.push({
    id: 'sc:' + id,
    cloud: id,
    artist,
    uploader: artist,
    title: title.slice(0, -by.length),
    cover: /^https:\/\/i\d+\.sndcdn\.com\/artworks-/.test(data.thumbnail_url)
      ? data.thumbnail_url
      : undefined,
    permalink: link,
    duration: 0,
    verifyDuration: true,
  })
  page.stats.total = page.stats.available = 1
  return page
}
async function requestPage(query, general = false, signal, link) {
  const token = process.env.ORION_SOUNDCLOUD_TOKEN
  const url = link ? embedUrl(link) : searchUrl(query, general)
  if (!link && !token) return { ...inspectCloud([]), requiresAccess: true }
  const entry = cache.get(url)
  if (entry?.until > Date.now()) return { ...entry.page, cached: true }
  const timeout = AbortSignal.timeout(14000)
  const r = await require('electron').net.fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    headers: link ? {} : { Authorization: 'OAuth ' + token, Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!r.ok && r.status !== 404) throw Error('Поиск SoundCloud временно недоступен.')
  let page = inspectCloud([])
  if (r.ok) {
    const data = await r.json()
    page = link ? embedded(data, link) : inspectCloud(data.collection || data)
  }
  if (!signal?.aborted) {
    if (cache.size >= 160) cache.delete(cache.keys().next().value)
    cache.set(url, { page, until: Date.now() + (page.hits.length ? 1800000 : 60000) })
  }
  return page
}
const searchCloud = async (query) => (await requestPage(query)).hits
module.exports = {
  searchUrl,
  parseCloud,
  inspectCloud,
  searchCloud,
  requestPage,
  clearResults,
  embedded,
  embedUrl,
}
