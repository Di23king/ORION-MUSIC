import type { Song } from './discovery'
import { safeCover } from './music'
import { Pool } from './requests'
const pool = new Pool<string | undefined>(3)
const key = 'orion111.art'
const restored = new Map<number, { url: string; until: number }>()
try {
  for (const [id, value] of JSON.parse(localStorage.getItem(key) || '[]')) {
    if (value.until > Date.now() && safeCover(value.url)) restored.set(id, value)
  }
} catch {
  /* session only */
}
export function cachedArt(id?: number) {
  return id ? restored.get(id)?.url : undefined
}
export function upgrade(url?: string) {
  return safeCover(url)
    ?.replace(/\/\d+x\d+bb\./, '/1200x1200bb.')
    .replace('-large.', '-t500x500.')
}
export function repair(id: number, song: Song | undefined, failed: string, signal: AbortSignal) {
  return pool.request(String(id), 2, signal, async () => {
    const api = window.orion
    if (!api) return
    const rows = await api.metadata('album', id).catch(() => [])
    const candidate = rows.find((x) => x.albumId === id && (!song?.id || x.id === song.id))
    let url = upgrade(candidate?.cover)
    if (!url || url === failed) {
      if (!song) return
      const { title, album, duration, artist } = song
      url = safeCover(await api.releaseArt({ title, album, duration, artist }))
    }
    if (!url || url === failed) return
    if (restored.size >= 500) restored.delete(restored.keys().next().value!)
    restored.set(id, { url, until: Date.now() + 7 * 86400000 })
    try {
      localStorage.setItem(key, JSON.stringify([...restored]))
    } catch {
      /* session only */
    }
    return url
  })
}
