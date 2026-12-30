import type { Track } from './music'
import { distinct } from './wave.ts'
function csv(text: string) {
  const header = text.split(/\r?\n/)[0]
  const sep = [',', ';', '\t'].sort((a, b) => header.split(b).length - header.split(a).length)[0]
  const table: string[][] = []
  let line: string[] = [],
    field = '',
    quoted = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === sep || c === '\n')) {
      line.push(field.trim())
      field = ''
      if (c === '\n') {
        if (line.some(Boolean)) table.push(line)
        line = []
      }
    } else field += c
  }
  if (quoted) throw Error('Незакрытые кавычки CSV')
  const names = table.shift() || []
  return table.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]])))
}
const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '')
export function parseList(text: string, name = 'Импорт', trusted = false) {
  if (text.length > 20000000) throw Error('Раздели файл на части до 20 МБ')
  text = text.replace(/^\uFEFF/, '').trim()
  const data = /^[{[]/.test(text) ? JSON.parse(text) : csv(text)
  const list = data.playlists?.[0] || data.playlist || data.response || data
  const rows = Array.isArray(list) ? list : list.tracks?.items || list.tracks || list.items || list.audios
  if (!Array.isArray(rows) || rows.length > 10000) throw Error('Нужен список до 10 000 треков')
  const tracks: Track[] = []
  for (const raw of rows) {
    const item = raw?.track && typeof raw.track === 'object' ? raw.track : raw
    if (!item || typeof item !== 'object') continue
    const x = Object.fromEntries(
      Object.entries(item).map(([k, v]) => [k.toLowerCase().replace(/[\s_()]/g, ''), v]),
    )
    const title = clean(
      x.trackname ||
        x.mastermetadatatrackname ||
        x.title ||
        x.name ||
        x.track ||
        x.название ||
        x.трек ||
        x.названиетрека ||
        x.названиеаудиозаписи,
    )
    const artist = Array.isArray(x.artists)
      ? x.artists
          .map((a) => clean(a?.name || a))
          .filter(Boolean)
          .join(' & ')
      : clean(
          x.artist ||
            x.mastermetadataalbumartistname ||
            x.artistname ||
            x.artistnames ||
            x.artists ||
            x.исполнитель ||
            x.артист ||
            (x.user as { username?: string })?.username,
        )
    if (!title || !artist) continue
    const d = String(x.duration || x.длительность || x.length || '')
    const seconds = x.durationms
      ? Number(x.durationms) / 1000
      : d.split(':').reduce((n, f) => 60 * n + Number(f), 0)
    const duration = Number.isFinite(seconds) && seconds > 0 && seconds < 86400 ? Math.round(seconds) : 0
    const isrc = clean(x.isrc)
    const cloud =
      trusted && !x.restriction && /^[1-9]\d{0,14}$/.test(String(x.cloud)) ? String(x.cloud) : undefined
    const youtubeId = trusted && /^[\w-]{11}$/.test(String(x.youtubeid)) ? String(x.youtubeid) : undefined
    tracks.push({
      id: cloud ? 'sc:' + cloud : 'import:' + crypto.randomUUID(),
      title,
      artist,
      duration,
      isrc,
      cloud,
      youtubeId,
      lookup: {
        title,
        artist,
        duration,
        isrc,
        id: 0,
        album: clean(x.album || x.albumname),
        albumId: 0,
        artistId: 0,
        disc: 1,
        number: 0,
      },
    })
  }
  if (!tracks.length) throw Error('Нет треков. Нужны столбцы «Исполнитель» и «Название».')
  const result = distinct(tracks)
  return {
    name: clean(list.name || list.title) || name,
    tracks: result,
    skipped: rows.length - result.length,
  }
}
export function playlistLink(value: string) {
  value = value.trim()
  const widget = /vk_playlist_(-?\d{1,15}_\d{1,15})\b/i.exec(value)
  if (widget && !/^https?:/i.test(value)) return { vk: widget[1] }
  const u = new URL(value)
  if (u.protocol === 'https:' && /^(?:www\.|m\.)?vk\.(ru|com)$/.test(u.hostname)) {
    const id =
      /^\/(?:music\/playlist\/|audio\?act=audio_playlist)(-?\d{1,15}_\d{1,15}(?:_[a-zA-Z0-9-]{1,100})?)\/?$/.exec(
        u.pathname === '/audio' ? u.pathname + u.search : u.pathname,
      )
    if (id) return { vk: id[1] }
  }
  if (
    u.protocol === 'https:' &&
    ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com', 'youtu.be'].includes(
      u.hostname,
    ) &&
    u.searchParams.get('list')
  )
    return { youtube: u.searchParams.get('list')! }
  const m = /^\/([\w-]{2,100})\/sets\/([a-z0-9-]{1,140})\/?$/.exec(u.pathname)
  if (m && u.protocol === 'https:' && u.hostname === 'soundcloud.com') return { artist: m[1], album: m[2] }
  throw Error('Для этого сервиса выбери экспорт CSV или JSON.')
}
export async function fetchList(url: string, signal: AbortSignal, progress: (n: number) => void) {
  const link = playlistLink(url)
  if (link.vk) {
    if (!window.orion) throw Error('Для VK открой приложение через npm run desktop')
    const job = crypto.randomUUID()
    const stop = () => window.orion?.youtubeCancel(job)
    signal.throwIfAborted()
    signal.addEventListener('abort', stop)
    try {
      const data = await window.orion.vkList(link.vk, job)
      signal.throwIfAborted()
      progress(data.rows.length)
      return {
        ...parseList(JSON.stringify(data.rows), data.name || 'VK'),
        vkNotice:
          'VK · получено ' +
          data.rows.length +
          (data.total ? ' из ' + data.total : '') +
          (data.more || data.total > data.rows.length ? ' · список неполный' : ''),
      }
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
  if (link.youtube) {
    const rows: unknown[] = []
    let name = 'YouTube',
      page = ''
    const id = crypto.randomUUID()
    const cancel = () => window.orion?.youtubeCancel(id)
    signal.addEventListener('abort', cancel)
    try {
      do {
        signal.throwIfAborted()
        const data = await window.orion!.playlistPage(link.youtube, page, id)
        name = data.name || name
        rows.push(...data.rows)
        progress(rows.length)
        if (data.next && data.next === page) throw Error('Повторная страница')
        page = data.next
      } while (page && rows.length <= 10000)
      return parseList(JSON.stringify(rows), name, true)
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  return new Promise<ReturnType<typeof parseList>>((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.className = 'cloud-frame'
    frame.src = 'orion-player://embed/profile.html?import=1&artist=' + link.artist + '&album=' + link.album
    const cleanup = () => {
      clearTimeout(timer)
      frame.remove()
      window.removeEventListener('message', on)
      signal.removeEventListener('abort', stop)
    }
    const stop = () => {
      cleanup()
      reject(Error('Плейлист SoundCloud не ответил'))
    }
    const on = (e: MessageEvent) => {
      if (
        e.source !== frame.contentWindow ||
        e.origin !== 'orion-player://embed' ||
        e.data?.profile !== link.artist
      )
        return
      cleanup()
      try {
        resolve(parseList(JSON.stringify(e.data.rows), link.album?.replaceAll('-', ' '), true))
      } catch (err) {
        reject(err)
      }
    }
    const timer = setTimeout(stop, 18000)
    window.addEventListener('message', on)
    signal.addEventListener('abort', stop)
    document.getElementById('cloud-decks')!.append(frame)
  })
}
