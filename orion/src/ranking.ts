import type { Song } from './discovery'
import { normalize } from './discovery.ts'
import type { Track } from './music'
const bad =
  /(?:^|[^\p{L}\d])(?:remix|sped[ -]?up|slowed|speed[ -]?up|cover|live|type beat|mashup|edit|instrumental|remake|караоке|ремикс|кавер|бит|реакция|reaction|концерт|туториал|nightcore|bass boosted|tutorial|review|обзор|разбор)(?![\p{L}\d])/iu
const bare = (x: string) =>
  normalize(
    x
      .replace(
        /\s*[([](?:official (?:audio|video|music video)|audio|lyrics?|single version|album version|original mix|explicit|оригинал|официальное аудио|полная версия)[)\]]\s*$/iu,
        '',
      )
      .replace(/\s+[-–—]?\s*(?:official audio|полная версия)\s*$/iu, '')
      .replace(/\s*[([](?:feat\.?|ft\.?|prod\.?)\s+[^)\]]*[)\]]/giu, '')
      .replace(/\s*[[(]?prod\.?\s+(?:by )?.*$/iu, '')
      .replace(/\s*\((?:feat|ft)\.?\s+[^)]+\)$/iu, ''),
  )
const asWords = (haystack: string, needle: string) =>
  !!needle && (' ' + haystack + ' ').includes(' ' + needle + ' ')
