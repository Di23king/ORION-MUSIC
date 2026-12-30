// Public search metadata only. Media and playback are handled by the embedded YouTube player.
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id)
function videoUrl(query) {
  if (typeof query !== 'string' || !query.trim() || query.length > 150)
    throw Error('Проверь поисковый запрос')
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query.trim())
}
function label(t) {
  const text = t?.simpleText ?? t?.runs?.map?.((r) => r.text).join('')
  return typeof text === 'string' ? text.trim().slice(0, 200) : ''
}
function parseResults(html) {
  const payload =
    html.match(/<script[^>]+\bid="yt-initial-data"[^>]*>\s*([\s\S]*?)<\/script>/i)?.[1] ??
    html.match(/\bvar ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/)?.[1]
  if (!payload) throw Error('Поиск YouTube сейчас недоступен')
  const data = JSON.parse(payload)
  const root =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents ?? data?.contents?.sectionListRenderer
  if (!root) throw Error('Нет ответа YouTube')
  const results = new Map()
  function add(x) {
    const video = x?.videoId,
      title = label(x?.title),
      artist = label(x?.ownerText) || label(x?.longBylineText)
    const stamp = label(x?.lengthText)
    if (!validId(video) || results.has(video) || !title || !artist || !/^\d{1,3}(:\d\d){1,2}$/.test(stamp))
      return
    const duration = stamp.split(':').reduce((total, part) => total * 60 + Number(part), 0)
    if (!duration) return
    const official = !!x.ownerBadges?.some?.(
      (b) => b.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_VERIFIED_ARTIST',
    )
    results.set(video, {
      id: 'yt:' + video,
      video,
      engine: 7,
      title,
      artist,
      duration,
      official,
      cover: 'https://i.ytimg.com/vi/' + video + '/mqdefault.jpg',
    })
  }
  function walk(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 22 || results.size >= 35) return
    if (obj.videoRenderer) {
      add(obj.videoRenderer)
      return
    }
    for (const [k, v] of Object.entries(obj)) {
      if (!/promoted|adSlot|adRenderer|reelShelf|shorts|logging|tracking|continuation/i.test(k))
        walk(v, depth + 1)
    }
  }
  walk(root, 0)
  return [...results.values()]
}
const cache = new Map(),
  pending = new Map()
async function searchVideo(query) {
  const url = videoUrl(query)
  const found = cache.get(url)
  if (found?.expires > Date.now()) return found.items
  if (pending.has(url)) return pending.get(url)
  if (pending.size >= 5) throw Error('Подожди завершения текущего поиска')
  const task = (async () => {
    const r = await require('electron').net.fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(14000),
    })
    if (!r.ok || (r.url && new URL(r.url).hostname !== 'www.youtube.com'))
      throw Error('Поиск YouTube недоступен')
    const items = parseResults(await r.text())
    if (cache.size >= 500) cache.delete(cache.keys().next().value)
    cache.set(url, { items, expires: Date.now() + 1000 * 60 * (items.length ? 60 : 1) })
    return items
  })().finally(() => pending.delete(url))
  pending.set(url, task)
  return task
}
module.exports = { videoUrl, parseResults, searchVideo }
