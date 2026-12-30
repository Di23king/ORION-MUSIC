import type { Track } from './music'
import { Pool } from './requests.ts'
const pool = new Pool<{ video?: string; error?: string; remembered?: boolean }>(3, (id) =>
  window.orion?.youtubeCancel?.('yt-' + id),
)
export const queryOf = (t: Track) => (t.artist + ' ' + t.title).trim().slice(0, 300)
export function reserve(t: Track, signal: AbortSignal, priority = 0) {
  const q = queryOf(t)
  if (t.local || t.direct || typeof window === 'undefined' || !window.orion?.youtubeFind) return
  const key = [q.toLowerCase(), t.duration, t.youtubeId].join('|')
  return pool
    .request(key, priority, signal, (id) => window.orion!.youtubeFind(q, t.duration, 'yt-' + id, t.youtubeId))
    .catch(() => ({ video: undefined, remembered: false, error: 'Поиск отменён' }))
}
