import type { Track } from './music'
import { unique } from './music.ts'
import { normalize } from './discovery.ts'
const key = 'orion11.feedback'
type Feedback = { track?: Track; hidden?: boolean; skip?: number; reason?: string; at?: number }
const data = new Map<string, Feedback>()
try {
  for (const [id, value] of JSON.parse(localStorage.getItem(key) || '[]')) data.set(id, value)
} catch {
  /* empty */
}
export const identity = (t: Track) =>
  normalize(t.artist) + '|' + normalize(t.title.replace(/\s*\((?:feat|ft)\..*?\)/gi, ''))
export const codeOf = (t: Track) => (t.isrc || t.lookup?.isrc || '').replace(/-/g, '').toUpperCase()
export function distinct(tracks: Track[]) {
  const keys = new Set<string>()
  return tracks.filter((t) => {
    const labels = [identity(t), codeOf(t)].filter(Boolean)
    if (labels.some((x) => keys.has(x))) return false
    labels.forEach((k) => keys.add(k))
    return true
  })
}
const exclusions = new Map<string, Track>()
for (const [id, value] of data)
  if (value.hidden) exclusions.set(id, value.track || { id, artist: 'Архив', title: id, duration: 0 })
export function excluded() {
  return [...exclusions.values()]
}
export function hidden(t: Track) {
  return (
    !!data.get(t.id)?.hidden ||
    excluded().some((x) => identity(x) === identity(t) || (!!codeOf(t) && codeOf(x) === codeOf(t)))
  )
}
export function feedback(t: Track) {
  return data.get(t.id) || {}
}
export function mark(t: Track, patch: Feedback) {
  if (patch.hidden === false) {
    for (const entry of excluded())
      if (
        entry.id === t.id ||
        identity(t) === identity(entry) ||
        (codeOf(t) && codeOf(t) === codeOf(entry))
      ) {
        exclusions.delete(entry.id)
        data.set(entry.id, { ...data.get(entry.id), hidden: false, track: undefined })
      }
  }
  if (patch.hidden)
    exclusions.set(t.id, {
      id: t.id,
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      isrc: codeOf(t),
    })
  const row = { ...feedback(t), ...patch, track: exclusions.get(t.id) }
  data.delete(t.id)
  data.set(t.id, row)
  if (data.size > 1500) {
    for (const [id, v] of data)
      if (!v.hidden) {
        data.delete(id)
        break
      }
  }
  try {
    localStorage.setItem(key, JSON.stringify([...data]))
  } catch {
    /* memory only */
  }
}
export function wave(
  candidates: Track[],
  likes: Track[],
  recent: Track[],
  artists: string[],
  history: { id: string; plays: number; genre?: string; artist: string }[],
  now: number,
) {
  const counts = new Map<string, number>(),
    genres = new Map<string, number>()
  const favorite = new Set([...artists, ...likes.map((t) => t.artist)].map(normalize))
  const liked = new Set(likes.map((t) => t.id)),
    last = new Set(recent.slice(0, 20).flatMap((t) => [t.id, identity(t)]))
  for (const h of history) {
    counts.set(h.id, (counts.get(h.id) || 0) + h.plays)
    if (h.genre) genres.set(h.genre, (genres.get(h.genre) || 0) + h.plays)
  }
  const ranked = distinct(unique(candidates))
    .filter((t) => {
      const f = feedback(t)
      return (
        !hidden(t) &&
        (!f.reason ||
          now - (f.at || 0) > (/сеть|подключ|времен|ответил|лиценз/i.test(f.reason) ? 90000 : 1800000))
      )
    })
    .map((t) => {
      const f = feedback(t)
      const plays = counts.get(t.id) || 0
      const fresh = Date.parse(t.lookup?.date || '') > now - 180 * 86400000
      const score =
        (favorite.has(normalize(t.artist)) ? 5 : 0) +
        (liked.has(t.id) ? 3 : 0) +
        Math.min(3, Math.log2(1 + (genres.get(t.genre || '') || 0))) +
        (plays ? Math.min(2, Math.log2(plays + 1)) : 4) +
        (fresh ? 2 : 0) +
        (t.local || t.verifiedAt ? 16 : t.cloud ? 7 : 0) -
        (last.has(t.id) || last.has(identity(t)) ? 23 : 0) -
        Math.min(10, (f.skip || 0) * 2) -
        (f.reason && now - (f.at || 0) < 3600000 ? 25 : 0) +
        Math.random() * 3
      return { score, t }
    })
    .sort((a, b) => b.score - a.score)
  const out: Track[] = []
  // Start from a recently confirmed source if possible. Keep discovery in the following slots.
  const ready = ranked.findIndex(
    ({ t }) => (t.local || t.verifiedAt) && !feedback(t).reason && !last.has(t.id) && !last.has(identity(t)),
  )
  if (ready >= 0) out.push(ranked.splice(ready, 1)[0].t)
  while (ranked.length && out.length < 80) {
    const reliable = ranked.filter((x) => x.t.local || x.t.verifiedAt)
    const fresh = ranked.filter((x) => !last.has(identity(x.t)) && !last.has(x.t.id))
    const group =
      fresh.length &&
      (out.length % 3 === 1 || !reliable.some((x) => !last.has(x.t.id) && !last.has(identity(x.t))))
        ? fresh
        : reliable.length
          ? reliable
          : ranked
    const next = group.find((x) => !out.slice(-2).some((t) => t.artist === x.t.artist)) || group[0]
    const i = ranked.indexOf(next)
    out.push(ranked.splice(Math.max(i, 0), 1)[0].t)
  }
  return out
}
