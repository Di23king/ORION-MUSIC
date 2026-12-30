import type { Track } from './music'
export type Artist = { id: number; name: string; genre: string }
export type Album = {
  id: number
  title: string
  artist: string
  count: number
  year: string
  date?: string
  genre?: string
  artistId?: number
  cover?: string
}
export type Song = {
  date?: string
  isrc?: string
  mbid?: string
  id: number
  title: string
  artist: string
  artistId: number
  genre?: string
  year?: string
  album: string
  albumId: number
  cover?: string
  duration: number
  disc: number
  number: number
}

export type Metadata = {
  artist: Artist
  findAlbums: Album
  albums: Album
  album: Song
  top: Song
  songs: Song
}
export function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
const simplify = (s: string) => normalize(s.replace(/\s*[([](feat\.?|ft\.?|prod\.?)\s+[^)\]]*[)\]]/giu, ''))
export const titleOf = (a: Album) => a.title.replace(/\s+-\s+(single|ep)$/i, '')

export function closeArtist(a: Artist, query: string) {
  const n = normalize(a.name),
    q = normalize(query)
  return (
    n === q ||
    (n.length >= 6 &&
      Math.abs(q.length - n.length) <= 1 &&
      q.split('').filter((v, i) => v !== n[i]).length <= 1)
  )
}
// Build once per search or collection change, rather than normalizing the entire library per song.
export function buildMatcher(pool: Track[]) {
  const byLabel = new Map<string, Track[]>()
  function index(label: string, t: Track) {
    const found = byLabel.get(label)
    if (found) found.push(t)
    else byLabel.set(label, [t])
  }
  for (const t of pool) {
    if (t.remix || t.cloud || t.video || t.lookup) continue
    const title = simplify(t.title)
    index(title, t)
    index(normalize(t.artist) + ' ' + title, t)
  }
  return (song: Song) => {
    const name = simplify(song.title)
    const artists = song.artist
      .split(/\s*(?:,|&| feat\.? )\s*/i)
      .map(normalize)
      .filter(Boolean)
    const seconds = song.duration
    const whole = normalize(song.artist)
    const credit = song.title.match(/[([]feat\.?\s+([^\])]+)/iu)?.[1]
    const labels = [
      ...artists,
      whole,
      ...(credit ? [whole + ' feat ' + normalize(credit), whole + ' ft ' + normalize(credit)] : []),
    ]

    if (!name || !artists.length) return
    let online: Track | undefined
    for (const a of labels) {
      for (const t of byLabel.get(a + ' ' + name) ?? []) {
        if (t.local) return t
        if (seconds && t.duration && Math.abs(seconds - t.duration) > Math.max(7, 0.06 * seconds)) continue
        online ??= t
      }
    }
    return online
  }
}
export function match(song: Song, pool: Track[]) {
  return buildMatcher(pool)(song)
}
export function noDuplicates(list: Song[]) {
  const seen = new Set<string>()
  return list.filter((s) => {
    const key = normalize(s.title + s.artist)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function albumFrom(song: Song): Album {
  return {
    id: song.albumId,
    title: song.album,
    year: song.year || '',
    artist: song.artist,
    artistId: song.artistId,
    cover: song.cover,
    count: 0,
    genre: song.genre,
  }
}
