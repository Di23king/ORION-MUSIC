import type { Track, SearchInfo } from './music'
import type { Song } from './discovery'
import { normalize } from './discovery.ts'
import { fromSong, roman, lookupFor, chooseSound, rankSounds, recordingQuery } from './ranking.ts'
import { hydrate, recordings } from './records.ts'
import { plan, page, textSearch, sampleTracks, type Request } from './lookup.ts'
import {
  jointProfile,
  linkedAlbum,
  albumSources,
  readProfile,
  profileRows,
  restricted,
  spacedHandle,
  handleOf,
} from './profile.ts'
import { sourcePool } from './requests.ts'
export type Mode = 'soundcloud'
export function mode(): Mode {
  return 'soundcloud'
}
export function identify(t: Track) {
  if (t.lookup) return t.lookup
  const parts = t.title.split(/\s+[-–—]\s+/)
  if ((t.video || t.cloud) && parts.length > 1) {
    const artist = parts.shift()!
    return lookupFor({ ...t, artist, title: parts.join(' — ') })
  }
  return lookupFor(t)
}
const valid = (t: Track) => !!t.cloud && !t.video && /^[1-9]\d{0,14}$/.test(t.cloud)
export function allowed(t: Track, _m: Mode) {
  return !t.video
}
export function mixResults(q: string, tracks: Track[], _m: Mode) {
  return rankSounds(q, tracks.filter(valid))
}
export function pick(song: Song, pool: Track[], _m: Mode) {
  return chooseSound(song, pool.filter(valid))
}
export function publicLink(q: string) {
  return /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+\/?(?:\?.*)?$/.test(q)
    ? q.split('?')[0].replace(/\/$/, '')
    : undefined
}
export async function searchSources(
  q: string,
  m: Mode,
  update: (hits: Track[]) => void,
  signal?: AbortSignal,
  target?: Song,
) {
  const link = publicLink(q)
  const result = link ? await page({ q: link, general: false, link }, signal, 0) : await textSearch(q, signal)
  const tokens = normalize(q).split(' ').filter(Boolean)
  const saved = link
    ? []
    : recordings().filter((t) => tokens.every((x) => normalize(t.artist + ' ' + t.title).includes(x)))
  const hits = mixResults(q, [...new Map([...saved, ...result.hits].map((t) => [t.cloud, t])).values()], m)
  if (!signal?.aborted) update([...hits])
  if (!result.requiresAccess || signal?.aborted || !window.orion?.metadata) return hits
  // Reuse the catalog request from the results pane. Show its rows immediately,
  // then attach only independently matched public links without waiting for playback.
  const id = 'discovery-' + crypto.randomUUID()
  const cancel = () => window.orion?.cancel(id)
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const songs = target ? [target] : await window.orion.metadata('songs', q, id)
    if (signal?.aborted) return hits
    const selected = songs
      .filter((s) => target || tokens.every((x) => normalize(s.artist + ' ' + s.title).includes(x)))
      .slice(0, 3)
    const candidates = await Promise.all(
      selected.map(async (s) => {
        const cached = pick(s, hits, mode())
        if (cached) return cached
        const url = canonical(s)
        if (!url) return
        try {
          const result = await page({ q: recordingQuery(s), general: false, link: url }, signal, 1)
          const found = pick(s, result.hits, mode())
          if (found)
            return {
              ...found,
              lookup: s,
              artist: s.artist,
              title: s.title,
              duration: s.duration,
              cover: s.cover || found.cover,
            }
        } catch {
          /* each public link is independent */
        }
      }),
    )
    if (signal?.aborted) return hits
    for (const t of candidates) if (t && !hits.some((x) => x.cloud === t.cloud)) hits.push(t)
    update([...hits])
  } catch {
    /* catalog errors are displayed by the independent results pane */
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
  return hits
}
const cacheKey = 'orion.playbackCache.v1'
function cache(): Record<string, { cloud: string; savedAt: number }> {
  try {
    return JSON.parse(localStorage.getItem(cacheKey) || '{}') ?? {}
  } catch {
    return {}
  }
}
export function remember(track: Track) {
  if (!valid(track) || track.direct) return
  try {
    const entries = cache()
    entries[track.id] = { cloud: track.cloud!, savedAt: Date.now() }
    localStorage.setItem(
      cacheKey,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(entries)
            .sort((a, b) => b[1].savedAt - a[1].savedAt)
            .slice(0, 1000),
        ),
      ),
    )
  } catch {
    /* playback must continue even when the profile is full */
  }
}
function known(t: Track) {
  if (valid(t) || t.direct || t.local) return
  const saved = cache()[t.id]
  if (saved && Date.now() - saved.savedAt < 7 * 86400000 && /^[1-9]\d{0,14}$/.test(saved.cloud))
    return { ...t, cloud: saved.cloud }
}
export function canonical(song: Song) {
  const artist = handleOf(song.artist) || ''
  const title = roman(normalize(song.title.replace(/\s*\((?:feat|ft)\..*\)$/i, ''))).replaceAll(' ', '-')
  if (/^[a-z0-9]{2,100}$/.test(artist) && /^[a-z0-9-]{1,140}$/.test(title))
    return 'https://soundcloud.com/' + artist + '/' + title
}
export function recordingLinks(song: Song) {
  const names = song.artist.split(/\s*(?:,|&| feat\.? | x )\s*/i).slice(0, 2)
  const title = song.title.replace(/\s*[[(](?:feat|ft|prod)\..*$/i, '')
  const urls = new Set<string>()
  for (const name of names) {
    const link = canonical({ ...song, title, artist: name })
    if (!link) continue
    urls.add(link)
    if (/[хщцйюя]/i.test(title)) {
      const alt = roman(
        normalize(title).replace(/х/g, 'x').replace(/щ/g, 'shh').replace(/ц/g, 'cz').replace(/й/g, 'j'),
      ).replaceAll(' ', '-')
      if (/^[a-z0-9-]{1,140}$/.test(alt)) urls.add(link.slice(0, link.lastIndexOf('/') + 1) + alt)
    }
  }
  const first = canonical({ ...song, title })
  if (first) {
    const slug = first.split('/').pop()
    const spaced = spacedHandle(names[0])
    if (spaced) urls.add('https://soundcloud.com/' + spaced + '/' + slug)
    if (names.length === 2) {
      const team = names.map(handleOf).join('-')
      if (/^[a-z0-9]+-[a-z0-9]+$/.test(team)) urls.add('https://soundcloud.com/' + team + '/' + slug)
    }
  }
  return [...urls].slice(0, 4)
}
export async function suggestions(track: Track, signal: AbortSignal) {
  const song = track.lookup
  if (!song?.artistId || !window.orion || signal.aborted) return []
  const name = song.artist.split(/,|&| feat\.? | x /i)[0].trim()
  const rows = await readProfile(name, signal, song.artistId)
  if (signal.aborted || !rows.length) return []
  const songs = await window.orion.metadata('top', song.artistId)
  if (signal.aborted) return []
  return songs.flatMap((s) => {
    if (s.artistId !== song.artistId || !s.duration) return []
    const candidate = chooseSound(s, rows)
    if (!candidate) return []
    return [{ ...candidate, ...fromSong(s), cloud: candidate.cloud, verifyDuration: true }]
  })
}
export class OnlineSources {
  private song: Song
  private original: Track
  private info: SearchInfo
  private tried = new Set<string>()
  private jobs: Request[]
  private first?: Track
  private pool: Track[] = []
  private check(message: string) {
    ;(this.info.checks ??= []).push(message)
  }
  private failures = 0
  private explored = false
  restriction = ''
  private available(rows: Track[]) {
    return rows.filter((t) => !this.tried.has(t.cloud!))
  }
  private controller = new AbortController()
  private priority: number
  private pending = ''
  constructor(t: Track, info: SearchInfo, priority = 0) {
    this.original = t
    this.song = identify(t)
    this.info = info
    this.priority = priority
    const stored = hydrate(t)
    this.first = valid(t) ? t : valid(stored) ? stored : known(t)
    info.cache = this.first === t ? 'Прямой ID' : this.first ? 'Проверенный ID' : 'Поиск'
    this.jobs = t.direct ? [] : plan(this.song)
    if (!t.direct) this.pool = profileRows(this.song.artist).filter((t) => chooseSound(this.song, [t]))
    if (!t.direct && !this.first && this.song.duration) {
      const samples = sampleTracks.map((x) => ({ ...x, verifyDuration: true }))
      const candidate = chooseSound(this.song, samples)
      if (candidate) this.pool.push(candidate)
    }
    if (!t.direct) {
      const links = recordingLinks(this.song)
      this.jobs.unshift(...links.map((link) => ({ q: recordingQuery(this.song), general: false, link })))
    }
  }
  promote() {
    this.priority = 0
    sourcePool.promote(this.pending)
  }
  cancel() {
    this.controller.abort()
  }
  get alternatives() {
    return rankSounds(
      recordingQuery(this.song),
      this.pool.filter((t) => !this.tried.has(t.cloud!)),
    )
  }
  get triedCount() {
    return this.tried.size
  }
  get offline() {
    return this.failures > 0 && !pick(this.song, this.pool, mode())
  }
  get canRetry() {
    return (
      this.triedCount < 3 &&
      ((!this.original.direct && !this.explored) ||
        !!this.jobs.length ||
        !!pick(this.song, this.alternatives, mode()))
    )
  }
  private take(t: Track) {
    this.tried.add(t.cloud!)
    this.info.candidates++
    ;(this.info.engines ??= []).push('SoundCloud')
    return t === this.original
      ? t
      : {
          ...t,
          duration: t.duration || this.song.duration,
          id: this.original.id,
          artist: this.song.artist,
          title: this.song.title,
          lookup: this.song,
          genre: this.song.genre,
          cover: this.song.cover || this.original.cover || t.cover,
        }
  }
  async next(active: () => boolean, status: (s: string) => void): Promise<Track | undefined> {
    if (this.first) {
      const t = this.first
      this.first = undefined
      return this.take(t)
    }
    const existing = pick(this.song, this.alternatives, mode())
    if (existing) return this.take(existing)
    // Warm one alternative alongside the primary link. The user request keeps a reserved slot.
    if (this.jobs[1]?.link && this.priority === 0 && typeof window !== 'undefined' && window.orion)
      void page(this.jobs[1], this.controller.signal, 1).catch(() => {})
    while (active() && !this.controller.signal.aborted && this.jobs.length) {
      const job = this.jobs.shift()!
      this.pending = job.link || Number(job.general) + ':' + normalize(job.q)
      status(this.triedCount ? 'Проверяем другую запись…' : 'Ищем в SoundCloud…')
      try {
        const result = await page(job, this.controller.signal, this.priority)
        if (!active() || this.controller.signal.aborted) return
        if (result.requiresAccess) {
          this.check('Поиск по тексту недоступен без ключа SoundCloud')
          this.jobs = []
          break
        }
        if (result.cached) this.info.cache = 'Кэш поиска'
        this.info.pages.push(result.stats)
        this.check((job.link ? 'Ссылка' : 'Поиск') + ' · ' + result.hits.length + ' записей')
        for (const t of result.hits)
          if (valid(t) && !this.pool.some((old) => old.cloud === t.cloud)) this.pool.push(t)
        const match = pick(this.song, this.alternatives, mode())
        if (match) return this.take(match)
      } catch {
        this.check('Ошибка соединения с SoundCloud')
        this.failures++
      }
    }
    if (!this.original.direct && !this.explored && active() && !this.controller.signal.aborted) {
      this.explored = true
      status('Проверяем профиль исполнителя…')
      const names = this.song.artist
        .split(/,|&| feat\.? | x /i)
        .map((x) => x.trim())
        .slice(0, 2)
      const list: Track[] = []
      const mapped =
        this.song.artistId && typeof window !== 'undefined'
          ? window.orion?.identity?.(this.song.artistId).catch(() => undefined)
          : undefined
      for (const name of names) {
        if (!active() || this.controller.signal.aborted) return
        list.push(
          ...(await readProfile(name, this.controller.signal, name === names[0] ? this.song.artistId : 0)),
        )
        const denied = pick(this.song, restricted(name), mode()) as
          | (Track & { restriction?: string })
          | undefined
        if (denied)
          this.restriction =
            denied.restriction === 'preview'
              ? 'SoundCloud предлагает только фрагмент этой записи.'
              : 'SoundCloud ограничил доступ к записи.'
        if (pick(this.song, this.available(list), mode())) break
      }
      if (!active()) return
      this.check(
        'Профили · ' + list.length + ' открытых записей' + (this.restriction ? ' · есть ограничение' : ''),
      )
      if (names.length === 2 && !pick(this.song, this.available(list), mode())) {
        const team = names.map(handleOf).join('-')
        if (/^[a-z0-9]+-[a-z0-9]+$/.test(team)) {
          const joint = await jointProfile(names, this.controller.signal)
          list.push(...joint)
        }
      }
      const owner = await mapped
      if (owner && owner !== handleOf(names[0]) && !pick(this.song, this.available(list), mode())) {
        const link = canonical(this.song)?.split('/').pop()
        if (link && active() && !this.controller.signal.aborted) {
          try {
            const checked = await page(
              {
                q: recordingQuery(this.song),
                link: 'https://soundcloud.com/' + owner + '/' + link,
                general: false,
              },
              this.controller.signal,
              this.priority,
            )
            for (const hit of checked.hits)
              if (hit.permalink?.split('/')[3] === owner) list.push({ ...hit, artist: names[0] })
          } catch {
            this.failures++
          }
        }
      }
      if (
        !pick(this.song, this.available(list), mode()) &&
        this.song.album &&
        this.priority === 0 &&
        typeof window !== 'undefined'
      ) {
        status('Проверяем релиз…')
        list.push(
          ...(await albumSources(names[0], this.song.artistId, this.song.album, this.controller.signal).catch(
            () => {
              this.failures++
              return []
            },
          )),
        )
      }
      if (!active()) return
      if (!this.priority && this.song.album && !pick(this.song, this.available(list), mode())) {
        const linked = await linkedAlbum(
          names[0],
          this.song.album,
          this.song.albumId,
          this.controller.signal,
        ).catch(() => {
          this.failures++
          return []
        })
        this.check('Релиз MusicBrainz · ' + linked.length + ' записей')
        list.push(...linked)
      }
      if (!active() || this.controller.signal.aborted) return
      for (const row of this.available(list)) {
        if (valid(row) && chooseSound(this.song, [row]) && !this.pool.some((t) => t.cloud === row.cloud))
          this.pool.push(row)
      }
      const hit = pick(this.song, this.alternatives, mode())
      if (hit) return this.take(hit)
      for (const name of names) {
        const denied = pick(this.song, restricted(name), mode()) as
          | (Track & { restriction?: string })
          | undefined
        if (denied)
          this.restriction =
            denied.restriction === 'preview'
              ? 'SoundCloud предлагает только фрагмент этой записи.'
              : 'SoundCloud ограничил доступ к записи.'
      }
      this.check('Точных совпадений в открытых записях нет')
      if (
        !active() ||
        this.controller.signal.aborted ||
        typeof window === 'undefined' ||
        !window.orion?.recording ||
        this.priority > 0
      )
        return
      status('Сверяем запись…')
      const { artist, title, duration } = this.song
      const external = await window.orion.recording({ artist, title, duration }).catch(() => {
        this.failures++
        return undefined
      })
      this.check(
        external
          ? 'MusicBrainz · ссылок ' + external.links.length
          : 'MusicBrainz · нет однозначного результата',
      )
      if (!external || !active() || this.controller.signal.aborted) return
      if (external.isrc && this.song.isrc && external.isrc !== this.song.isrc) return
      this.song = { ...this.song, mbid: external.mbid, isrc: this.song.isrc || external.isrc }
      for (const link of external.links) {
        try {
          const checked = await page(
            { q: recordingQuery(this.song), link, general: false },
            this.controller.signal,
            0,
          )
          if (!active()) return
          this.info.pages.push(checked.stats)
          const match = pick(this.song, this.available(checked.hits), mode())
          if (match) {
            this.pool.push(...checked.hits.filter(valid))
            return this.take(match)
          }
        } catch {
          this.failures++
        }
      }
    }
  }
}
export async function inspectAhead(track: Track, signal: AbortSignal, priority = 3) {
  if (track.local || valid(hydrate(track)) || track.direct || known(track)) return true
  const song = identify(track)
  const cached = chooseSound(song, profileRows(song.artist))
  if (cached) return true
  const request = plan(song)[0]
  for (const link of recordingLinks(song).slice(0, 2)) {
    if (signal.aborted) return false
    const result = await page({ ...request, link }, signal, priority).catch(() => undefined)
    if (result && pick(song, result.hits, mode())) return true
  }
  if (signal.aborted) return false
  const api = await page(request, signal, priority).catch(() => undefined)
  return !!api && !!pick(song, api.hits, mode())
}
export function prefetchSource(track: Track, signal?: AbortSignal, priority = 3) {
  if (track.local || track.youtubeId || valid(hydrate(track)) || known(track) || track.direct) return
  const song = identify(track)
  const link = canonical(song)
  const job = plan(song)[0]
  void page({ ...job, link }, signal, priority).catch(() => {})
}
