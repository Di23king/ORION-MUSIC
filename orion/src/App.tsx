import { useSyncExternalStore, useState, useEffect, useRef, useMemo } from 'react'
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronRight,
  CirclePlus,
  Clock3,
  FolderOpen,
  Ellipsis,
  Heart,
  House,
  Settings2,
  SlidersVertical,
  LoaderCircle,
  ListMusic,
  Music2,
  Orbit,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import {
  restoreLibrary,
  isAlternate,
  provider,
  time,
  toggle,
  unique,
  type Playlist,
  type Track,
} from './music'
import { Preferences, Visual } from './appearance'
import { useAppearance } from './useAppearance'
import { SearchTools } from './SearchTools'
import './style.css'
import './appearance.css'
import { General, Settings, SoundPanel, NetworkPanel, type Panel } from './Settings'
import { Player, empty, type Now } from './player'
import { initial, safeSound } from './sound'
import './sound.css'
import { buildMatcher, normalize, type Song } from './discovery'
import { searchSources, allowed, pick as pickTrack, identify, type Mode } from './sources'
import { fromSong } from './ranking'
import './cloud.css'
import { Library, Shuffle, Repeat, Repeat1, Maximize2, Minimize2, Trash2, Pencil } from 'lucide-react'
import { Tracks, TrackMenu, type MenuItem } from './Tracks'
import { matches, moveItem, shuffle, enqueue, saveQueue, loadQueue, parseBackup } from './library'
import { Albums, Artists, Detail, SearchResults, Home, type BrowseProps } from './Browse'
import { albumFrom, type Album, type Artist } from './discovery'
import { Stats } from './History'
import { listen, clearHistory } from './listens'
import { Options } from './ArtistDiscovery'

function useStored<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, set] = useState<T>(() => {
    try {
      const raw = localStorage.getItem('orion1.' + key)
      const value = raw ? (JSON.parse(raw) ?? initial) : initial
      const restored = restoreLibrary<T>(key, value)
      if (raw && restored !== value && JSON.stringify(restored) !== raw) {
        const backup = 'orion1.backup05.' + key
        if (!localStorage.getItem(backup)) {
          try {
            localStorage.setItem(backup, raw)
          } catch {
            console.warn('Недостаточно места для копии коллекции')
          }
        }
      }
      if (Array.isArray(restored)) {
        if (key === 'favorites' || key === 'recent') return restored.map(hydrate) as T
        if (key === 'playlists') return restored.map((l) => ({ ...l, tracks: l.tracks.map(hydrate) })) as T
      }
      return restored
    } catch {
      return initial
    }
  })
  const changed = useRef(false)
  useEffect(() => {
    if (!changed.current) {
      changed.current = true
      return
    }
    try {
      localStorage.setItem('orion1.' + key, JSON.stringify(value))
    } catch {
      window.dispatchEvent(new Event('orion-storage-error'))
    }
  }, [key, value])
  return [value, set]
}

