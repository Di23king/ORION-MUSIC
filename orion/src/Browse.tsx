import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowLeft, Check, Disc3, Heart, Library, Play, Shuffle, ListPlus } from 'lucide-react'
import { Status } from './ArtistDiscovery'
import { useCatalog } from './useCatalog'
import { byId } from './artCache'
import {
  normalize,
  type Artist,
  type Album,
  type Song,
  noDuplicates,
  buildMatcher,
  titleOf,
} from './discovery'
import { Cover, Portrait } from './Art'
import { matches, shuffle } from './library'
import { type Track, type Playlist, time, unique, isAlternate } from './music'
import { hydrate } from './records'
import { fromSong } from './ranking'
import { pick, mode } from './sources'
import { readProfile } from './profile'
import { log } from './listens'
import { wave } from './wave'
import { prefetchSource } from './sources'
import type { Player } from './player'
export type BrowseProps = {
  artist?: Artist
  album?: Album
  artists: Artist[]
  albums: Album[]
  openArtist: (a: Artist) => void
  openAlbum: (a: Album) => void
  follow: (a: Artist) => void
  save: (a: Album) => void
  play: (t: Track, q: Track[]) => void
  enqueue: (t: Track[]) => void
  table: (t: Track[], limit?: number) => ReactNode
  pool: Track[]
  player: Player
  back: () => void
}
export function Albums({ list, open, title }: { list: Album[]; open: (x: Album) => void; title?: string }) {
  if (!list.length) return null
  return (
    <>
      {title && (
        <div className="heading">
          <h2>{title}</h2>
        </div>
      )}
      <div className="tiles">
        {list.map((a) => (
          <button key={a.id} onClick={() => open(a)} title={a.title + ' · ' + a.artist}>
            <Cover track={a} />
            <b>{titleOf(a)}</b>
            <small>
              {a.artist}
              {a.year ? ' · ' + a.year : ''}
            </small>
          </button>
        ))}
      </div>
    </>
  )
}
export function Artists({
  list,
  open,
  title,
}: {
  list: Artist[]
  open: (x: Artist) => void
  title?: string
}) {
  if (!list.length) return null
  return (
    <>
      {title && (
        <div className="heading">
          <h2>{title}</h2>
        </div>
      )}
      <div className="tiles people">
        {list.map((a) => (
          <button key={a.id} onClick={() => open(a)} title={a.name}>
            <Portrait artist={a} />
            <b>{a.name}</b>
            <small>{a.genre || 'Исполнитель'}</small>
          </button>
        ))}
      </div>
    </>
  )
}
function useRecordings(songs: Song[], pool: Track[]) {
  const local = useMemo(() => buildMatcher(pool), [pool])
  const cloud = useMemo(() => pool.filter((t) => t.cloud && !t.video), [pool])
  return useMemo(
    () =>
      songs.map((s) => {
        const file = local(s)
        if (file) return { ...file, cover: file.cover || s.cover, genre: s.genre }
        const online = cloud.find((t) => t.id === 'catalog:' + s.id) ?? pick(s, cloud, mode())
        return hydrate({ ...online, ...fromSong(s), cover: s.cover || online?.cover })
      }),
    [songs, cloud, local],
  )
}
export function SearchResults({
  p,
  query,
  lists,
  openList,
  children,
  hide,
}: {
  p: BrowseProps
  query: string
  lists: Playlist[]
  openList: (id: string) => void
  children: ReactNode
  hide: boolean
}) {
  const [tab, set] = useState(0)
  const artists = useCatalog('artist', query)
  const albums = useCatalog('findAlbums', query)
  const songs = useCatalog('songs', query)
  const records = useRecordings(songs.items, p.pool)
  useEffect(() => {
    const abort = new AbortController()
    const timer = setTimeout(
      () => records.slice(0, 2).forEach((t) => prefetchSource(t, abort.signal, 2)),
      320,
    )
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [records])
  const failed = !tab && artists.error && songs.error && albums.error
  const list = lists.filter((l) => matches(l.name, query))
  const visible = hide ? records.filter((t) => !isAlternate(t) || p.pool.some((x) => x.id === t.id)) : records
  return (
    <div className="discovery">
      <div className="tabs">
        {['Всё', 'Треки', 'Исполнители', 'Альбомы', 'Плейлисты'].map((s, i) => (
          <button key={s} onClick={() => set(i)} aria-pressed={tab === i}>
            {s}
          </button>
        ))}
      </div>
      {failed && (
        <div className="feedback">
          Каталог не ответил. Поиск по библиотеке доступен.
          <button
            onClick={() => {
              artists.refresh()
              songs.refresh()
              albums.refresh()
            }}
          >
            Повторить
          </button>
        </div>
      )}
      {!failed && (!tab || tab === 2) && (
        <>
          <Artists list={artists.items} open={p.openArtist} title="Исполнители" />
          <Status state={artists} empty={tab === 2 && !artists.items.length} />
        </>
      )}
      {(!tab || tab === 1) && (
        <>
          {visible.length > 0 && (
            <>
              <div className="heading">
                <h2>Песни</h2>
                <span className="meta">iTunes</span>
              </div>
              {p.table(visible, tab ? 30 : 5)}
            </>
          )}
          {!failed && <Status state={songs} empty={false} />}
        </>
      )}
      {!failed && (!tab || tab === 3) && (
        <>
          <Albums list={tab ? albums.items : albums.items.slice(0, 5)} open={p.openAlbum} title="Альбомы" />
          <Status state={albums} empty={tab === 3 && !albums.items.length} />
        </>
      )}
      {(!tab || tab === 4) &&
        list.map((l) => (
          <button className="nav" key={l.id} onClick={() => openList(l.id)}>
            <Library />
            {l.name}
          </button>
        ))}
      {tab === 4 && !list.length && <p className="pending">В твоих плейлистах нет совпадений.</p>}
      {(!tab || tab === 1) && children}
    </div>
  )
}
const ordered = (a: Album, b: Album) => (b.date || b.year).localeCompare(a.date || a.year)
const collab = (x: string) => /\s(?:&|x|feat\.?|ft\.?)\s|,\s/i.test(x)
function onPortraitUpdate(refresh: () => void) {
  window.addEventListener('orion-photo-ready', refresh)
  return () => window.removeEventListener('orion-photo-ready', refresh)
}
export function Detail({ p }: { p: BrowseProps }) {
  const { artist, album } = p
  const albums = useCatalog('albums', album ? undefined : artist?.id)
  const songs = useCatalog(album ? 'album' : 'top', album?.id || artist?.id)
  const list = useMemo(() => {
    if (album) return songs.items
    const weight = (s: Song) =>
      s.artistId === artist?.id ? 2 : normalize(s.artist).includes(normalize(artist?.name || '')) ? 1 : 0
    return noDuplicates(songs.items).sort((a, b) => weight(b) - weight(a))
  }, [album, artist, songs.items])
  const [openedAt] = useState(Date.now)
  const cached = useSyncExternalStore(onPortraitUpdate, () =>
    artist ? byId.get(String(artist.id)) : undefined,
  )
  const [candidates, setProfile] = useState<Track[]>([])
  // A similar handle alone is not evidence that an artist owns this SoundCloud profile.
  const profile = useMemo(() => {
    if (!artist || album || !candidates.length) return []
    const confirmed =
      cached && cached.until > openedAt && cached.photo?.source?.startsWith('https://soundcloud.com/')
    return confirmed || list.some((s) => s.artistId === artist.id && pick(s, candidates, mode()))
      ? candidates
      : []
  }, [artist, album, candidates, list, openedAt, cached])
  const combined = useMemo(() => unique([...p.pool, ...profile]), [p.pool, profile])
  const rows = useRecordings(list, combined)
  useEffect(() => {
    if (!artist || album) return
    const controller = new AbortController()
    void readProfile(artist.name, controller.signal, artist.id).then((ts) => {
      if (!controller.signal.aborted) setProfile(ts)
    })
    return () => controller.abort()
  }, [artist, album])
  useEffect(() => {
    if (!artist || album || !profile.length) return
    for (const s of list) {
      if (s.artistId !== artist.id) continue
      const t = pick(s, profile, mode()) as (Track & { avatar?: string }) | undefined
      if (t?.official && t.avatar) {
        window.dispatchEvent(
          new CustomEvent('orion-portrait', {
            detail: { name: artist.name, avatar: t.avatar, artistId: artist.id },
          }),
        )
        break
      }
    }
  }, [list, profile, artist, album])
  const [tab, set] = useState(0)
  const releases = [...albums.items].sort(ordered)
  const single = (a: Album) => a.count <= 3 || / - (EP|Single)$/i.test(a.title)
  const compilation = (a: Album) =>
    /compilation|сборник|various artists|greatest hits/i.test(a.title + ' ' + a.artist)
  const groups = [
    releases.filter((a) => !single(a) && !compilation(a)),
    releases.filter(single),
    releases.filter((a) => collab(a.artist) || collab(a.title)),
    releases.filter(compilation),
  ]
  const liked = album ? p.albums.some((a) => a.id === album.id) : p.artists.some((a) => a.id === artist?.id)
  const preview = album
    ? rows
        .slice(0, 4)
        .map((t) => t.id)
        .join(',')
    : ''
  useEffect(() => {
    if (!preview) return
    return p.player.prepare(rows)
  }, [p.player, preview, rows])
  const seconds = list.reduce((n, s) => n + s.duration, 0)
  const artistQueue = unique([...rows, ...profile.filter((t) => !list.some((s) => pick(s, [t], mode())))])
  const play = () => {
    if (album) return p.play(rows[0], rows)
    const priority = (t: Track) => (t.verifiedAt || t.local ? 2 : t.cloud ? 1 : 0)
    const queue = [...artistQueue].sort((a, b) => priority(b) - priority(a))
    if (queue.length) p.player.play(queue[0], queue, false, true)
  }
  const mix = () => {
    const q = shuffle(album ? rows : artistQueue)
    if (!q.length) return
    if (album) p.play(q[0], q)
    else p.player.play(q[0], q, false, true)
  }
  return (
    <div className="discovery">
      <button className="return" onClick={p.back}>
        <ArrowLeft size={17} />
        Назад
      </button>
      <div
        className="artist-card"
        style={{ '--h': ((album?.id || artist!.id) % 300) + 30 } as React.CSSProperties}
      >
        {album ? <Cover track={album} /> : <Portrait artist={artist!} />}
        <div className="artist-info">
          <div className="eyebrow">
            <Disc3 size={15} />
            {album ? 'РЕЛИЗ' : 'ИСПОЛНИТЕЛЬ'}
          </div>
          <h1 title={album?.title || artist?.name}>{album ? titleOf(album) : artist?.name}</h1>
          {album ? (
            <span>
              {[
                album.artist,
                album.year,
                list.length || album.count ? (list.length || album.count) + ' тр.' : '',
                seconds ? time(seconds) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          ) : (
            <span>{artist?.genre}</span>
          )}
          <div className="actions">
            <button className="cta" disabled={!(album ? rows : artistQueue).length} onClick={play}>
              <Play size={15} fill="currentColor" />
              Слушать
            </button>
            <button
              className="icon"
              title="Перемешать и слушать"
              disabled={!(album ? rows : artistQueue).length}
              onClick={mix}
            >
              <Shuffle size={19} />
            </button>
            <button
              className="icon"
              title={liked ? 'Убрать из библиотеки' : album ? 'Добавить альбом' : 'Любимый исполнитель'}
              onClick={() => (album ? p.save(album) : p.follow(artist!))}
            >
              {liked ? <Check size={20} /> : <Heart size={19} />}
            </button>
            <button
              className="icon"
              title="В очередь"
              disabled={!(album ? rows : artistQueue).length}
              onClick={() => p.enqueue(album ? rows : artistQueue)}
            >
              <ListPlus size={20} />
            </button>
          </div>
        </div>
      </div>
      {!album && (
        <div className="tabs">
          {['Обзор', 'Альбомы', 'Синглы и EP', 'Совместные', 'Сборники'].map((s, i) => (
            <button key={s} aria-pressed={tab === i} onClick={() => set(i)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {!tab && (
        <>
          {!!rows.length && (
            <>
              <div className="heading">
                <h2>{album ? 'Треки' : 'Композиции'}</h2>
                <span className="meta">iTunes</span>
              </div>
              {p.table(rows, album ? 80 : 8)}
            </>
          )}
          <Status state={songs} empty={!rows.length} />
          {!album && releases.length > 0 && (
            <Albums list={releases.slice(0, 3)} open={p.openAlbum} title="Последние релизы" />
          )}
          {!album && !!profile.length && (
            <>
              <div className="heading">
                <h2>Записи SoundCloud</h2>
                <span className="meta">{profile[0].uploader}</span>
              </div>
              {p.table(profile, 5)}
            </>
          )}
          {!album &&
            groups
              .slice(0, 2)
              .map((g, i) => (
                <Albums
                  key={i}
                  list={g.slice(0, 5)}
                  title={i ? 'Синглы и EP' : 'Альбомы'}
                  open={p.openAlbum}
                />
              ))}
        </>
      )}
      {tab > 0 && (
        <>
          <Status
            state={albums}
            empty={
              !groups[tab - 1]?.length &&
              (tab !== 3 || !rows.some((t) => collab(t.artist) || collab(t.title)))
            }
          />
          {tab === 3 &&
            p.table(
              rows.filter((t) => collab(t.artist) || collab(t.title)),
              12,
            )}
          <Albums list={groups[tab - 1]} open={p.openAlbum} />
        </>
      )}
    </div>
  )
}
export function Home({
  p,
  likes,
  recent,
  chart,
  current,
  resume,
  discover,
  pos,
}: {
  p: BrowseProps
  likes: Track[]
  recent: Track[]
  chart: Track[]
  current: Track | null
  pos: number
  discover: (t: Track[]) => void
  resume: () => void
}) {
  const [popular, setPopular] = useState<Album[]>([])
  const [fresh, setFresh] = useState<Album[]>([])
  useEffect(() => {
    let live = true
    window.orion
      ?.albumsChart()
      .then((rows) => {
        if (live) setPopular(rows)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    let live = true
    const requestId = 'fresh-' + crypto.randomUUID()
    const timer = setTimeout(async () => {
      setFresh([])
      for (const a of p.artists.slice(0, 6)) {
        if (!live || !window.orion) break
        try {
          const recent = (await window.orion.metadata('albums', a.id, requestId))
            .filter((x) => x.date && Date.parse(x.date) > Date.now() - 365 * 86400000)
            .sort(ordered)[0]
          if (live && recent)
            setFresh((old) => (old.some((x) => x.id === recent.id) ? old : [...old, recent].sort(ordered)))
        } catch {
          /* independent sources */
        }
      }
    }, 600)
    return () => {
      live = false
      clearTimeout(timer)
      window.orion?.cancel(requestId)
    }
  }, [p.artists])
  const lead = p.artists[0]?.id || likes[0]?.lookup?.artistId || recent[0]?.lookup?.artistId
  const top = useCatalog('top', lead)
  const seeds = [
    ...new Set(
      [
        ...p.artists.map((a) => a.id),
        ...recent.map((t) => t.lookup?.artistId),
        ...likes.map((t) => t.lookup?.artistId),
      ].filter((id) => id && id !== lead),
    ),
  ]
  const more = useCatalog('top', seeds[0])
  const explore = useCatalog('top', seeds[1])
  const related = useCatalog('album', p.albums[0]?.id || recent[0]?.lookup?.albumId)
  const singles = useCatalog('album', fresh[0]?.id)
  const [stamp] = useState(Date.now)
  const picks = useMemo(
    () =>
      wave(
        [...singles.items, ...top.items, ...more.items, ...explore.items, ...related.items]
          .map((x) => hydrate(fromSong(x)))
          .concat(chart, p.pool),
        likes,
        recent,
        p.artists.map((a) => a.name),
        log,
        stamp,
      )
        .filter((t) => !likes.some((l) => l.id === t.id))
        .slice(0, 65),
    [
      top.items,
      more.items,
      explore.items,
      related.items,
      singles.items,
      chart,
      p.pool,
      p.artists,
      likes,
      recent,
      stamp,
    ],
  )
  useEffect(() => {
    discover(picks)
    const abort = new AbortController()
    const timer = setTimeout(() => picks.slice(0, 2).forEach((t) => prefetchSource(t, abort.signal, 4)), 850)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [picks, discover])
  function strip(label: string, tracks: Track[]) {
    return (
      tracks.length > 0 && (
        <>
          <div className="heading">
            <h2>{label}</h2>
          </div>
          <div className="tiles">
            {tracks.slice(0, 10).map((t) => (
              <button key={t.id} title={t.title} onClick={() => p.play(t, tracks)}>
                <Cover track={t} />
                <b>{t.title}</b>
                <small>{t.artist}</small>
              </button>
            ))}
          </div>
        </>
      )
    )
  }
  return (
    <>
      {current && pos > 0 && (
        <button className="continue" onClick={resume}>
          <Cover track={current} />
          <span className="track">
            <b>Продолжить прослушивание</b>
            <small>
              {current.title} · {time(pos)}
            </small>
          </span>
          <Play size={17} />
        </button>
      )}
      {strip('Недавно слушали', recent)}
      <Artists title="Любимые исполнители" list={p.artists} open={p.openArtist} />
      {(recent.length > 0 || likes.length > 0 || p.artists.length > 0) && strip('Для тебя', picks)}
      <Albums title="Новое у любимых исполнителей" list={fresh} open={p.openAlbum} />
      {strip('Любимые песни', likes)}
      <Albums title="Популярные альбомы · Apple Music" list={popular} open={p.openAlbum} />
    </>
  )
}
