import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Ellipsis,
  GripVertical,
  Heart,
  ListPlus,
  LoaderCircle,
  Music2,
  ArrowDown,
  ArrowUp,
  Trash2,
  Disc3,
  UserRound,
  Layers,
  PlayCircle,
  ThumbsDown,
  Info,
} from 'lucide-react'
import { feedback, hidden } from './wave'
import { Cover } from './Art'
import { provider, time, type Track } from './music'

export type MenuItem = {
  track: Track
  rows: Track[]
  index: number
  editable?: boolean
  x: number
  y: number
}
type Props = {
  prepareTrack: (t: Track) => void
  rows: Track[]
  current?: string
  playing: boolean
  loading: boolean
  likes: Track[]
  limit?: number
  play: (t: Track, q: Track[]) => void
  pause: () => void
  like: (t: Track) => void
  menu: (item: MenuItem) => void
  reorder?: (from: number, to: number) => void
}
export function Tracks({
  prepareTrack,
  rows,
  current,
  playing,
  loading,
  likes,
  limit = 75,
  play,
  pause,
  like,
  menu,
  reorder,
}: Props) {
  const [cap, setCap] = useState(limit)
  const drag = useRef(-1)
  const hover = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(hover.current), [])
  const liked = new Set(likes.map((t) => t.id))
  function prepare(t: Track) {
    window.clearTimeout(hover.current)
    hover.current = window.setTimeout(() => prepareTrack(t), 160)
  }
  return (
    <>
      {rows.slice(0, cap).map((t, i) => {
        const active = t.id === current,
          on = liked.has(t.id)
        const open = (e: React.MouseEvent) => {
          e.preventDefault()
          menu({ x: e.clientX, y: e.clientY, track: t, index: i, rows, editable: !!reorder })
        }
        return (
          <div
            key={t.id + ':' + i}
            className={'row ' + (active ? 'now' : '')}
            onMouseEnter={() => prepare(t)}
            onFocus={() => prepare(t)}
            onBlur={() => window.clearTimeout(hover.current)}
            onMouseLeave={() => window.clearTimeout(hover.current)}
            onContextMenu={open}
            draggable={!!reorder}
            onDragStart={(e) => {
              drag.current = i
              e.dataTransfer.setData('text/plain', t.title)
            }}
            onDragOver={(e) => {
              if (reorder && drag.current >= 0) {
                e.preventDefault()
                e.currentTarget.classList.add('over')
              }
            }}
            onDragLeave={(e) => e.currentTarget.classList.remove('over')}
            onDragEnd={() => {
              drag.current = -1
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.currentTarget.classList.remove('over')
              if (drag.current >= 0) reorder?.(drag.current, i)
              drag.current = -1
            }}
          >
            {reorder && <GripVertical className="handle" size={15} />}
            <button className="select" title={t.title} onClick={() => (active ? pause() : play(t, rows))}>
              <span className="num">
                {active && loading ? (
                  <LoaderCircle className="spin" size={17} />
                ) : active && playing ? (
                  <AudioLines size={17} />
                ) : (
                  i + 1
                )}
              </span>
              <Cover track={t} />
              <span className="track">
                <b>{t.title}</b>
                <small>
                  {t.artist}
                  {t.matched === false ? ' · Без совпадения' : t.official ? ' · Проверенный профиль' : ''}
                </small>
              </span>
            </button>
            {t.lookup?.album ? (
              <span className="origin" title={t.lookup.album}>
                {t.lookup.album}
              </span>
            ) : (
              <span className="origin">{provider(t)}</span>
            )}
            <button
              className={'icon heart ' + (on ? 'liked' : '')}
              title={on ? 'Убрать из избранного' : 'В избранное'}
              onClick={() => like(t)}
            >
              <Heart size={17} fill={on ? 'currentColor' : 'none'} />
            </button>
            <span className="duration">{t.duration ? time(t.duration) : '—'}</span>
            <button className="icon" title={'Меню · ' + t.title} onClick={open}>
              <Ellipsis size={19} />
            </button>
          </div>
        )
      })}
      {rows.length > cap && (
        <button className="expand" onClick={() => setCap((n) => n + 75)}>
          Показать ещё · {rows.length - cap}
        </button>
      )}
    </>
  )
}
export function TrackMenu({
  item,
  close,
  add,
  playlist,
  artist,
  album,
  version,
  hide,
  edit,
}: {
  item: MenuItem
  close: () => void
  add: (next: boolean) => void
  playlist: () => void
  artist: () => void
  album: () => void
  hide: () => void
  version: () => void
  edit: (to: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [close])
  const t = item.track
  const action = (fn: () => void) => () => {
    close()
    fn()
  }
  return (
    <div
      className="dismiss"
      onMouseDown={close}
      onContextMenu={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div
        className="menu"
        role="menu"
        tabIndex={-1}
        ref={ref}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          top: Math.max(6, Math.min(innerHeight - 488, item.y)),
          left: Math.max(6, Math.min(innerWidth - 252, item.x)),
        }}
      >
        <button onClick={action(() => add(true))}>
          <PlayCircle />
          Играть следующим
        </button>
        <button onClick={action(() => add(false))}>
          <ListPlus />
          Добавить в очередь
        </button>
        <button onClick={action(playlist)}>
          <Music2 />В плейлист
        </button>
        <button onClick={action(artist)}>
          <UserRound />К исполнителю
        </button>
        {!!t.lookup?.albumId && (
          <button onClick={action(album)}>
            <Disc3 />К альбому
          </button>
        )}
        {!t.local && (
          <button onClick={action(version)}>
            <Layers />
            Версии SoundCloud
          </button>
        )}
        <button onClick={action(hide)}>
          <ThumbsDown />
          {hidden(t) ? 'Вернуть в волну' : 'Не интересно'}
        </button>
        {feedback(t).reason && (
          <p className="reason">
            <Info />
            {feedback(t).reason}
          </p>
        )}
        {item.editable && (
          <>
            <button disabled={!item.index} onClick={action(() => edit(item.index - 1))}>
              <ArrowUp />
              Выше
            </button>
            <button
              disabled={item.index === item.rows.length - 1}
              onClick={action(() => edit(item.index + 1))}
            >
              <ArrowDown />
              Ниже
            </button>
            <button onClick={action(() => edit(-1))}>
              <Trash2 />
              Убрать из списка
            </button>
          </>
        )}
      </div>
    </div>
  )
}
