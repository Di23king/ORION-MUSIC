// Official YouTube Data API; no media extraction.
const cache = new Map(),
  pending = new Map()
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id)
async function search(query, fetcher = require('electron').net.fetch, signal) {
  if (typeof query !== 'string' || !query.trim() || query.length > 300) throw Error('Некорректный запрос')
  const key = process.env.ORION_YOUTUBE_API_KEY?.trim()
  if (!key || !/^AIza[A-Za-z0-9_-]{35}$/.test(key)) throw Error('Настрой ORION_YOUTUBE_API_KEY')
  const q = selectionKey(query),
    old = cache.get(q)
  if (old && old.until > Date.now()) return old.items
  if (pending.has(q)) return pending.get(q)
  const timeout = AbortSignal.timeout(12000)
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
  const task = (async () => {
    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      videoCategoryId: '10',
      maxResults: '8',
      q,
    })
    const response = await fetcher('https://www.googleapis.com/youtube/v3/search?' + params, {
      headers: { 'X-Goog-Api-Key': key },
      redirect: 'error',
      signal: deadline,
    })
    if (!response.ok) throw Error('YouTube API: HTTP ' + response.status + ' (проверь ключ и квоту)')
    const data = await response.json()
    const items = (data.items || [])
      .filter((x) => validId(x.id?.videoId) && x.snippet?.title)
      .slice(0, 8)
      .map((x) => ({
        id: x.id.videoId,
        title: String(x.snippet.title).slice(0, 200),
        channel: String(x.snippet.channelTitle || '').slice(0, 100),
      }))
    if (items.length) {
      const details = await fetcher(
        'https://www.googleapis.com/youtube/v3/videos?' +
          new URLSearchParams({ part: 'contentDetails,status', id: items.map((x) => x.id).join(',') }),
        { headers: { 'X-Goog-Api-Key': key }, redirect: 'error', signal: deadline },
      )
      if (!details.ok) throw Error('YouTube: не удалось проверить записи')
      const rows = (await details.json()).items || []
      for (const item of items) {
        const row = rows.find((x) => x.id === item.id)
        const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(row?.contentDetails?.duration || '')
        item.duration = m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : 0
        item.embeddable = row?.status?.embeddable === true
      }
    }
    if (cache.size >= 200) cache.delete(cache.keys().next().value)
    cache.set(q, { items, until: Date.now() + 3600000 })
    return items
  })().finally(() => pending.delete(q))
  pending.set(q, task)
  return task
}
// Remember only explicit user selections, not guessed matches.
const selections = new Map()
const selectionKey = (query) => query.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
function remember(query, id) {
  if (!validId(id)) return
  const key = selectionKey(query)
  selections.delete(key)
  if (selections.size >= 200) selections.delete(selections.keys().next().value)
  selections.set(key, id)
}
function remembered(query) {
  return selections.get(selectionKey(query))
}
const fs = require('node:fs/promises')
let selectionFile,
  writes = Promise.resolve()
async function loadSelections(file) {
  selectionFile = file
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8'))
    if (Array.isArray(data))
      for (const pair of data.slice(-200)) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && pair[0].length <= 300 && validId(pair[1]))
          remember(pair[0], pair[1])
      }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('YouTube selection cache:', error.message)
  }
}
function saveSelections() {
  if (!selectionFile) return Promise.resolve()
  const data = JSON.stringify([...selections])
  writes = writes
    .catch(() => {})
    .then(async () => {
      await fs.writeFile(selectionFile + '.tmp', data, 'utf8')
      await fs.rename(selectionFile + '.tmp', selectionFile)
    })
  return writes
}
function normalize(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
function eligible(items, duration, query = '') {
  const tokens = normalize(query).split(' ').filter(Boolean)
  const version = (s) =>
    normalize(s)
      .split(' ')
      .filter((x) =>
        /^(live|remix|cover|instrumental|edit|ремикс|кавер|acoustic|demo|snippet|preview)$/.test(x),
      )
      .sort()
      .join(' ')
  return items
    .filter(
      (x) =>
        version(x.title) === version(query) &&
        x.embeddable &&
        x.duration > 0 &&
        !/реакци|разбор|обзор|смотрит|reaction|review|analysis|tutorial|karaoke|караоке|slowed|reverb|sped up|nightcore|неофициальн|unofficial/i.test(
          x.title,
        ) &&
        (!(duration > 0) || Math.abs(x.duration - duration) <= Math.max(8, duration * 0.06)),
    )
    .map((x) => {
      const title = normalize(x.title),
        all = new Set(normalize(x.title + ' ' + x.channel).split(' '))
      return {
        ...x,
        exact: tokens.length > 1 && tokens.every((t) => all.has(t)) && title.includes(normalize(query)),
      }
    })
    .filter(
      (x) =>
        !tokens.length ||
        tokens.every((t) => new Set(normalize(x.title + ' ' + x.channel).split(' ')).has(t)),
    )
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        (duration > 0 ? Math.abs(a.duration - duration) - Math.abs(b.duration - duration) : 0),
    )
}
module.exports = { eligible, search, validId, remember, remembered, loadSelections, saveSelections }
