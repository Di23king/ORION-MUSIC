const norm = (v) =>
  String(v || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\d]/gu, '')
const first = (v) => v.split(/\s*(?:,|&|\bfeat\.?\s|\bft\.?\s|\s+x\s+)\s*/i)[0].trim()
const strip = (v) =>
  v
    .replace(
      /\s*[(\[](?:(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?|visualizer)|(?:feat|ft)\.?\s+[^)\]]+)[)\]]/gi,
      '',
    )
    .replace(/\s+(?:feat|ft)\.?\s+.+$/i, '')
    .trim()
function clean({ artist, title, album = '', duration = 0 }) {
  if (
    ![artist, title, album].every((v) => typeof v === 'string' && v.length <= 250) ||
    !Number.isFinite(duration) ||
    duration < 0
  )
    return
  artist = artist.replace(/\s*[-–—]\s*Topic$/i, '').trim()
  title = strip(title)
  const parts = title.split(/\s+[-–—]\s+/)
  if (parts.length > 1 && norm(first(parts[0])) === norm(first(artist))) title = parts.slice(1).join(' - ')
  if (!norm(artist) || !norm(title)) return
  return { artist, title, album, duration: Math.round(duration) }
}
function choose(rows, s) {
  if (!Array.isArray(rows)) return
  const ranked = []
  for (const x of rows) {
    if (
      typeof x?.artistName !== 'string' ||
      typeof x.trackName !== 'string' ||
      norm(strip(x.trackName)) !== norm(s.title)
    )
      continue
    const exact = norm(x.artistName) === norm(s.artist)
    if (!exact && norm(first(x.artistName)) !== norm(first(s.artist))) continue
    const delta = s.duration && x.duration > 0 ? Math.abs(s.duration - x.duration) : null
    if (delta !== null && delta > Math.max(14, s.duration * 0.08)) continue
    if (!exact && (delta === null || delta > 5)) continue
    const synced =
      typeof x.syncedLyrics === 'string' &&
      x.syncedLyrics.length <= 200000 &&
      x.syncedLyrics.split('\n').filter((l) => l.replace(/\[.*?\]/g, '').trim()).length >= 2 &&
      /\[\d+:\d\d/.test(x.syncedLyrics) &&
      (delta === null || delta <= 4)
    const body = synced ? x.syncedLyrics : x.plainLyrics
    if (
      typeof body !== 'string' ||
      !body.trim() ||
      body.length > 200000 ||
      (s.duration > 60 && body.trim().length < 30)
    )
      continue
    ranked.push({
      body,
      score:
        (synced ? 30 : 0) +
        (exact ? 10 : 0) +
        (s.album && norm(s.album) === norm(x.albumName) ? 3 : 0) -
        (delta ?? 5),
    })
  }
  return ranked.sort((a, b) => b.score - a.score)[0]?.body
}
async function find(s, read) {
  const queries = [{ artist_name: s.artist, track_name: s.title }, { q: first(s.artist) + ' ' + s.title }]
  let failed = false
  for (const query of queries) {
    try {
      const result = choose(await read('https://lrclib.net/api/search?' + new URLSearchParams(query)), s)
      if (result) return result
    } catch {
      failed = true
    }
  }
  if (failed) throw Error('LRCLIB')
}
module.exports = { clean, choose, find }
