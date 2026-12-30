import type { Track, SearchInfo, SearchPage, SearchStats } from './music'
import type { Song } from './discovery'
import { queriesFor, recordingQuery } from './ranking.ts'
import { normalize } from './discovery.ts'

// These are public widget references. Playback is always requested from SoundCloud.
// Known public links also seed exact catalog matches, subject to a widget duration check.
export const sampleTracks: Track[] = [
  { id: 'sc:2184739619', cloud: '2184739619', title: 'Habits', artist: 'OsamaSon', duration: 0 },
  { id: 'sc:2184736687', cloud: '2184736687', title: 'Addicted', artist: 'OsamaSon', duration: 0 },
  { id: 'sc:2184735455', cloud: '2184735455', title: 'Get Away', artist: 'OsamaSon', duration: 0 },
  {
    id: 'sc:2459233053',
    cloud: '2459233053',
    title: 'Нас укроет ночь',
    artist: 'MACAN & Kiliana',
    duration: 165,
  },
  { id: 'sc:1394411692', cloud: '1394411692', title: 'LIPSTICK', artist: 'Kai Angel & 9mice', duration: 118 },
  { id: 'sc:317594712', cloud: '317594712', title: 'Magnolia', artist: 'Playboi Carti', duration: 182 },
]
export function newInfo(): SearchInfo {
  return { phase: 'idle', pages: [], candidates: 0, attempts: 0 }
}
let current = newInfo()
let live: (() => SearchInfo) | undefined
export function recordAttempt(info: SearchInfo, snapshot?: () => SearchInfo) {
  current = info
  live = snapshot
}
export function finishAttempt(info: SearchInfo) {
  if (current === info) live = undefined
}
export function lastAttempt() {
  return live?.() ?? current
}
export type Request = { q: string; general: boolean; link?: string }
export function plan(song: Song): Request[] {
  const variants = queriesFor(song)
  const title = recordingQuery({ ...song, artist: '' })
  const lead = song.artist.split(/\s*(?:,|&| feat\.? | x )\s*/i)[0].trim()
  const reverse = (title + ' ' + lead).trim().slice(0, 150)
  if (variants.length === 1 && normalize(reverse) !== normalize(variants[0])) variants.push(reverse)
  const requests = variants.map((q) => ({ q, general: false }))
  // An unfiltered API response can also explain blocked or preview-only results.
  requests.push({ q: normalize(title).length >= 6 ? title : variants[0], general: true })
  return requests.slice(0, 3)
}
import { sourcePool } from './requests.ts'
export function page(request: Request, signal?: AbortSignal, priority = 1): Promise<SearchPage> {
  const key = request.link || Number(request.general) + ':' + normalize(request.q)
  return sourcePool.request(key, priority, signal, (id) =>
    window.orion!.searchPage(request.q, request.general, id, request.link),
  )
}
export function emptyReason(stats: SearchStats[]) {
  const any = stats.some((p) => p.available > 0)
  if (any)
    return {
      phase: 'mismatch',
      message: 'Есть записи, но название, исполнитель или длительность отличаются. Выбери версию.',
    }
  if (!stats.length) return { phase: 'offline', message: 'Не удалось получить результаты SoundCloud.' }
  if (!stats.some((p) => p.total)) return { phase: 'empty', message: 'SoundCloud вернул пустой список.' }
  const only = (k: keyof SearchStats) => stats.every((p) => p.total === p[k])
  const phase = 'unavailable'
  if (only('blocked'))
    return { phase, message: 'SoundCloud запретил воспроизведение всех найденных записей.' }
  if (only('preview')) return { phase, message: 'SoundCloud вернул только короткие фрагменты.' }
  if (only('embedding')) return { phase, message: 'Для этих треков отключён встроенный плеер.' }
  if (only('incomplete')) return { phase, message: 'В ответе SoundCloud не хватает данных для запуска.' }
  return { phase, message: 'В выдаче SoundCloud нет полных записей, разрешённых для встроенного плеера.' }
}
export async function textSearch(q: string, signal?: AbortSignal) {
  let first: SearchPage
  try {
    first = await page({ q, general: false }, signal)
  } catch {
    return page({ q, general: true }, signal)
  }
  if (first.requiresAccess || first.hits.length) return first
  try {
    const next = await page({ q, general: true }, signal)
    if (next.hits.length || !first.stats.total) return next
  } catch {
    /* use the first valid page */
  }
  return first
}
