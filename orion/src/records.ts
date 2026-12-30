import type { Track } from './music'
import { normalize } from './discovery.ts'
import { chooseSound } from './ranking.ts'
const key = 'orion11.recordings'
const entries = new Map<string, Track>()
const byCloud = new Map<string, Track>()
const index = new Map<string, Track[]>()
function rebuild() {
  index.clear()
  byCloud.clear()
  for (const t of entries.values()) {
    if (t.cloud) byCloud.set(t.cloud, t)
    const k = normalize(t.title.split(' (')[0])
    const list = index.get(k) || []
    list.push(t)
    index.set(k, list)
  }
}
try {
  for (const t of JSON.parse(localStorage.getItem(key) || '[]')) {
    if (t?.id && t.verifiedAt && /^[1-9]\d{0,14}$/.test(t.cloud)) entries.set(t.id, t)
  }
} catch {
  /* A damaged index must not affect the original library. */
}
rebuild()
export function confirmed(t: Track) {
  if (t.local || !t.cloud || t.video || !/^[1-9]\d{0,14}$/.test(t.cloud)) return t
  const row = { ...t, direct: undefined, verifiedAt: Date.now(), isrc: t.isrc || t.lookup?.isrc }
  entries.delete(t.id)
  entries.set(t.id, row)
  if (entries.size > 1200) entries.delete(entries.keys().next().value!)
  rebuild()
  try {
    localStorage.setItem(key, JSON.stringify([...entries.values()]))
  } catch {
    /* retain session index */
  }
  return row
}
export function recordings() {
  return [...entries.values()].reverse()
}
export function hydrate(t: Track) {
  if (t.local || (t.youtubeId && !t.cloud)) return t
  const exact = entries.get(t.id) || (t.cloud ? byCloud.get(t.cloud) : undefined)
  const row =
    exact ||
    (t.lookup && !t.cloud && chooseSound(t.lookup, index.get(normalize(t.title.split(' (')[0])) || []))
  if (
    !row ||
    (t.cloud && row.cloud !== t.cloud) ||
    (t.lookup?.isrc && row.isrc && row.isrc !== t.lookup.isrc)
  )
    return t
  return {
    ...row,
    ...t,
    cloud: row.cloud,
    cover: t.lookup?.cover || t.cover || row.cover,
    permalink: row.permalink,
    verifiedAt: row.verifiedAt,
    duration: row.duration || t.duration,
    lookup: t.lookup || row.lookup,
  }
}
export function learnedHandle(id: number) {
  if (!id) return
  for (const t of recordings()) {
    if (
      t.official &&
      normalize(t.uploader || '') === normalize(t.lookup?.artist || '') &&
      t.lookup?.artistId === id &&
      t.permalink?.startsWith('https://soundcloud.com/')
    )
      return t.permalink.split('/')[3]
  }
}