const compact = (v: string) => normalize(v).replaceAll(' ', '')
export function recordingQuery(song: Song) {
  return (
    song.artist.replace(/\s*[,;&$]+\s*/g, ' ').trim() +
    ' ' +
    song.title.replace(/\s*\(feat\.? .+?\)/gi, '')
  )
    .trim()
    .slice(0, 150)
}
export function rankSounds(query: string, tracks: Track[]) {
  const q = normalize(query)
  const terms = q.split(' ').filter(Boolean)
  return tracks
    .map((t, i) => {
      const artist = normalize(t.artist),
        name = normalize(t.title),
        both = artist + ' ' + name
      const words = terms.filter((s) => asWords(both, s)).length
      const score =
        words * 16 +
        (asWords(both, q) ? 14 : 0) +
        (t.official ? 5 : 0) +
        (artist === q || name === q || both === q ? 20 : 0) -
        (bad.test(t.title) && !bad.test(query) ? 48 : 0) -
        (t.duration > 950 ? 8 : 0) -
        i * 1.25
      return { t, score }
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t)
}
// Match "Artist — Title" and "Title — Artist" against a complete credit.
// Transliteration is limited to artist names and still requires the exact song title.
const letters = 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
const latin = 'a b v g d e zh z i y k l m n o p r s t u f h ts ch sh shch _ y _ e yu ya'.split(' ')
export const roman = (s: string) => s.replace(/[а-я]/g, (c) => latin[letters.indexOf(c)]).replaceAll('_', '')
const joinCredits = (text: string) => text.replace(/\s+(?:feat|ft|x|и)\s+/gu, ' ')
function credits(song: Song) {
  const full = normalize(song.artist)
  const guests = song.title.match(/[([](?:feat\.?|ft\.?)\s+([^\])]+)/iu)?.[1]
  const parts = song.artist.split(/\s*(?:,|;|&|\/| feat\.? | ft\.? | x | и )\s*/i).map(normalize)
  const labels = new Set(
    [full, ...parts, ...(guests ? [full + ' ' + normalize(guests)] : [])].filter(Boolean),
  )
  if (parts.length === 2) labels.add(parts[1] + ' ' + parts[0])
  return [...labels]
}
// A shared song title by a different artist is never enough to auto-play a match.
export function chooseSound(song: Song, hits: Track[]) {
  const name = bare(song.title)
  const versions = (v: string) =>
    normalize(v)
      .split(' ')
      .filter((x) =>
        /^(remix|edit|instrumental|karaoke|cover|live|acoustic|slowed|nightcore|sp[e]+d|кавер|ремикс|концерт|ускоренная)$/.test(
          x,
        ),
      )
      .sort()
      .join(' ')
  const version = versions(song.title)
  const artist = normalize(song.artist)
  const aliases = credits(song)
  const names = new Set(aliases.map((a) => compact(joinCredits(a))))
  const spellings = new Set([...names].filter((a) => a.length >= 4).map(roman))
  const isCredit = (s: string) => {
    const key = compact(joinCredits(normalize(s)))
    return names.has(key) || (key.length >= 4 && spellings.has(roman(key)))
  }
  if (!name || !artist) return
  let best: Track | undefined
  let high = -Infinity
  for (const [i, t] of hits.entries()) {
    if (/\b(?:snippet|teaser|preview|trailer)\b|(?:^|\s)(?:сниппет|отрывок)(?:\s|$)/iu.test(t.title)) continue
    if (versions(t.title) !== version) continue
    if (song.isrc && t.isrc && song.isrc.toUpperCase() !== t.isrc.toUpperCase()) continue
    if (!t.cloud || (!t.duration && !t.verifyDuration) || (!bad.test(song.title) && bad.test(t.title)))
      continue
    const diff = song.duration && t.duration ? Math.abs(t.duration - song.duration) : 0
    if (diff > Math.max(6, Math.min(12, song.duration * 0.045)) || (!song.duration && t.duration > 900))
      continue
    const title = bare(t.title)
    const by = compact(t.artist)
    const same = isCredit(t.artist) || Boolean(t.uploader && isCredit(t.uploader) && t.official)
    const full =
      (title.endsWith(' ' + name) && isCredit(title.slice(0, -name.length - 1))) ||
      (title.startsWith(name + ' ') && isCredit(title.slice(name.length + 1)))
    const annotated = title.startsWith(name + ' ') && /^(?:feat|ft) /.test(title.slice(name.length + 1))
    const withGuest =
      annotated &&
      same &&
      isCredit(t.artist + ' ' + title.slice(name.length + 1).replace(/^(?:feat|ft) /, ''))
    const titleMatches =
      title === name ||
      (name.length >= 4 && compact(title) === compact(name)) ||
      (name.length >= 5 && song.duration > 0 && diff <= 3 && roman(name) === roman(title))
    if (!(same && titleMatches) && !full && !withGuest) continue
    const score =
      (same ? 50 : 0) +
      (title === name ? 15 : 0) +
      (compact(artist) === by ? 8 : 0) +
      (t.uploader && isCredit(t.uploader) ? 14 : 0) +
      (t.official ? 4 : 0) -
      diff * 2 -
      i
    if (score > high) {
      high = score
      best = t
    }
  }
  return best
}
export function fromSong(song: Song): Track {
  return {
    id: 'catalog:' + song.id,
    title: song.title,
    artist: song.artist,
    duration: song.duration,
    cover: song.cover,
    lookup: song,
    genre: song.genre,
    isrc: song.isrc,
  }
}

// Do not fall back to a different song when a recording is unavailable.
export function matchingSounds(song: Song, hits: Track[], excluded = new Set<string>()) {
  const used = new Set(excluded)
  const result: Track[] = []
  while (result.length < 2) {
    const next = chooseSound(
      song,
      hits.filter((t) => t.cloud && !used.has(t.cloud)),
    )
    if (!next?.cloud) break
    used.add(next.cloud)
    result.push(next)
  }
  return result
}
export function lookupFor(t: Track): Song {
  return (
    t.lookup ?? {
      id: 0,
      artist: t.artist,
      title: t.title,
      duration: t.duration,
      artistId: 0,
      album: '',
      albumId: 0,
      disc: 1,
      number: 0,
    }
  )
}
export function queriesFor(song: Song) {
  const full = recordingQuery(song)
  const lead = song.artist.split(/\s*(?:,|&| feat\.? | x )\s*/i)[0].trim()
  const simple = recordingQuery({ ...song, artist: lead })
  return [...new Set([full, simple])]
}
