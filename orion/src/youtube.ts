import type { Song } from './discovery'
import { normalize } from './discovery.ts'
import type { Track } from './music'
const bad =
  /(?:^|[^\p{L}\d])(?:remix|sped[ -]?up|slowed|speed[ -]?up|cover|live|type beat|mashup|edit|instrumental|remake|караоке|ремикс|кавер|бит|реакция|reaction|концерт|туториал|nightcore|bass boosted|tutorial|review|обзор|разбор)(?![\p{L}\d])/iu
const clip =
  /(?:official (?:music )?video|music video|клип|реакция|reaction|борьба|official mv|offical video|обзор|тизер|teaser|концерт|shorts|challenge|lyrics? video|official visualizer)/iu
const taggedAudio = /\b(?:official audio|audio|visualizer)\b/i
const bare = (x: string) => normalize(x.replace(/\s*[([](?:feat\.?|ft\.?|prod\.?)\s+[^)\]]*[)\]]/giu, ''))
const asWords = (haystack: string, needle: string) =>
  !!needle && (' ' + haystack + ' ').includes(' ' + needle + ' ')
const musical = (track: Track) => !!(track.official || /[-–—]\s*topic$/i.test(track.artist))
const credits = (song: Song) =>
  song.artist
    .split(/\s*(?:,|&| feat\.? | x )\s*/i)
    .map(normalize)
    .filter(Boolean)
export function rankVideos(query: string, videos: Track[]) {
  const q = normalize(query)
  const terms = q.split(' ').filter(Boolean)
  const score = (t: Track) => {
    const artist = normalize(t.artist),
      name = normalize(t.title),
      both = artist + ' ' + name
    const words = terms.filter((s) => asWords(both, s)).length
    return (
      words * 18 +
      (asWords(both, q) ? 12 : 0) +
      (musical(t) ? 23 : 0) +
      (musical(t) && asWords(q, name) ? 14 : 0) +
      (/[-–—]\s*topic$/i.test(t.artist) ? 15 : 0) +
      (taggedAudio.test(t.title) ? 13 : 0) +
      (asWords(q, artist) ? 11 : 0) +
      (name === q || artist === q ? 10 : 0) -
      (bad.test(t.title) && !bad.test(query) ? 38 : 0) -
      (t.duration > 950 ? 8 : 0)
    )
  }
  return videos
    .filter((t) => !clip.test(t.title))
    .map((t) => ({ t, score: score(t) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t)
}
// Prefer matching music channels and check the title and running time independently.
export function chooseVideo(song: Song, videos: Track[]) {
  videos = videos.filter((t) => !clip.test(t.title))
  const name = bare(song.title)
  const artists = credits(song)
  if (!name || !artists.length) return
  let best: Track | undefined
  let high = -Infinity
  for (const t of videos) {
    if (!t.video || !musical(t) || !t.duration || (!bad.test(song.title) && bad.test(t.title))) continue
    const channel = normalize(t.artist.replace(/[-–—]\s*topic$/i, ''))
    if (!artists.includes(channel) && normalize(song.artist) !== channel) continue
    const title = bare(t.title)
    if (!asWords(title, name)) continue
    const diff = song.duration ? Math.abs(t.duration - song.duration) : 0
    if (diff > Math.max(6, Math.min(11, song.duration * 0.04))) continue
    const base = normalize(
      t.title
        .replace(
          /[([](?:official |music )?(?:audio|video|music video|visualizer|lyric video|lyrics|explicit|4k|hd)[)\]]/gi,
          '',
        )
        .replace(/\(feat\.? .+?\)/gi, ''),
    )
    const stripped = base
      .split(' ')
      .filter((w) => !['official', 'audio', 'video', 'visualizer'].includes(w))
      .join(' ')
    const credited = artists.some((a) => asWords(stripped, a)) || asWords(stripped, normalize(song.artist))
    if (
      base !== name &&
      stripped !== name &&
      !(credited && (stripped.endsWith(' ' + name) || stripped.startsWith(name + ' ')))
    )
      continue
    const score =
      100 -
      diff * 2 +
      (channel === artists[0] ? 4 : 0) +
      (base === name ? 3 : 0) +
      (taggedAudio.test(t.title) ? 5 : 0) +
      (/[-–—]\s*topic$/i.test(t.artist) ? 10 : 0)
    if (score > high) {
      high = score
      best = t
    }
  }
  if (best) return best
  // Other channels must credit the complete artist and title in the video name.
  // Never attribute another artist's verified channel to the requested song.
  const credit = normalize(song.artist)
  let distance = Infinity
  for (const t of videos) {
    if (!t.video || musical(t) || !t.duration || bad.test(t.title)) continue
    const diff = song.duration ? Math.abs(t.duration - song.duration) : 0
    if (diff > 3 || diff >= distance) continue
    const clean = t.title.replace(
      /\s*[([](?:[^()[\]]*\b(?:EP|Album)\b[^()[\]]*|(?:official )?(?:audio|visualizer))[)\]]\s*$/i,
      '',
    )
    const parts = clean.split(/\s+[-–—]\s+/)
    if (parts.length !== 2 || normalize(parts[0]) !== credit || bare(parts[1]) !== name) continue
    if (!song.duration && (!song.id || t.duration > 600)) continue
    best = t
    distance = diff
  }
  return best
}

// Use the original credits for a second provider, even if a channel uploaded the track.
export function videoSong(t: Track): Song {
  const parts = t.title
    .replace(
      /\s*[([](?:[^()[\]]*\b(?:EP|Album)\b[^()[\]]*|(?:official )?(?:audio|video|visualizer|lyrics))[)\]]\s*$/iu,
      '',
    )
    .split(/\s+[-–—]\s+/u)
  const artist = parts.length > 1 ? parts.shift()! : t.artist.replace(/\s*[-–—]\s*topic$/i, '')
  return {
    id: 0,
    artist,
    title: parts.join(' — '),
    duration: t.duration,
    disc: 1,
    albumId: 0,
    artistId: 0,
    album: '',
    number: 0,
  }
}