import { Cover } from './Art'
import { flushArt } from './artCache'
import './studio.css'
import './stage9.css'
import { ImportDialog } from './ImportDialog'
import { wave, feedback, mark, excluded, hidden } from './wave'
import { log } from './listens'
import { Lyrics } from './Lyrics'
import { hydrate, confirmed } from './records'
function Slider({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: number
  max: number
  onChange: (v: number) => void
}) {
  return (
    <input
      type="range"
      min="0"
      max={max || 1}
      step=".01"
      aria-label={label}
      disabled={!max}
      value={Math.min(max, value)}
      style={{ '--progress': (max ? (value / max) * 100 : 0) + '%' } as React.CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

// Position changes several times a second. Only the transport needs each sample.
function transport(initial: Now) {
  const updates = new Set<() => void>()
  let latest = initial
  return {
    snapshot: () => latest,
    subscribe(fn: () => void) {
      updates.add(fn)
      return () => {
        updates.delete(fn)
      }
    },
    publish(next: Now) {
      const prev = latest
      latest = next
      for (const listener of updates) listener()
      if (
        prev.queue !== next.queue ||
        prev.current?.id !== next.current?.id ||
        Math.floor(prev.pos / 10) !== Math.floor(next.pos / 10)
      )
        saveQueue(next)
      return (
        !next.playing ||
        prev.current !== next.current ||
        prev.queue !== next.queue ||
        prev.playing !== next.playing ||
        prev.buffering !== next.buffering ||
        prev.actualRate !== next.actualRate ||
        prev.duration !== next.duration ||
        prev.issue !== next.issue ||
        prev.stage !== next.stage ||
        prev.transition !== next.transition ||
        prev.pendingTitle !== next.pendingTitle
      )
    },
  }
}
function Progress({ store, player }: { store: ReturnType<typeof transport>; player: Player }) {
  const { pos, duration, current } = useSyncExternalStore(store.subscribe, store.snapshot)
  return (
    <div className="progress">
      <span>{time(pos)}</span>
      <Slider label="Позиция" value={pos} max={duration} onChange={(v) => player.seek(v)} />
      <span>{duration || !current || current.local ? time(Math.round(duration)) : '–:––'}</span>
    </div>
  )
}
export function App() {
  const { look, setLook } = useAppearance()
  const [panel, setPanel] = useState<Panel>(null)
  const [storedSound, setSound] = useStored('sound', initial)
  const sound = useMemo(() => safeSound(storedSound), [storedSound])
  const [pitchError, setPitchError] = useState(false)
  const [hide, setHide] = useStored('hideAlternates', true)
  const [view, selectView] = useState('home')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [suggest, setSuggest] = useState(false)
  const [remoteHints, setRemoteHints] = useState<string[]>([])
  useEffect(() => {
    const text = search.trim()
    if (!suggest || text.length < 3 || /^https?:/i.test(text)) return
    const id = 'hint-' + crypto.randomUUID()
    let stale = false
    const timer = setTimeout(() => {
      window.orion
        ?.metadata('artist', text, id)
        .then((rows) => {
          if (!stale) setRemoteHints(rows.map((a) => a.name))
        })
        .catch(() => {})
    }, 540)
    return () => {
      stale = true
      clearTimeout(timer)
      window.orion?.cancel(id)
    }
  }, [search, suggest])

  const onlineSource: Mode = 'soundcloud'
  const [refresh, setRefresh] = useState(0)
  const [discovered, setDiscovered] = useState<Track[]>([])
  const [trend, setTrend] = useStored<Track[]>('ruChart', [])
  const [hits, setHits] = useState<Track[]>([])
  const [searching, setSearching] = useState(false)
  const [noResults, setNoResults] = useState('')
  const [cloudFailed, setCloudFailed] = useState(false)
  const [alternates, setAlternates] = useState<{ song: Song; track: Track; list: Track[] }>()
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState('')
  const [songs, setSongs] = useState<Track[]>([])
  const [readTags, setReadTags] = useStored('readTags', true)
  const [tagged, setTagged] = useState<Map<string, Track>>(new Map())
  const files = useMemo(
    () => (readTags ? songs.map((s) => tagged.get(s.id) ?? s) : songs),
    [songs, tagged, readTags],
  )
  useEffect(() => {
    if (!readTags || !songs.length || !window.orion) return
    let stale = false
    void (async () => {
      for (let i = 0; i < songs.length && !stale; i += 24) {
        try {
          const batch = await window.orion!.tags(songs.slice(i, i + 24).map((t) => t.id))
          if (!stale) setTagged((old) => new Map([...old, ...batch.map((t) => [t.id, t] as const)]))
        } catch {
          break
        }
      }
    })()
    return () => {
      stale = true
    }
  }, [songs, readTags])
  const [likes, setLikes] = useStored<Track[]>('favorites', [])
  const [recent, setRecent] = useStored<Track[]>('recent', [])
  const [lists, setLists] = useStored<Playlist[]>('playlists', [])
  const [volume, setVolume] = useStored('volume', 0.72)
  const [muted, setMuted] = useState(false)
  const [modal, setModal] = useState<Track | 'new' | null>(null)
  const [name, setName] = useState('')
  const [artists, setArtists] = useStored<Artist[]>('artists', [])
  const [albums, setAlbums] = useStored<Album[]>('albums', [])
  const [queries, setQueries] = useStored<string[]>('queries', [])
  const [artist, setArtist] = useState<Artist>()
  const [album, setAlbum] = useState<Album>()
  const [previous, setPrevious] = useState('home')
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useStored('libraryOrder', 'default')
  const [menu, setMenu] = useState<MenuItem>()
  const [full, setFull] = useState(false)
  const [lyrics, setLyrics] = useState(false)
  const [hotkeys, setHotkeys] = useStored('hotkeys', true)
  const [notifications, setNotifications] = useStored('notifications', false)
  const [repeat, setRepeat] = useStored<'off' | 'one' | 'all'>('repeat', 'off')
  const [rename, setRename] = useState(false)
  const [saver, setSaver] = useStored('dataSaver', false)
  const [now, setNow] = useState(() => loadQueue(empty))
  const [store] = useState(() => transport(now))
  const { queue, current, playing, buffering, pos } = now
  useEffect(() => {
    if (!current || current.local || !playing || !full || lyrics || saver || !window.orion) return
    const timer = window.setTimeout(
      () =>
        void window
          .orion!.lyrics({
            artist: current.artist,
            title: current.title,
            album: (current.lookup?.album || '').replace(/ - (Single|EP)$/i, ''),
            duration: Math.round(store.snapshot().duration || current.duration || 0),
          })
          .catch(() => {}),
      650,
    )
    return () => window.clearTimeout(timer)
  }, [current, playing, full, lyrics, saver, store])
  const [warning, setWarning] = useState('')
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    const error = () =>
      setWarning('Не удалось сохранить изменения. Проверь место на диске и экспортируй плейлисты.')
    window.addEventListener('orion-storage-error', error)
    return () => window.removeEventListener('orion-storage-error', error)
  }, [])
  const [importing, importList] = useState<Playlist | true>()
  const [fast, setFast] = useStored('fastStart', true)
  const [preparation, showPreparation] = useState('')
  const [undo, setUndo] = useState<Track>()
  const [player] = useState(
    () =>
      new Player({
        change: (next) => {
          if (next.current?.id !== store.snapshot().current?.id) setExpanded(false)
          if (!next.current) setFull(false)
          if (store.publish(next)) setNow(next)
        },
        listened: listen,
        warn: setWarning,
        preparing: showPreparation,
        nativeVolume: (v) => {
          setMuted(!v)
          if (v) setVolume(v)
        },
        history: (t) => {
          if (t.viaYT) t = { ...t, verifiedAt: Date.now() }
          if (t.direct) t = { ...t, direct: undefined }
          t = confirmed(t)
          setRecent((prev) => unique([t, ...prev]).slice(0, 80))
          // Save a match after the player confirms playback.
          if (!t.cloud && !t.viaYT) return
          const update = (tracks: Track[]) =>
            tracks.map((item) =>
              item.id === t.id || (t.cloud && item.cloud === t.cloud)
                ? t.viaYT
                  ? {
                      ...item,
                      cloud: undefined,
                      matched: true,
                      youtubeId: t.youtubeId,
                      verifiedAt: t.verifiedAt,
                    }
                  : hydrate({ ...item, matched: true })
                : item,
            )
          setLikes(update)
          setLists((prev) => prev.map((l) => ({ ...l, tracks: update(l.tracks) })))
        },
        pitchError: () => {
          setPitchError(true)
          setWarning('Питч недоступен. Остальные настройки работают.')
        },
      }),
  )
  useEffect(() => {
    player.configureStartup(fast, saver)
    if (!fast || saver) return
    const hint = document.createElement('iframe')
    hint.hidden = true
    hint.src = 'orion-player://embed/warm.html'
    document.body.append(hint)
    return () => hint.remove()
  }, [fast, saver, player])
  useEffect(() => player.setRepeat(repeat), [player, repeat])
  useEffect(() => {
    const state = store.snapshot()
    if (!state.current || state.current.local) return
    return player.prepare(
      state.queue.slice(
        Math.max(
          0,
          state.queue.findIndex((t) => t.id === state.current?.id),
        ),
      ),
    )
  }, [player, store])
  useEffect(() => {
    const save = () => saveQueue(store.snapshot())
    window.addEventListener('pagehide', save)
    return () => {
      save()
      window.removeEventListener('pagehide', save)
      player.dispose()
    }
  }, [player, store])
  useEffect(() => {
    saveQueue(store.snapshot())
  }, [queue, playing, store])
  useEffect(() => player.configSound(sound), [player, sound])
  useEffect(() => player.setVolume(muted ? 0 : volume), [player, muted, volume])
  const main = useRef<HTMLElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const focus = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const isLiked = (t: Track) => likes.some((a) => a.id === t.id)
  const selected = lists.find((l) => l.id === view)
  useEffect(() => {
    if (!selected || !fast || saver || store.snapshot().playing || store.snapshot().buffering) return
    return player.prepare(selected.tracks)
  }, [selected, player, fast, saver, store])
  const library = useMemo(
    () => unique([...files, ...likes, ...lists.flatMap((l) => l.tracks)]),
    [files, likes, lists],
  )
  const results = useMemo(() => {
    const matched = unique([...library, ...recent.filter((t) => t.cloud || t.video)]).filter((t) => {
      if (!allowed(t, onlineSource)) return false
      const text = normalize(t.artist + ' ' + t.title)
      return matches(text + ' ' + (t.lookup?.album || ''), query)
    })
    const saved = new Set(library.map((t) => t.id))
    const all = unique([...matched, ...hits])
    const visible = hide ? all.filter((t) => saved.has(t.id) || !isAlternate(t)) : all
    return { visible, hidden: all.length - visible.length }
  }, [library, recent, query, hide, hits, onlineSource])
  useEffect(() => {
    if (view !== 'search' || !query) return
    let stale = false
    const abort = new AbortController()
    searchSources(
      query,
      onlineSource,
      (ts) => {
        if (!stale) setHits(ts)
      },
      abort.signal,
    )
      .then((ts) => {
        if (!stale && !ts.length)
          setNoResults(
            query.startsWith('https://')
              ? 'По этой ссылке не найден публичный трек.'
              : 'Если записи нет в каталоге, можно вставить публичную ссылку SoundCloud.',
          )
      })
      .catch(() => {
        if (!stale) setCloudFailed(true)
      })
      .finally(() => {
        if (!stale) setSearching(false)
      })
    return () => {
      stale = true
      abort.abort()
    }
  }, [view, query, refresh, onlineSource])
  const chartRows = useMemo(() => {
    const local = buildMatcher(files)
    const known = unique([...recent, ...library]).filter(
      (t) => (t.cloud || t.video) && allowed(t, onlineSource),
    )
    const played = new Map(known.map((t) => [t.id, t]))
    return trend.map((t) => {
      t = hydrate(t)
      if (!t.lookup) return t
      const file = local(t.lookup)
      if (file) return { ...file, cover: file.cover || t.cover }
      const saved = played.get(t.id) ?? pickTrack(t.lookup, known, onlineSource)
      return saved
        ? {
            ...t,
            cloud: saved.cloud,
            video: saved.video,
            engine: saved.engine,
            duration: saved.duration,
            cover: t.cover || saved.cover,
            uploader: saved.uploader,
            official: saved.official,
          }
        : t
    })
  }, [files, recent, trend, library, onlineSource])
  const useCollection = !!offline && !trend.length
  const baseRows =
    selected?.tracks ??
    (view === 'home'
      ? useCollection
        ? unique([...likes, ...recent, ...files]).slice(0, 12)
        : chartRows
      : view === 'search'
        ? results.visible
        : view === 'library'
          ? library
          : view === 'files'
            ? files
            : view === 'likes'
              ? likes
              : view === 'history'
                ? recent
                : queue)
  const searchable = ['files', 'likes', 'library', 'history'].includes(view)
  const rows = (() => {
    if (!searchable) return baseRows
    const list = baseRows.filter((t) =>
      matches(t.title + ' ' + t.artist + ' ' + (t.lookup?.album || ''), filter),
    )
    if (sort === 'title' || sort === 'artist') list.sort((a, b) => a[sort].localeCompare(b[sort], 'ru'))
    if (sort === 'duration') list.sort((a, b) => b.duration - a.duration)
    return list
  })()
  const title =
    selected?.name ??
    (
      {
        home: useCollection ? 'Твоя коллекция' : 'Чарт России',
        library: 'Моя библиотека',
        files: 'На компьютере',
        likes: 'Избранное',
        history: 'Недавние',
        search: 'В коллекции и SoundCloud',
        queue: 'Очередь',
      } as Record<string, string>
    )[view]

  useEffect(() => {
    window.orion
      ?.list()
      .then(setSongs)
      .catch(() => setWarning('Не удалось открыть список файлов.'))
  }, [])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [view, query, artist?.id, album?.id])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  useEffect(() => {
    if (view !== 'home') return
    let stale = false
    const request = window.orion?.chart() ?? Promise.reject()
    request
      .then((songs) => {
        if (!stale) setTrend(songs.map(fromSong))
      })
      .catch(() => {
        if (!stale) setOffline('Не удалось обновить чарт.')
      })
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
    }
  }, [view, refresh, setTrend])

  function setView(target: string) {
    setFilter('')
    setMenu(undefined)
    setRename(false)
    if (target === 'home' || target === 'search') {
      if (target === 'home') {
        setLoading(true)
        setOffline('')
      } else {
        setHits([])
        setSearching(true)
        setCloudFailed(false)
        setNoResults('')
      }
      setRefresh((n) => n + 1)
    }
    selectView(target)
  }
  async function pick() {
    if (!window.orion) {
      setWarning('Для выбора файлов запусти приложение через npm run desktop.')
      return
    }
    if (busy) return
    setBusy(true)
    try {
      const picked = await window.orion.pick()
      if (picked.length) {
        setSongs((s) => unique([...picked, ...s]))
        setView('files')
        setWarning('')
      }
    } catch {
      setWarning('Не удалось добавить файлы. Проверь доступ к папке.')
    } finally {
      setBusy(false)
    }
  }
  function play(t: Track | undefined, l: Track[]) {
    setExpanded(false)
    player.play(t, l)
  }
  function move(delta: number) {
    const n = store.snapshot()
    if (delta > 0 && n.current && n.playing && n.pos < 30)
      mark(n.current, { skip: (feedback(n.current).skip || 0) + 1 })
    player.step(store.snapshot(), delta)
  }
  function pause() {
    player.toggle(store.snapshot(), rows)
  }
  function submitQuery(q: string) {
    const value = q.trim().slice(0, 150)
    if (!value) return
    setSuggest(false)
    focus.current?.blur()
    const clean = /^https?:/i.test(value) ? value.split(/[?#]/)[0] : value
    if (/^https?:/i.test(value) && !/^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+\/?$/.test(clean)) {
      setWarning('Вставь публичную ссылку на трек вида https://soundcloud.com/артист/трек.')
      setSearching(false)
      return
    }
    setRemoteHints([])
    setQueries((prev) => [clean, ...prev.filter((q) => q !== clean)].slice(0, 20))
    setSearch(clean)
    setQuery(clean)
    setView('search')
  }
  function open(t: Track | 'new') {
    setRename(false)
    setName('')
    setModal(t)
  }
  function create() {
    if (!name.trim() || !modal) return
    if (rename && selected) {
      setLists((all) => all.map((l) => (l === selected ? { ...l, name: name.trim() } : l)))
      setModal(null)
      setRename(false)
      return
    }
    const list = { id: crypto.randomUUID(), name: name.trim(), tracks: modal === 'new' ? [] : [modal] }
    setLists((a) => [list, ...a])
    setModal(null)
    if (modal === 'new') setView(list.id)
  }
  function heart(t: Track) {
    const on = isLiked(t)
    return (
      <button
        className={'icon heart ' + (on ? 'liked' : '')}
        title={on ? 'Убрать из избранного' : 'В избранное'}
        onClick={() => setLikes((prev) => toggle(prev, t))}
      >
        <Heart size={18} fill={on ? 'currentColor' : 'none'} />
      </button>
    )
  }
  const nav = (id: string, label: string, icon: React.ReactNode, count?: number) => (
    <button key={id} className={'nav ' + (view === id ? 'active' : '')} onClick={() => setView(id)}>
      {icon}
      <span>{label}</span>
      {!!count && <small>{count}</small>}
    </button>
  )
  const hasMix = discovered.length + library.length + recent.length + trend.length > 0
  const running = playing || buffering
  const inWave = player.isWave && !!current
  function exclude(t: Track) {
    const remove = !hidden(t)
    mark(t, { hidden: remove })
    invalidate((x) => x + 1)
    if (remove && player.isWave) {
      const state = store.snapshot()
      const i = state.queue.findIndex((x) => x.id === state.current?.id)
      const list = state.queue.filter((x, j) => j < i || !hidden(x))
      if (state.current && hidden(state.current)) {
        if (list[i]) player.play(list[i], list, true)
        else player.stop()
      } else player.replaceQueue(state, list)
    }
    setUndo(remove ? t : undefined)
    setWarning(remove ? 'Больше не рекомендуем эту песню.' : 'Песня возвращена в рекомендации.')
  }
  const online = !!current && !current.local
  function showCloud() {
    if (current?.viaYT) {
      document.querySelector<HTMLIFrameElement>('.yt-frame')?.focus()
      return
    }
    if (now.issue || !current?.cloud) {
      alternateSong()
      return
    }
    setExpanded((v) => !v)
  }
  const waiting = (view === 'home' && loading) || (view === 'search' && (searching || cloudFailed))
  const alternateSong = () => {
    if (!current) return
    setAlternates({
      track: current,
      list: queue,
      song: identify(current),
    })
  }

  // Offer a manual choice once per failed request. Closing it must not start a search again.
  const [dismissed, dismiss] = useState<Track[]>()
  const choice =
    alternates ??
    (!window.orion &&
    now.alternatives?.length &&
    now.alternatives !== dismissed &&
    now.issue &&
    current &&
    !panel &&
    !modal &&
    !playing
      ? { track: current, list: queue, song: identify(current) }
      : undefined)
  const [revision, invalidate] = useState(0)
  const pool = useMemo(() => unique([...library, ...recent, ...hits]), [library, recent, hits])
  const suggestions = useMemo(
    () =>
      [
        ...new Set([
          ...queries,
          ...remoteHints,
          ...artists.map((a) => a.name),
          ...albums.map((a) => a.title),
          ...pool.flatMap((t) => [t.artist, t.title]),
          ...trend.map((t) => t.artist),
        ]),
      ]
        .filter((v) => v && matches(v, search))
        .slice(0, 6),
    [queries, remoteHints, artists, albums, pool, trend, search],
  )
  function showArtist(a: Artist) {
    setFull(false)
    setPrevious(view === 'detail' ? previous : view)
    setAlbum(undefined)
    setArtist(a)
    setView('detail')
  }
  function showAlbum(a: Album) {
    setFull(false)
    if (view !== 'detail') {
      setArtist(undefined)
      setPrevious(view)
    }
    setAlbum(a)
    setView('detail')
  }
  function visitArtist(t: Track) {
    const s = t.lookup
    if (s?.artistId && !/[,&]/.test(s.artist))
      showArtist({ id: s.artistId, name: s.artist, genre: s.genre || '' })
    else {
      setFull(false)
      submitQuery(t.artist.split(/,|&/)[0])
    }
  }
  function add(items: Track[], next = false) {
    player.replaceQueue(now, enqueue(now, items, next))
  }
  function editList(list: Track[], from: number, to: number) {
    const updated = to < 0 ? list.filter((_, i) => i !== from) : moveItem(list, from, to)
    if (selected && !full)
      setLists((prev) => prev.map((l) => (l.id === selected.id ? { ...l, tracks: updated } : l)))
    else player.replaceQueue(now, updated)
  }
  function table(tracks: Track[], limit?: number, editable = false) {
    return (
      <Tracks
        key={view + ':' + (tracks[0]?.id || '')}
        rows={tracks}
        prepareTrack={(t) => {
          if (!t.youtubeId) player.prepare([t])
        }}
        current={current?.id}
        playing={playing}
        loading={buffering}
        likes={likes}
        limit={limit}
        play={play}
        pause={pause}
        like={(t) => setLikes((prev) => toggle(prev, t))}
        menu={setMenu}
        reorder={editable ? (from, to) => editList(tracks, from, to) : undefined}
      />
    )
  }
  function clear() {
    if (!window.confirm('Очистить недавние треки и статистику прослушивания?')) return
    clearHistory()
    setRecent([])
  }
  const browse: BrowseProps = {
    artist,
    album,
    artists,
    albums,
    openArtist: showArtist,
    openAlbum: showAlbum,
    player,
    follow: (a) =>
      setArtists((items) =>
        items.some((i) => i.id === a.id) ? items.filter((i) => i.id !== a.id) : [a, ...items],
      ),
    save: (a) =>
      setAlbums((items) =>
        items.some((i) => i.id === a.id) ? items.filter((i) => i.id !== a.id) : [a, ...items],
      ),
    play,
    enqueue: add,
    table,
    pool,
    back: () => (album && artist ? setAlbum(undefined) : setView(previous)),
  }
  const inputs = useRef({ pause, move, now })
  useEffect(() => {
    inputs.current = { pause, move, now }
  })
  useEffect(() => {
    const commands = {
      play: () => {
        if (!inputs.current.now.playing && !inputs.current.now.buffering) inputs.current.pause()
      },
      pause: () => {
        if (inputs.current.now.playing || inputs.current.now.buffering) inputs.current.pause()
      },
      previoustrack: () => inputs.current.move(-1),
      nexttrack: () => inputs.current.move(1),
    }
    for (const [key, fn] of Object.entries(commands))
      navigator.mediaSession?.setActionHandler(key as MediaSessionAction, fn)
    navigator.mediaSession?.setActionHandler('seekto', (e) => {
      if (e.seekTime !== undefined) player.seek(e.seekTime)
    })
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        setFull(false)
        setSuggest(false)
      }
      if (!hotkeys || e.repeat) return
      if (e.ctrlKey && e.code === 'KeyF') {
        e.preventDefault()
        setFull(false)
        focus.current?.focus()
        return
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if (e.ctrlKey && e.code === 'KeyL') {
        e.preventDefault()
        if (inputs.current.now.current) {
          setFull(true)
          setLyrics(true)
        }
        return
      }
      if (e.altKey && ['ArrowRight', 'ArrowLeft'].includes(e.code)) {
        e.preventDefault()
        const n = store.snapshot()
        if (n.duration)
          player.seek(Math.min(n.duration, Math.max(0, n.pos + (e.code === 'ArrowRight' ? 10 : -10))))
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        inputs.current.pause()
      }
      if (e.ctrlKey && ['ArrowLeft', 'ArrowRight'].includes(e.code))
        inputs.current.move(e.code === 'ArrowRight' ? 1 : -1)
    }
    const cleanup = window.orion?.onToggle(() => inputs.current.pause())
    window.addEventListener('keydown', onKey)
    return () => {
      cleanup?.()
      window.removeEventListener('keydown', onKey)
    }
  }, [player, hotkeys, store])
  useEffect(() => {
    const session = navigator.mediaSession
    if (!session?.setPositionState) return
    let last = -1
    const update = () => {
      const n = store.snapshot()
      if (!n.duration || !Number.isFinite(n.duration)) return
      const bucket = Math.floor(n.pos / 5)
      if (last === bucket && n.playing) return
      last = bucket
      session.setPositionState({
        duration: n.duration,
        position: Math.min(n.duration, Math.max(0, n.pos)),
        playbackRate: n.actualRate || (n.current?.local ? sound.speed : 1),
      })
    }
    update()
    return store.subscribe(update)
  }, [store, sound.speed, current, playing, now.actualRate])
  useEffect(() => {
    if (!navigator.mediaSession) return
    navigator.mediaSession.metadata = current
      ? new MediaMetadata({
          title: current.title,
          artist: current.artist,
          album: current.lookup?.album,
          artwork: current.cover ? [{ src: current.cover }] : [],
        })
      : null
    navigator.mediaSession.playbackState = playing ? 'playing' : current ? 'paused' : 'none'
  }, [current, playing])
  const notified = useRef('')
  useEffect(() => {
    if (current && playing && current.id !== notified.current) {
      notified.current = current.id
      if (notifications && !document.hasFocus()) window.orion?.notify(current.title, current.artist)
    }
  }, [current, playing, notifications])
  async function transfer(save: boolean) {
    try {
      const data = {
        format: 'orion-1',
        playlists: lists,
        settings: { sound, volume, hide, look, hotkeys, notifications, readTags },
      }
      const result = await window.orion?.backup(save ? JSON.stringify(data, null, 2) : undefined)
      if (!result) return ''
      if (result === true) return 'Файл сохранён.'
      const incoming = parseBackup(result)
      const settings = incoming.settings
      if (
        !confirm(
          'Добавить плейлисты (' +
            incoming.playlists.length +
            ')' +
            (settings ? ' и применить настройки' : '') +
            '? Существующие плейлисты сохранятся.',
        )
      )
        return ''
      if (settings) {
        setLook(settings.look)
        setHide(settings.hide)
        setHotkeys(settings.hotkeys)
        setVolume(settings.volume)
        setSound(settings.sound)
        setNotifications(settings.notifications)
        setReadTags(settings.readTags)
      }
      setLists((prev) => [...incoming.playlists, ...prev])
      return 'Импорт завершён. Локальные файлы доступны в исходном профиле.'
    } catch {
      return 'Проверь формат JSON и размер файла (до 8 МБ).'
    }
  }
  const trackList = (
    <>
      <div className="heading">
        <h2 title={view === 'search' ? query : title}>{title}</h2>
        {view === 'home' && !useCollection ? (
          <span className="meta">Apple Music{offline ? ' · сохранённый чарт' : ''}</span>
        ) : (
          <span className="meta">{rows.length}</span>
        )}
        {!!rows.length && view !== 'home' && (
          <button className="mini" onClick={() => play(rows[0], rows)}>
            <Play size={14} fill="currentColor" />
            Слушать
          </button>
        )}
      </div>
      {view === 'search' && <SearchTools hide={hide} setHide={setHide} hidden={results.hidden} />}
      {view === 'search' && searching && (
        <p className="pending">
          <LoaderCircle className="spin" size={15} />
          Ищем треки…
        </p>
      )}
      {view === 'search' && noResults && !rows.length && !searching && !cloudFailed && (
        <div className="feedback">
          {noResults}
          <button onClick={() => setPanel('network')}>Подключение</button>
        </div>
      )}
      {view === 'search' && cloudFailed && (
        <div className="feedback">
          Сервис поиска не ответил.<button onClick={() => setPanel('network')}>Подключение</button>
          <button onClick={() => setView(view)}>Повторить</button>
        </div>
      )}
      {view === 'home' && offline && (
        <div className="feedback">
          {offline} Поиск по названию работает отдельно.
          <button onClick={() => setView(view)}>Повторить</button>
        </div>
      )}
      {view === 'home' && loading && !rows.length && (
        <div className="skeleton" role="status" aria-label="Загружаем чарт" />
      )}
      {!rows.length && !waiting && view !== 'search' && (
        <div className="empty">
          <Music2 size={32} />
          <h3>
            {view === 'search'
              ? results.hidden > 0
                ? 'Все совпадения скрыты фильтром'
                : 'Попробуй другое название или исполнителя'
              : view === 'files'
                ? 'Добавь музыку с компьютера'
                : view === 'likes'
                  ? 'Нажми на сердечко рядом с треком'
                  : view === 'history'
                    ? 'Здесь появятся прослушанные треки'
                    : view === 'queue'
                      ? 'Включи первый трек'
                      : selected
                        ? 'Добавь треки кнопкой «+» в списке музыки'
                        : 'Пока нет доступных треков'}
          </h3>
          <button
            className="add"
            onClick={() => {
              if (view === 'search' && results.hidden > 0) setHide(false)
              else if (view === 'files') pick()
              else focus.current?.focus()
            }}
          >
            {view === 'files'
              ? 'Выбрать файлы'
              : view === 'search' && results.hidden > 0
                ? 'Показать все треки'
                : 'Найти музыку'}
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      {table(rows, 75, view === 'queue' || !!selected)}
    </>
  )
  return (
    <div className="app">
      <aside>
        <div id="yt-slot" className="open" />
        <div className="sideScroll">
          <div className="brand">
            <Orbit size={31} strokeWidth={2.2} />
            <div>
              ORION <em>MUSIC</em>
            </div>
          </div>
          {nav('home', 'Главная', <House />)}
          {nav('library', 'Библиотека', <Library />, library.length)}
          {nav('files', 'На компьютере', <FolderOpen />, songs.length)}
          {nav('likes', 'Избранное', <Heart />, likes.length)}
          {nav('history', 'История', <Clock3 />)}
          {nav('queue', 'Очередь', <ListMusic />, queue.length)}
          <div className="sub">
            Плейлисты
            <button className="icon" title="Создать плейлист" onClick={() => open('new')}>
              <Plus size={19} />
            </button>
          </div>
          <button className="nav importLink" onClick={() => importList(true)}>
            <ListMusic />
            Импорт плейлиста
          </button>
          <div className="playlists">
            {lists.map((l) => nav(l.id, l.name, <ListMusic />, l.tracks.length))}
            {!lists.length && (
              <button className="nav dim" onClick={() => open('new')}>
                <CirclePlus />
                Создать плейлист
              </button>
            )}
          </div>
          <div className="hint">
            <button className="appearance-button" title="Настройки" onClick={() => setPanel('settings')}>
              <Settings2 size={19} />
              <span>Настройки</span>
              <i />
            </button>
          </div>
        </div>
      </aside>
      <section>
        <header>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              submitQuery(search)
            }}
          >
            <Search size={20} />
            <input
              ref={focus}
              type="search"
              aria-label="Поиск музыки"
              placeholder="Исполнитель, трек или альбом"
              value={search}
              maxLength={150}
              onFocus={() => setSuggest(true)}
              onBlur={() => setSuggest(false)}
              onChange={(e) => {
                setSearch(e.target.value)
                setSuggest(true)
              }}
            />
            <button title="Найти" className="icon" disabled={!search.trim()}>
              <ArrowRight size={18} />
            </button>
            {suggest && !!suggestions.length && (
              <div className="suggest" onMouseDown={(e) => e.preventDefault()}>
                {suggestions.map((v) => (
                  <button type="button" key={v} onClick={() => submitQuery(v)}>
                    {queries.includes(v) ? <Clock3 /> : <Search />}
                    {v}
                  </button>
                ))}
                {!!queries.length && (
                  <button type="button" onClick={() => setQueries([])}>
                    Очистить историю поиска
                  </button>
                )}
              </div>
            )}
          </form>

          <button className="add" onClick={pick} disabled={busy}>
            <Plus size={18} />
            Добавить файлы
          </button>
        </header>
        <main ref={main}>
          {view === 'home' && (
            <div className={'hero hero-' + look.artwork + (inWave && running ? ' liveWave' : '')}>
              <Visual kind={look.artwork} />
              <div className="copy">
                <div className="kicker">
                  <AudioLines size={17} /> ПЕРСОНАЛЬНЫЙ МИКС
                </div>
                <h1>Своя волна</h1>
                <p>
                  {library.length || recent.length
                    ? 'Твои любимые треки, недавние записи и музыка из чарта.'
                    : 'Отмечай любимые треки, чтобы настроить микс.'}
                </p>
                <button
                  className="cta"
                  disabled={(loading && !hasMix) || (inWave && buffering)}
                  onClick={() => {
                    if (player.isWave && store.snapshot().buffering) return
                    if (inWave && !now.issue) {
                      pause()
                      return
                    }
                    if (!hasMix) {
                      pick()
                      return
                    }
                    const q = wave(
                      [...discovered, ...likes, ...recent, ...library, ...chartRows].map(hydrate),
                      likes,
                      recent,
                      artists.map((a) => a.name),
                      log,
                      Date.now(),
                    )
                    if (!q.length) setWarning('Пока нет подходящих треков для волны.')
                    else player.play(q[0], q, true)
                  }}
                >
                  <Play size={16} fill="currentColor" />
                  {inWave
                    ? buffering
                      ? 'Запускается…'
                      : playing
                        ? 'Волна играет'
                        : now.issue
                          ? 'Повторить'
                          : 'Продолжить'
                    : loading && !hasMix
                      ? 'Загрузка…'
                      : hasMix
                        ? 'Слушать микс'
                        : 'Добавить файлы'}
                </button>
                {inWave && buffering && (
                  <button className="waveAction" onClick={() => player.stop()}>
                    Отменить
                  </button>
                )}
                {inWave && current && (
                  <button className="waveAction" onClick={() => exclude(current)}>
                    Не интересно
                  </button>
                )}
              </div>
            </div>
          )}
          {view === 'home' && (
            <Home
              p={browse}
              likes={likes}
              recent={recent}
              key={revision}
              discover={setDiscovered}
              chart={chartRows}
              current={!running ? current : null}
              pos={pos}
              resume={pause}
            />
          )}
          {view === 'history' && <Stats clear={clear} />}
          {searchable && (
            <div className="filters">
              <input
                type="search"
                placeholder="Поиск в этом разделе"
                aria-label="Поиск в разделе"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <select aria-label="Сортировка" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="default">По умолчанию</option>
                <option value="title">По названию</option>
                <option value="artist">По исполнителю</option>
                <option value="duration">По длительности</option>
              </select>
            </div>
          )}
          {view === 'library' && (
            <>
              <Artists
                list={artists.filter((a) => matches(a.name, filter))}
                title="Любимые исполнители"
                open={showArtist}
              />
              <Albums
                list={albums.filter((a) => matches(a.title + ' ' + a.artist, filter))}
                title="Мои альбомы"
                open={showAlbum}
              />
            </>
          )}
          {selected && (
            <div className="actions">
              {selected.tracks.some((t) => t.matched === false) && (
                <button className="add" onClick={() => importList(selected)}>
                  Повторить поиск
                </button>
              )}
              <button
                className="add"
                onClick={() => {
                  setRename(true)
                  setName(selected.name)
                  setModal('new')
                }}
              >
                <Pencil size={15} />
                Переименовать
              </button>
              <button
                className="add"
                onClick={() => {
                  if (confirm('Удалить плейлист «' + selected.name + '»?')) {
                    setLists((a) => a.filter((l) => l.id !== selected.id))
                    setView('library')
                  }
                }}
              >
                <Trash2 size={15} />
                Удалить
              </button>
            </div>
          )}
          {view === 'queue' && queue.length > 0 && (
            <div className="actions">
              <button className="add" onClick={() => player.stop()}>
                <Trash2 size={15} />
                Очистить очередь
              </button>
              <span className="meta">
                Дальше ·{' '}
                {(repeat === 'one'
                  ? current
                  : (queue[queue.findIndex((t) => t.id === current?.id) + 1] ??
                    (repeat === 'all' ? queue[0] : null))
                )?.title || 'Конец очереди'}
              </span>
            </div>
          )}
          {view === 'search' ? (
            <SearchResults
              key={query + refresh}
              p={browse}
              query={query}
              lists={lists}
              openList={setView}
              hide={hide}
            >
              {trackList}
            </SearchResults>
          ) : view === 'detail' ? (
            <Detail key={album ? 'album' + album.id : 'artist' + artist?.id} p={browse} />
          ) : (
            trackList
          )}
        </main>
      </section>
      {full && current && (
        <div className="full">
          <div className="blur">
            <Cover track={current} />
          </div>
          <div className="large">
            <Cover track={current} />
            <h1>{current.title}</h1>
            <button onClick={() => visitArtist(current)}>{current.artist}</button>
            <small>
              {current.lookup?.album} · {provider(current)}
            </small>
          </div>
          <div className="side-queue">
            <div className="tabs">
              <button aria-pressed={!lyrics} onClick={() => setLyrics(false)}>
                Очередь
              </button>
              <button aria-pressed={lyrics} onClick={() => setLyrics(true)}>
                Текст
              </button>
              <button title="Свернуть плеер" onClick={() => setFull(false)}>
                <Minimize2 size={18} />
              </button>
            </div>
            {lyrics ? (
              <Lyrics key={current.id} track={current} store={store} seek={(v) => player.seek(v)} />
            ) : (
              table(queue, 75, true)
            )}
          </div>
        </div>
      )}
      {menu && (
        <TrackMenu
          item={menu}
          close={() => setMenu(undefined)}
          add={(next) => add([menu.track], next)}
          playlist={() => open(menu.track)}
          artist={() => visitArtist(menu.track)}
          album={() => showAlbum(albumFrom(menu.track.lookup!))}
          hide={() => exclude(menu.track)}
          version={() => setAlternates({ track: menu.track, list: menu.rows, song: identify(menu.track) })}
          edit={(to) => editList(menu.rows, menu.index, to)}
        />
      )}
      {(warning || now.issue) && (
        <div className="warning" role="alert">
          {warning || now.issue}
          {undo && warning?.startsWith('Больше') && (
            <button className="try-version" onClick={() => exclude(undo)}>
              Отменить
            </button>
          )}
          {now.issue && online && (
            <button className="try-version" onClick={() => setPanel('network')}>
              Подключение
            </button>
          )}
          {now.issue && online && (
            <button className="try-version" onClick={alternateSong}>
              Версии
            </button>
          )}
          {now.issue && (
            <button className="try-version" onClick={() => play(current ?? undefined, queue)}>
              Повторить
            </button>
          )}
          <button
            className="icon"
            title="Закрыть"
            onClick={() => {
              setWarning('')
              player.dismissIssue()
              const next = { ...store.snapshot(), issue: undefined }
              store.publish(next)
              setNow(next)
            }}
          >
            <X size={17} />
          </button>
        </div>
      )}
      <div id="cloud-decks" className={expanded && current?.cloud && !now.issue ? 'open' : ''}>
        <div className="cloud-tools">
          <b>SoundCloud</b>
          <button className="try-version" onClick={alternateSong}>
            Версии
          </button>
          <button className="icon" title="Свернуть" onClick={() => setExpanded(false)}>
            <X size={17} />
          </button>
        </div>
      </div>
      {importing && (
        <ImportDialog
          initial={importing === true ? undefined : importing}
          close={() => importList(undefined)}
          save={(list) => {
            setLists((old) => [list, ...old.filter((l) => l.id !== list.id)])
            importList(undefined)
            setView(list.id)
          }}
        />
      )}
      <footer>
        <div id="decks" hidden />
        <div className="details">
          {current ? (
            <>
              {online ? (
                <button
                  className="art-toggle"
                  aria-expanded={expanded}
                  title={current.cloud ? 'Плеер SoundCloud' : 'Версии трека'}
                  onClick={showCloud}
                >
                  <Cover track={current} />
                </button>
              ) : (
                <Cover track={current} />
              )}
              <span className="track">
                <b
                  title={current.lookup?.album || current.title}
                  className="link"
                  onClick={() =>
                    current.lookup?.albumId ? showAlbum(albumFrom(current.lookup)) : setFull(true)
                  }
                >
                  {current.title}
                </b>
                <small className="link" onClick={() => visitArtist(current)} title={current.artist}>
                  {now.pendingTitle
                    ? (now.stage || 'Загрузка…') + ' «' + now.pendingTitle + '»'
                    : buffering && !playing
                      ? now.stage || 'Загрузка…'
                      : current.artist}
                </small>
                {now.transition ? (
                  <small className="fading" title={now.transition}>
                    Плавный переход
                  </small>
                ) : (
                  online && (
                    <button
                      className="service"
                      onClick={showCloud}
                      title={current.cloud ? 'Открыть SoundCloud в плеере' : 'Версии трека'}
                    >
                      {provider(current)} {preparation && ' · ' + preparation}
                      {current.uploader && current.uploader !== current.artist
                        ? ' · ' + current.uploader
                        : ''}
                    </button>
                  )
                )}
              </span>
              {!online && <small>На ПК</small>}
              {online && (
                <button className="icon versions-menu" title="Версии" onClick={alternateSong}>
                  <Ellipsis size={18} />
                </button>
              )}
              {heart(current)}
            </>
          ) : (
            <>
              <span className="cover">
                <Music2 size={20} />
              </span>
              <span className="track">
                <b>Выбери трек</b>
                <small>ORION MUSIC</small>
              </span>
            </>
          )}
        </div>
        <div className="center">
          <div className="controls">
            <button
              className="icon"
              title="Перемешать очередь"
              disabled={queue.length < 2}
              onClick={() =>
                player.replaceQueue(
                  now,
                  current ? [current, ...shuffle(queue.filter((t) => t.id !== current.id))] : shuffle(queue),
                )
              }
            >
              <Shuffle size={17} />
            </button>
            <button className="icon" title="Предыдущий" disabled={!queue.length} onClick={() => move(-1)}>
              <SkipBack fill="currentColor" size={19} />
            </button>
            <button
              className="play"
              title={buffering && !playing ? 'Остановить загрузку' : running ? 'Пауза' : 'Воспроизвести'}
              onClick={pause}
              disabled={!current && !rows.length}
            >
              {buffering && !playing ? (
                <LoaderCircle size={20} className="spin" />
              ) : playing ? (
                <Pause fill="currentColor" size={19} />
              ) : (
                <Play fill="currentColor" size={18} />
              )}
            </button>
            <button className="icon" title="Следующий" disabled={!queue.length} onClick={() => move(1)}>
              <SkipForward fill="currentColor" size={19} />
            </button>
            <button
              className={'icon ' + (repeat !== 'off' ? 'liked' : '')}
              title={
                repeat === 'off'
                  ? 'Включить повтор очереди'
                  : repeat === 'all'
                    ? 'Повторять трек'
                    : 'Выключить повтор'
              }
              onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
            >
              {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={17} />}
            </button>
          </div>
          <Progress player={player} store={store} />
        </div>
        <div className="volume">
          <button
            title="Настройка музыки"
            className={
              'icon sound-button ' +
              (sound.pitch || sound.speed !== 1 || (sound.eq && sound.bands.some(Boolean)) ? 'liked' : '')
            }
            onClick={() => setPanel('sound')}
          >
            <SlidersVertical size={19} />
          </button>
          <button
            title="Очередь"
            className={'icon ' + (view === 'queue' ? 'liked' : '')}
            onClick={() => {
              setView('queue')
              setFull(false)
            }}
          >
            <ListMusic size={21} />
          </button>
          <button
            title={muted || !volume ? 'Включить звук' : 'Выключить звук'}
            className="icon"
            onClick={() => {
              if (!volume) {
                setVolume(0.6)
                setMuted(false)
              } else setMuted(!muted)
            }}
          >
            {muted || !volume ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <Slider
            label="Громкость"
            value={muted ? 0 : volume}
            max={1}
            onChange={(v) => {
              setVolume(v)
              setMuted(false)
            }}
          />
          <button
            title={full ? 'Обычный режим' : 'Во весь экран'}
            disabled={!current}
            className="icon"
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
      </footer>
      {choice && (
        <Options
          song={choice.song}
          initialHits={choice.track === current ? now.alternatives : undefined}
          close={() => {
            dismiss(now.alternatives)
            setAlternates(undefined)
          }}
          play={(chosen) => {
            const { track, list } = choice
            const replacement =
              chosen.cloud && track.lookup && pickTrack(track.lookup, [chosen], onlineSource)
                ? { ...chosen, id: track.id, lookup: track.lookup, cover: track.lookup.cover || chosen.cover }
                : chosen
            play(
              replacement,
              list.map((t) => (t === track || t.id === track.id ? replacement : t)),
            )
          }}
          available={unique([...library, ...rows])}
          hide={hide}
        />
      )}
      {panel === 'look' && <Preferences look={look} setLook={setLook} close={() => setPanel(null)} />}
      {panel === 'network' && (
        <NetworkPanel
          test={(t) => {
            setPanel(null)
            play(t, [t])
          }}
          setPanel={setPanel}
          stage={buffering ? now.stage : undefined}
          issue={now.issue}
        />
      )}
      {panel === 'settings' && (
        <Settings setPanel={setPanel} hide={hide} setHide={setHide}>
          <div className="stagePrefs">
            <label>
              <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Быстрый
              запуск
            </label>
            <label>
              <input type="checkbox" checked={saver} onChange={(e) => setSaver(e.target.checked)} /> Экономия
              трафика
            </label>
            <details>
              <summary>Не интересно · {excluded().length}</summary>
              {excluded().map((t) => (
                <button key={t.id} onClick={() => exclude(t)}>
                  Вернуть · {t.artist} — {t.title}
                </button>
              ))}
            </details>
          </div>
          <General
            readTags={readTags}
            changeTags={setReadTags}
            volume={volume}
            setVolume={(v) => {
              setVolume(v)
              setMuted(false)
            }}
            clear={clear}
            flush={flushArt}
            transfer={transfer}
            pick={() => {
              setPanel(null)
              void pick()
            }}
            hotkeys={hotkeys}
            keys={setHotkeys}
            notifications={notifications}
            notify={setNotifications}
          />
        </Settings>
      )}
      {panel === 'sound' && (
        <SoundPanel
          youtubeRate={current?.viaYT ? now.actualRate || 1 : undefined}
          online={online}
          s={sound}
          change={setSound}
          setPanel={setPanel}
          failed={pitchError}
        />
      )}
      <dialog ref={dialog} onCancel={() => setModal(null)}>
        <div className="heading">
          <h2>{rename ? 'Название плейлиста' : modal === 'new' ? 'Новый плейлист' : 'В плейлист'}</h2>
          <button className="icon" title="Закрыть" onClick={() => setModal(null)}>
            <X size={20} />
          </button>
        </div>
        {modal && modal !== 'new' && (
          <div className="choices">
            {lists.map((l) => (
              <button
                key={l.id}
                className="nav"
                onClick={() =>
                  setLists((prev) =>
                    prev.map((p) => (p.id === l.id ? { ...p, tracks: toggle(p.tracks, modal) } : p)),
                  )
                }
              >
                <ListMusic />
                <span>{l.name}</span>
                {l.tracks.some((t) => t.id === modal.id) && <Check size={18} />}
              </button>
            ))}
          </div>
        )}
        <form
          className="create"
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
        >
          <input
            autoFocus
            aria-label="Название плейлиста"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название плейлиста"
            maxLength={60}
          />
          <button className="cta" disabled={!name.trim()}>
            {rename ? 'Сохранить' : 'Создать'}
          </button>
        </form>
      </dialog>
    </div>
  )
}
