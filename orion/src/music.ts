import type { Metadata, Song } from './discovery'
export type Track = {
  youtubeId?: string
  viaYT?: boolean
  matched?: boolean
  isrc?: string
  verifiedAt?: number
  genre?: string
  permalink?: string
  verifyDuration?: boolean
  engine?: number
  direct?: boolean
  video?: string
  cloud?: string
  uploader?: string
  official?: boolean
  lookup?: Song
  remix?: boolean
  id: string
  title: string
  artist: string
  duration: number
  cover?: string
  local?: boolean
}
export type SearchStats = {
  total: number
  available: number
  blocked: number
  preview: number
  embedding: number
  private: number
  incomplete: number
}
export type SearchPage = { requiresAccess?: boolean; cached?: boolean; hits: Track[]; stats: SearchStats }
export type SearchInfo = {
  checks?: string[]
  times?: { source: number; widget: number; audio: number; total: number }
  cache?: string
  reason?: string
  engines?: string[]
  videos?: number
  prior?: boolean
  phase: string
  pages: SearchStats[]
  candidates: number
  attempts: number
}
export type Playlist = { id: string; name: string; tracks: Track[] }
export type Connection = { mode: 'system' | 'http' | 'socks5'; port?: number }
export type Network = {
  prefs: Connection
  sites: { id: string; name: string; host?: string; code?: string }[]
}
declare global {
  interface Window {
    orion?: {\n      authRequest(path: string, options: { method?: string; body?: string; authorization?: string }): Promise<{ status: number; data: any }>
      vkList(
        id: string,
        request: string,
      ): Promise<{ name: string; rows: unknown[]; total: number; more: boolean }>
      playlistPage(
        id: string,
        page: string,
        request: string,
      ): Promise<{ name: string; next: string; rows: unknown[] }>
      youtubeFind(
        query: string,
        duration: number,
        id: string,
        preferred?: string,
      ): Promise<{ video?: string; error?: string; remembered?: boolean }>
      youtubeCancel(id: string): void
      youtubePlayed(q: string, id: string): void
      metadata<K extends keyof Metadata>(kind: K, value: string | number, id?: string): Promise<Metadata[K][]>
      albumLink(args: { handle: string; slug: string }): Promise<string | undefined>
      releaseSet(args: {
        artist: string
        album: string
        albumId: number
      }): Promise<{ handle: string; slug: string } | undefined>
      releaseArt(args: {
        artist: string
        album: string
        title: string
        duration: number
      }): Promise<string | undefined>
      recording(args: {
        artist: string
        title: string
        duration: number
      }): Promise<{ mbid: string; isrc?: string; links: string[] } | undefined>
      identity(id: number): Promise<string | undefined>
      lyrics(args: {
        refresh?: boolean
        artist: string
        title: string
        album: string
        duration: number
      }): Promise<string | undefined>
      desktop(
        key?: 'tray' | 'startup' | 'cache',
        value?: boolean,
      ): Promise<{ packaged: boolean; startup: boolean; tray: boolean; size: number }>
      notify(title: string, body: string): void
      onToggle(fn: () => void): () => void
      backup(text?: string): Promise<string | true | undefined>
      copyNetwork(info?: SearchInfo): Promise<void>
      cancel(id: string): void
      searchPage(text: string, general: boolean, id?: string, link?: string): Promise<SearchPage>
      network(): Promise<Network>
      checkNetwork(): Promise<Network>
      connection(prefs: Connection): Promise<Network>
      chart(): Promise<Song[]>
      portrait(id: number, name: string): Promise<import('./artCache').Photo | undefined>
      albumsChart(): Promise<import('./discovery').Album[]>
      sounds(text: string): Promise<Track[]>
      pick(): Promise<Track[]>
      list(): Promise<Track[]>
      tags(ids: string[]): Promise<Track[]>
    }
  }
}

