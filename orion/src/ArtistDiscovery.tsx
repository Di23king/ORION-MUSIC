import { useEffect, useMemo, useRef, useState } from 'react'
import { LoaderCircle, Play, X } from 'lucide-react'
import { type Song, match, normalize } from './discovery'
import { isAlternate, time, unique, type Track, provider } from './music'
import { searchSources, mixResults, mode, pick as pickTrack } from './sources'
import { recordingQuery } from './ranking'
import { Cover } from './Art'
import './discovery.css'
import { publicLink } from './sources'

type CatalogState = { error: boolean; loading: boolean; refresh: () => void }
export function Status({ state, empty }: { state: CatalogState; empty: boolean }) {
  if (state.loading) return <div role="status" className="skeleton" aria-label="Загрузка" />
  if (state.error)
    return (
      <div className="pending">
        Каталог не ответил.<button onClick={state.refresh}>Повторить</button>
      </div>
    )
  if (empty) return <p className="pending">В этом разделе пока нет записей.</p>
  return null
}
export function Options({
  initialHits,
  song,
  close,
  play,
  available,
  hide,
}: {
  initialHits?: Track[]
  song: Song
  close: () => void
  play: (t: Track, q: Track[]) => void
  available: Track[]
  hide: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [cloudHits, setCloudHits] = useState<Track[]>(() =>
    mixResults(recordingQuery(song), initialHits || [], mode()),
  )
  const [busy, setBusy] = useState(!initialHits?.length)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(!hide)
  const [attempt, retry] = useState(0)
  const [url, setUrl] = useState('')
  const [direct, setDirect] = useState('')
  const text = direct || recordingQuery(song)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  useEffect(() => {
    if (!direct && initialHits?.length) return
    const controller = new AbortController()
    const active = () => !controller.signal.aborted
    const finish = () => {
      if (active()) setBusy(false)
    }
    void searchSources(
      text,
      mode(),
      (ts) => {
        if (active()) setCloudHits(ts)
      },
      controller.signal,
      song,
    )
      .catch(() => {
        if (active()) setFailed(true)
      })
      .finally(finish)
    return () => controller.abort()
  }, [text, attempt, initialHits?.length, direct, song])
  const exact = useMemo(() => match(song, available), [song, available])
  const best = pickTrack(song, cloudHits, mode())
  const words = normalize(song.title.split(' (')[0]).split(' ').filter(Boolean)
  const relevant = (t: Track) => words.every((w) => (' ' + normalize(t.title) + ' ').includes(' ' + w + ' '))
  const rows = unique([
    ...(exact ? [exact] : []),
    ...(best ? [best] : []),
    ...cloudHits.filter(relevant),
    ...cloudHits.filter((t) => direct && !relevant(t)),
  ])
    .filter((t) => showAll || t.local || !isAlternate(t))
    .slice(0, 16)
  return (
    <dialog ref={ref} className="sources" onCancel={close}>
      <div className="source-head">
        <Cover track={song} />
        <div className="track">
          <b>{song.title}</b>
          <small>
            {song.artist}
            {song.duration ? ' · ' + time(song.duration) : ''}
          </small>
        </div>
        <button className="icon" title="Закрыть" onClick={close}>
          <X size={19} />
        </button>
      </div>
      <div className="matches-title" style={{ marginTop: 18 }}>
        <h3>Выбери запись</h3>
        <button aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Скрыть ремиксы' : 'Показать ремиксы'}
        </button>
      </div>
      <form
        className="create"
        onSubmit={(e) => {
          e.preventDefault()
          const link = publicLink(url)
          if (!link || busy) return
          setBusy(true)
          setCloudHits([])
          setFailed(false)
          setDirect(link)
          if (link === direct) retry((x) => x + 1)
        }}
      >
        <input
          aria-label="Ссылка SoundCloud"
          placeholder="https://soundcloud.com/артист/трек"
          value={url}
          onChange={(e) => setUrl(e.target.value.trim())}
        />
        <button className="cta" disabled={busy || !publicLink(url)}>
          Проверить
        </button>
      </form>
      {busy && (
        <div className="pending">
          <LoaderCircle className="spin" size={17} />
          Ищем записи…
        </div>
      )}
      {!!initialHits?.length && (
        <p className="source-note">Проверь, подходит ли запись, или укажи публичную ссылку на трек.</p>
      )}
      {failed && <p className="source-note">Онлайн-поиск сейчас недоступен.</p>}
      {!rows.length && !busy && (
        <p className="source-note">
          {cloudHits.some(relevant) && !showAll
            ? 'Все версии скрыты фильтром. Нажми «Показать ремиксы».'
            : 'Нет доступных записей для встроенного плеера.'}
        </p>
      )}
      <div className="versions">
        {rows.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              close()
              play(t, rows)
            }}
            title={t.title}
          >
            <Play size={16} fill="currentColor" />
            <span className="track">
              <b>{t.title}</b>
              <small>
                {t.uploader || t.artist} · {provider(t)}
                {t.official ? ' · Проверенный профиль' : ''}
              </small>
            </span>
            <span>{t.duration ? time(t.duration) : '—'}</span>
          </button>
        ))}
      </div>
    </dialog>
  )
}
