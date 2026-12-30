const { embedUrl, embedded } = require('./cloud.cjs')
const normalize = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\d]/gu, '')
async function json(url, signal) {
  const r = await require('electron').net.fetch(url, {
    signal,
    credentials: 'omit',
    headers: { 'Api-User-Agent': 'ORION-Music/1.0 (desktop music library)' },
  })
  if (!r.ok) throw Error('Фото недоступно')
  return r.json()
}
function profile(data, name, url) {
  if (
    normalize(data?.author_name) !== normalize(name) ||
    data?.author_url !== url ||
    !/\/users\/|%2Fusers%2F/i.test(data?.html) ||
    !/^https:\/\/i\d+\.sndcdn\.com\/avatars-[\w-]+\.(jpg|png)$/i.test(data.thumbnail_url)
  )
    return
  return { url: data.thumbnail_url, credit: 'SoundCloud · ' + data.author_name, source: url }
}
async function fromProfile(id, name, signal) {
  const mapped = await require('./providers.cjs')
    .identity(id)
    .catch(() => undefined)
  if (mapped) {
    const link = 'https://soundcloud.com/' + mapped
    const data = await json(embedUrl(link), signal)
    const photo = profile(data, name, link)
    if (photo) return photo
  }
  const slug = normalize(name)
  if (!/^[a-z0-9]{2,70}$/.test(slug)) return
  const link = 'https://soundcloud.com/' + slug
  const info = profile(await json(embedUrl(link), signal), name, link)
  if (!info) return
  // Check a separate release by that exact artist. Do not trust an ambiguous handle alone.
  const songs = await require('./catalog.cjs').getCatalog('top', id)
  const titles = songs
    .filter((s) => s.artistId === id && normalize(s.artist) === slug)
    .map((t) =>
      t.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, ''),
    )
    .filter((t) => t.length >= 4 && t.length < 100)
    .slice(0, 2)
  for (const title of titles) {
    const target = link + '/' + title
    try {
      const data = await json(embedUrl(target), signal)
      const track = embedded(data, target).hits[0]
      if (
        track &&
        data.author_url === link &&
        normalize(track.artist) === slug &&
        normalize(track.title) === normalize(title)
      )
        return info
    } catch {
      if (signal.aborted) return
    }
  }
}
async function fromCommons(id, signal) {
  const meta = await require('./providers.cjs').artistData(id)
  const image = meta?.images.find((v) => /\.(jpg|jpeg|png)$/i.test(v))
  if (!image) return
  const file = decodeURIComponent(image.split('/').pop())
  if (!/\.(jpg|jpeg|png)$/i.test(file)) return
  const data = await json(
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=500&titles=' +
      encodeURIComponent('File:' + file),
    signal,
  )
  const info = Object.values(data.query.pages)[0]?.imageinfo?.[0]
  const author = info?.extmetadata?.Artist?.value?.replace(/<[^>]*>/g, '').trim()
  const licence = info?.extmetadata?.LicenseShortName?.value
  if (
    !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(info?.thumburl) ||
    !author ||
    author.length > 240 ||
    !/^(?:CC BY(?:-SA)? [1-4]\.0|Public domain|CC0)$/i.test(licence)
  )
    return
  return {
    url: info.thumburl,
    credit: author + ' · ' + licence + ' · Wikimedia Commons',
    source: info.descriptionurl,
  }
}
async function portrait(id, name) {
  if (!Number.isSafeInteger(id) || id < 1 || typeof name !== 'string' || name.length > 200) return
  const signal = AbortSignal.timeout(18000)
  const commons = await fromCommons(id, signal).catch(() => null)
  if (commons) return commons
  const token = process.env.ORION_APPLE_MUSIC_TOKEN
  if (token) {
    try {
      const response = await require('electron').net.fetch(
        'https://api.music.apple.com/v1/catalog/us/artists/' + id,
        { credentials: 'omit', redirect: 'error', headers: { Authorization: 'Bearer ' + token }, signal },
      )
      if (response.ok) {
        const artist = (await response.json()).data?.[0]
        const url = artist?.attributes?.artwork?.url?.replace('{w}', '600').replace('{h}', '600')
        if (
          artist?.id === String(id) &&
          normalize(artist.attributes.name) === normalize(name) &&
          /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//i.test(url)
        )
          return { url, credit: 'Apple Music · ' + name, source: 'https://music.apple.com/us/artist/' + id }
      }
    } catch {
      /* independent sources */
    }
  }
  return fromProfile(id, name, signal).catch(() => null)
}
module.exports = { portrait, profile }
