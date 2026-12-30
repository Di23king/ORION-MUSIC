import type { Track } from './music'
type Listen = {
  id: string
  artist: string
  title: string
  genre?: string
  at: number
  seconds: number
  plays: number
}
const key = 'orion1.listens'
export let log: Listen[] = []
try {
  const data = JSON.parse(localStorage.getItem(key) || '[]')
  if (Array.isArray(data)) log = data
} catch {
  /* fresh profile */
}
let dirty = false
function flush() {
  if (!dirty) return
  try {
    localStorage.setItem(key, JSON.stringify(log))
    dirty = false
  } catch {
    /* retry on next flush */
  }
}
window.addEventListener('pagehide', flush)
export function clearHistory() {
  log = []
  dirty = true
  flush()
}
export function listen(t: Track, seconds: number, first: boolean) {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  let row = log.at(-1)
  if (first || row?.id !== t.id) {
    row = {
      id: t.id,
      artist: t.artist,
      title: t.title,
      genre: t.genre || t.lookup?.genre,
      at: Date.now(),
      seconds: 0,
      plays: first ? 1 : 0,
    }
    log.push(row)
    if (log.length > 12000) log = log.slice(-12000)
  }
  const old = row.seconds
  row.seconds += seconds
  dirty = true
  if (first || Math.floor(old / 10) !== Math.floor(row.seconds / 10)) flush()
}
export function rank(rows: Listen[], field: 'artist' | 'title' | 'genre') {
  const counts = new Map<string, number>()
  for (const r of rows) {
    const value = field === 'title' ? r.artist + ' — ' + r.title : r[field]
    if (value && r.plays) counts.set(value, (counts.get(value) || 0) + r.plays)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5)
}
export function taste() {
  return { artists: rank(log, 'artist').map((x) => x[0]), genres: rank(log, 'genre').map((x) => x[0]) }
}
