import type { Track, Playlist } from './music'
import { safeCover, restoreTrack, unique } from './music.ts'
import type { Now } from './player'
import { roman } from './ranking.ts'
import { normalize } from './discovery.ts'
import { safeSound } from './sound.ts'
export function matches(text: string, query: string) {
  const words = normalize(text).split(' ')
  return normalize(query)
    .split(' ')
    .every((q) =>
      words.some((w) => {
        if (w.includes(q) || (q.length >= 3 && roman(w).includes(roman(q)))) return true
        if (q.length < 4 || Math.abs(w.length - q.length) > 1) return false
        let i = 0
        while (q[i] === w[i] && i < q.length) i++
        if (q.length === w.length)
          return (
            q.slice(i + 1) === w.slice(i + 1) ||
            (w[i] === q[i + 1] && q[i] === w[i + 1] && w.slice(i + 2) === q.slice(i + 2))
          )
        return q.length > w.length ? q.slice(i + 1) === w.slice(i) : q.slice(i) === w.slice(i + 1)
      }),
    )
}
export function enqueue(state: Now, tracks: Track[], next = false) {
  const items = unique(tracks).filter((t) => t.id !== state.current?.id)
  const ids = new Set(items.map((t) => t.id))
  const list = state.queue.filter((t) => !ids.has(t.id))
  list.splice(next ? list.findIndex((t) => t.id === state.current?.id) + 1 : list.length, 0, ...items)
  return list
}
export function moveItem<T>(rows: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows
  const next = rows.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
export function shuffle<T>(rows: T[]) {
  const copy = rows.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
const queueKey = 'orion1.session'
export function loadQueue(empty: Now): Now {
  try {
    const data = JSON.parse(localStorage.getItem(queueKey) || '{}')
    const queue: Track[] = unique(data.queue.map(restoreTrack))
    const current = queue.find((t) => t.id === data.id) || queue[0]
    if (current)
      return { ...empty, current, queue, duration: data.duration || current.duration, pos: data.pos || 0 }
  } catch {
    /* fresh profile */
  }
  return empty
}
export function saveQueue(n: Now) {
  try {
    localStorage.setItem(
      queueKey,
      JSON.stringify({
        queue: n.queue,
        id: n.current?.id,
        duration: n.duration,
        pos: n.duration && n.pos < n.duration - 2 ? Math.floor(n.pos) : 0,
      }),
    )
  } catch {
    /* keep the previous session */
  }
}
const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 250) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
function imported(t: Track) {
  if (!str(t.id) || !str(t.title) || !str(t.artist)) throw Error('Повреждённая запись')
  const track: Track = {
    id: str(t.id),
    artist: str(t.artist),
    title: str(t.title),
    cover: safeCover(t.cover),
    duration: num(t.duration),
    genre: str(t.genre),
  }
  if (t.local === true) {
    if (!/^[a-f\d-]{36}$/i.test(track.id)) throw Error('Неверный ID файла')
    return { ...track, local: true }
  }
  const s = t.lookup
  // Imported catalog rows must go through the same matching as a new search.
  if (!s && /^[1-9]\d{0,14}$/.test(str(t.cloud))) {
    track.id = 'sc:' + t.cloud
    track.cloud = t.cloud
  }
  if (s) track.id = num(s.id) ? 'catalog:' + num(s.id) : 'import:' + crypto.randomUUID()
  if (s)
    track.lookup = {
      title: track.title,
      artist: track.artist,
      id: num(s.id),
      artistId: num(s.artistId),
      albumId: num(s.albumId),
      album: str(s.album),
      disc: num(s.disc),
      number: num(s.number),
      year: str(s.year),
      duration: num(s.duration),
      genre: str(s.genre),
      cover: safeCover(s.cover),
    }
  return restoreTrack(track)
}
export function parseBackup(text: string) {
  const data = JSON.parse(text)
  if (data.format !== 'orion-1' || !Array.isArray(data.playlists) || data.playlists.length > 500)
    throw Error('Неверный формат')
  const playlists: Playlist[] = data.playlists.map((l: Playlist) => {
    if (!str(l.name).trim() || !Array.isArray(l.tracks) || l.tracks.length > 10000)
      throw Error('Неверный плейлист')
    return { id: crypto.randomUUID(), name: str(l.name).slice(0, 60), tracks: unique(l.tracks.map(imported)) }
  })
  const prefs = data.settings
  if (!prefs) return { playlists }
  const look = prefs.look
  if (
    !look ||
    !['light', 'dark', 'system', 'black'].includes(look.mode) ||
    !['silk', 'plain', 'orbit'].includes(look.artwork) ||
    !/^#[a-f0-9]{6}$/i.test(str(look.accent))
  )
    throw Error('Неверная тема')
  return {
    playlists,
    settings: {
      sound: safeSound(prefs.sound),
      volume: Math.min(1, num(prefs.volume)),
      hide: !!prefs.hide,
      hotkeys: prefs.hotkeys !== false,
      readTags: prefs.readTags !== false,
      notifications: prefs.notifications === true,
      look: { mode: look.mode, artwork: look.artwork, accent: str(look.accent), compact: !!look.compact },
    },
  }
}