export function provider(t: Track) {
  return t.viaYT ? 'YouTube' : t.local ? 'На ПК' : t.cloud ? 'SoundCloud' : 'Подобрать'
}
export function source(t: Track) {
  if (!t.local || t.cloud || t.video || t.lookup) throw Error('Для этой записи нужен встроенный плеер')
  return 'orion-track://library/' + t.id
}
// Keep IDs stable across favorites, history and playlists. Only look up music when requested.
export function restoreTrack(t: Track): Track {
  if (t.local || (t.cloud && !t.video)) return t
  const cover = safeCover(t.cover) || safeCover(t.lookup?.cover)
  if (t.lookup) {
    const { lookup, id } = t
    return {
      id,
      ...(typeof t.matched === 'boolean' ? { matched: t.matched } : {}),
      ...(t.youtubeId ? { youtubeId: t.youtubeId, verifiedAt: t.verifiedAt } : {}),
      title: lookup.title,
      artist: lookup.artist,
      duration: lookup.duration,
      cover,
      lookup,
      remix: t.remix,
    }
  }
  const parts = t.title.split(/\s+[-–—]\s+/)
  const artist = (parts.length > 1 ? parts.shift()!.trim() : t.artist).replace(/\s*[-–—]\s*Topic$/i, '')
  const title =
    parts
      .join(' — ')
      .replace(
        /\s*[[（(](?:official )?(?:music video|audio|video|visualizer|lyric video|lyrics|hd|4k)[）)\]]/gi,
        '',
      )
      .trim() || t.title
  const duration = Number.isFinite(t.duration) ? t.duration : 0
  const lookup: Song = {
    id: 0,
    artist,
    title,
    duration,
    artistId: 0,
    album: '',
    albumId: 0,
    disc: 1,
    number: 0,
  }
  return { id: t.id, artist, title, duration, lookup, cover, remix: t.remix }
}
export function safeCover(url?: string) {
  if (
    typeof url === 'string' &&
    /^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-1200$/.test(url)
  )
    return url
  if (typeof url === 'string' && /^orion-track:\/\/art\/[a-f0-9-]{36}$/i.test(url)) return url
  return typeof url === 'string' &&
    /^https:\/\/(?:i\d+\.sndcdn\.com|[a-z0-9-]+\.mzstatic\.com|(?:thumb|upload)\.wikimedia\.org)\/[^\s"'<>\\]+$/i.test(
      url,
    )
    ? url
    : undefined
}
export function restoreLibrary<T>(key: string, value: T): T {
  if (!Array.isArray(value)) return value
  if (key === 'favorites' || key === 'recent') return value.map(restoreTrack) as T
  if (key === 'playlists')
    return value.map((l: Playlist) => ({ ...l, tracks: l.tracks.map(restoreTrack) })) as T
  return value
}
export function unique(tracks: Track[]) {
  const result: Track[] = []
  const ids = new Map<string, number>()

  for (const t of tracks) {
    const keys = ['id:' + t.id]

    if (!t.local && !t.remix && !t.direct) {
      if (t.cloud) keys.push('sc:' + t.cloud)
      if (t.lookup?.id) keys.push('catalog:' + t.lookup.id)
    }

    const index = keys.map((k) => ids.get(k)).find((i) => i !== undefined)

    if (index !== undefined) {
      const old = result[index]
      if (old === t) continue

      result[index] = {
        ...old,
        cover:
          safeCover(old.cover) ||
          safeCover(t.cover) ||
          safeCover(old.lookup?.cover) ||
          safeCover(t.lookup?.cover),
        genre: old.genre || t.genre,
        cloud: old.cloud || t.cloud,
        lookup: old.lookup || t.lookup,
        permalink: old.permalink || t.permalink,
        engine: old.cloud ? old.engine : t.engine,
        uploader: old.cloud ? old.uploader : t.uploader,
        official: old.cloud ? old.official : t.official,
        duration: old.duration || t.duration,
      }

      for (const k of keys) ids.set(k, index)
      continue
    }

    for (const k of keys) ids.set(k, result.length)

    const cover = safeCover(t.cover) || safeCover(t.lookup?.cover)
    result.push(cover === t.cover ? t : { ...t, cover })
  }

  return result
}

export function toggle(tracks: Track[], t: Track) {
  return tracks.some((a) => a.id === t.id) ? tracks.filter((a) => a.id !== t.id) : [t, ...tracks]
}
export function mix(likes: Track[], recent: Track[], saved: Track[], other: Track[]) {
  const artists = new Set(likes.map((t) => t.artist))
  const liked = new Set(likes.map((t) => t.id))
  const last = new Set(recent.slice(0, 3).map((t) => t.id))
  return unique([...likes, ...recent, ...saved, ...other])
    .map((t) => {
      const weight = (liked.has(t.id) ? 4 : artists.has(t.artist) ? 3 : 1) * (last.has(t.id) ? 0.35 : 1)
      return { t, score: Math.random() ** (1 / weight) }
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t)
}
export function time(n: number) {
  if (!Number.isFinite(n)) return '0:00'
  return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
}

// Keep alternate versions available through the filter.
const versionMarker =
  /(?:^|[^\p{L}\p{N}])(?:(?:ai|suno)[\s_-]+cover|re[\s_-]?mix(?:es|ed)?|rmx|ремикс(?:ы|а)?|type[\s_-]*beats?|(?:free|instrumental)[\s_-]+beats?|тайп[\s_-]*бит|инструментал|instrumental|mash[\s_-]?up|мэшап|bootleg|slowed|sped[\s_-]*up|speed[\s_-]*up|nightcore|bass[ -]?boosted|screwed)(?![\p{L}\p{N}])/iu
const editMarker = /(?:^|[\s([\-_])(?:flip|edit|rework|beat|бит)(?:\s*[\])]|\s*$|\s*\d{2,3}\s*bpm)/iu

export function isAlternate(track: Track): boolean {
  if (track.local) return false
  const title = track.title.normalize('NFKC')
  return Boolean(track.remix) || versionMarker.test(title) || editMarker.test(title)
}
