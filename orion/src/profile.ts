import type { Track } from './music'
import { safeCover } from './music.ts'
import { normalize } from './discovery.ts'
import { learnedHandle } from './records.ts'
import { chooseSound, roman } from './ranking.ts'
type PublicTrack = Track & { avatar?: string; restriction?: string }
const denied = new Map<string, { until: number; rows: PublicTrack[] }>()
export function restricted(name: string) {
  const hit = denied.get(slug(name))
  return hit && hit.until > Date.now() ? hit.rows : []
}
type Result = { rows: PublicTrack[]; until: number }
const cache = new Map<string, Result>()
let pending: { handle: string; task: Promise<PublicTrack[]>; stop: () => void } | undefined
const slug = (name: string) => roman(normalize(name)).replaceAll(' ', '')
export function spacedHandle(name: string) {
  const key = roman(normalize(name)).replaceAll(' ', '-')
  if (/^[a-z0-9-]{2,100}$/.test(key) && key.includes('-')) return key
}
export function handleOf(name: string) {
  const key = slug(name.split(/\s*(?:,|&| feat\.? | x )\s*/i)[0])
  if (/^[a-z0-9]{2,100}$/.test(key)) return key
}
export function profileRows(name: string) {
  const handle = handleOf(name)
  const value = handle && cache.get(handle + '||')
  return value && value.until > Date.now() ? value.rows : []
}
export async function profilePhoto(id: number, name: string, signal: AbortSignal) {
  if (pending || !window.orion || signal.aborted) return
  const tracks = await readProfile(name, signal, id)
  const rows = [...tracks, ...restricted(name)]
  if (!rows.length || signal.aborted) return
  const songs = await window.orion.metadata('top', id)
  const hits = new Map<string, PublicTrack[]>()
  for (const s of songs) {
    if (s.artistId !== id || !s.duration) continue
    const match = chooseSound(s, rows) as PublicTrack | undefined
    const handle = match?.permalink?.split('/')[3]
    if (
      !handle ||
      !match?.avatar?.includes('/avatars-') ||
      !match.duration ||
      Math.abs(s.duration - match.duration) > 4
    )
      continue
    const list = hits.get(handle) || []
    if (!list.some((t) => normalize(t.title) === normalize(match.title))) list.push(match)
    hits.set(handle, list)
  }
  const reliable = [...hits].filter(([, list]) => list.length >= 2 || list.some((t) => t.official))
  if (reliable.length !== 1) return
  const [handle, list] = reliable[0]
  return { url: list[0].avatar!, source: 'https://soundcloud.com/' + handle, credit: 'SoundCloud · ' + name }
}
export async function jointProfile(names: string[], signal: AbortSignal) {
  const handle = names.map(handleOf).join('-')
  return loadProfile(names.join(' & '), signal, handle)
}
export function cancelProfile() {
  pending?.stop()
}
export async function readProfile(name: string, signal: AbortSignal, id = 0) {
  const known = learnedHandle(id)
  const base = handleOf(name)
  if (known && /^[a-z0-9_-]+$/.test(known)) return loadProfile(name, signal, known, true)
  const mapping =
    id && typeof window !== 'undefined' ? window.orion?.identity?.(id).catch(() => undefined) : undefined
  const guesses = await loadProfile(name, signal, base)
  if (signal.aborted || guesses.some((t) => t.official)) return guesses
  const verified = await mapping
  if (verified && verified !== base) {
    const linked = await loadProfile(name, signal, verified, true)
    if (linked.length) return linked
  }
  const spaced = spacedHandle(name)
  if (spaced && !guesses.length && !restricted(name).length && spaced !== verified)
    return loadProfile(name, signal, spaced)
  return guesses
}
export async function linkedAlbum(name: string, album: string, albumId: number, signal: AbortSignal) {
  if (!albumId || signal.aborted || !window.orion?.releaseSet) return []
  const source = await window.orion.releaseSet({ artist: name, album, albumId })
  if (!source || signal.aborted) return []
  return loadProfile(name, signal, source.handle, true, source.slug)
}
export async function albumSources(name: string, id: number, album: string, signal: AbortSignal) {
  if (!album || !window.orion?.albumLink || signal.aborted) return []
  const baseSlug = roman(normalize(album.replace(/ - (Single|EP)$/i, ''))).replaceAll(' ', '-')
  const owner = learnedHandle(id) || (await window.orion.identity?.(id).catch(() => undefined))
  const handle = owner || handleOf(name)
  if (!handle || signal.aborted || !baseSlug) return []
  for (const slug of [baseSlug, handle + '-' + baseSlug]) {
    if (signal.aborted) return []
    const link = await window.orion.albumLink({ handle, slug })
    if (link) return loadProfile(name, signal, handle, !!owner, slug)
  }
  return []
}
function loadProfile(name: string, signal: AbortSignal, handle?: string, linked = false, album = '') {
  if (!handle || signal.aborted || typeof document === 'undefined' || !window.orion?.portrait)
    return Promise.resolve([])
  const group = handle + '|' + album + '|' + (linked ? slug(name) : '')
  const hit = cache.get(group)
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.rows)
  if (pending?.handle === group) return pending.task
  cancelProfile()
  let stop = () => {}
  const task = new Promise<PublicTrack[]>((resolve) => {
    const frame = document.createElement('iframe')
    frame.title = 'Профиль SoundCloud'
    frame.className = 'cloud-frame'
    frame.src = 'orion-player://embed/profile.html?artist=' + handle + (album ? '&album=' + album : '')
    const finish = (rows: PublicTrack[], save: boolean) => {
      window.removeEventListener('message', onMessage)
      signal.removeEventListener('abort', stop)
      window.clearTimeout(timer)
      frame.remove()
      pending = undefined
      if (save) {
        if (cache.size >= 20) cache.delete(cache.keys().next().value!)
        cache.set(group, { rows, until: Date.now() + (rows.length ? 600000 : 30000) })
      }
      resolve(rows)
    }
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin !== 'orion-player://embed' ||
        e.source !== frame.contentWindow ||
        e.data?.profile !== handle ||
        !Array.isArray(e.data.rows)
      )
        return
      const rows: PublicTrack[] = []
      const blocked: PublicTrack[] = []
      for (const t of e.data.rows) {
        if (
          typeof t?.title !== 'string' ||
          typeof t.artist !== 'string' ||
          (!linked && slug(t.artist) !== slug(name)) ||
          !/^[1-9]\d{0,14}$/.test(t.cloud) ||
          !Number.isFinite(t.duration) ||
          t.duration < 1
        )
          continue
        const list = t.restriction ? blocked : rows
        list.push({
          restriction: t.restriction,
          isrc: typeof t.isrc === 'string' ? t.isrc : undefined,
          id: 'sc:' + t.cloud,
          cloud: t.cloud,
          title: t.title.slice(0, 200),
          artist: linked ? name : t.artist.slice(0, 200),
          uploader: t.artist.slice(0, 200),
          duration: t.duration,
          cover: safeCover(t.cover),
          avatar: safeCover(t.avatar),
          official: t.official === true,
          permalink:
            typeof t.permalink === 'string' && /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/.test(t.permalink)
              ? t.permalink
              : undefined,
        })
      }
      if (denied.size >= 80) denied.delete(denied.keys().next().value!)
      denied.set(slug(name), {
        until: Date.now() + 600000,
        rows: [...blocked, ...restricted(name)].slice(0, 100),
      })
      finish([...new Map(rows.map((t) => [t.cloud, t])).values()], true)
    }
    stop = () => finish([], false)
    const timer = window.setTimeout(stop, 12500)
    signal.addEventListener('abort', stop, { once: true })
    window.addEventListener('message', onMessage)
    document.getElementById('cloud-decks')!.append(frame)
  })
  pending = { handle: group, task, stop }
  return task
}
