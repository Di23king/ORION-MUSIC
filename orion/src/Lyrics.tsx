import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { parseLyrics, lineAt } from './lrc'
import type { Track } from './music'
import type { Now } from './player'
const local = new Map<string, string>()
export function Lyrics({
  track,
  store,
  seek,
}: {
  track: Track
  store: { subscribe: (fn: () => void) => () => void; snapshot: () => Now }
  seek: (v: number) => void
}) {
  const [manual, setManual] = useState(local.get(track.id))
  const [body, setBody] = useState<string>()
  const [error, setError] = useState('')
  const [retry, bump] = useState(0)
  const [allow, enable] = useState(!track.local)
  const [following, follow] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  const duration = Math.round(
    useSyncExternalStore(store.subscribe, () => store.snapshot().duration) || track.duration || 0,
  )
  useEffect(() => {
    if (!allow || manual) return
    if (!window.orion) return
    let active = true
    let timer: number
    const load = (again: boolean) =>
      window
        .orion!.lyrics({
          refresh: retry > 0 || again,
          artist: track.artist,
          title: track.title,
          album: (track.lookup?.album || '').replace(/ - (Single|EP)$/i, ''),
          duration,
        })
        .then((x) => {
          if (active) {
            setError('')
            setBody((old) => x || old || '')
          }
        })
        .catch(() => {
          if (!active) return
          if (!again) timer = window.setTimeout(() => load(true), 1200)
          else setError('LRCLIB не ответил.')
        })
    if (duration) load(false)
    else timer = window.setTimeout(() => load(false), 300)
    return () => {
      window.clearTimeout(timer)
      active = false
    }
  }, [track.artist, track.title, track.lookup?.album, manual, duration, retry, allow])
  const rows = useMemo(() => parseLyrics(manual || body || ''), [manual, body])
  const current = useSyncExternalStore(store.subscribe, () => lineAt(rows, store.snapshot().pos))
  useEffect(() => {
    const box = ref.current
    const el = box?.querySelector<HTMLElement>('[aria-current=true]')
    if (box && el && following)
      box.scrollTo({
        top: el.offsetTop - box.clientHeight * 0.38,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }, [current, rows, following])
  return (
    <div className="verse">
      <div className="verse-bar">
        <span>{manual ? 'Локальный файл' : allow ? 'LRCLIB' : 'На компьютере'}</span>
        {rows.length > 0 && rows[0].at >= 0 && (
          <button className="verse-follow" aria-pressed={following} onClick={() => follow(!following)}>
            {following ? 'Автопрокрутка' : 'К текущей строке'}
          </button>
        )}
        {!allow && !manual && <button onClick={() => enable(true)}>Искать в LRCLIB</button>}
        <label>
          Открыть LRC
          <input
            type="file"
            accept=".lrc,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                if (f.size > 500000) throw Error()
                const text = await f.text()
                if (!parseLyrics(text).length) throw Error()
                if (local.size >= 25) local.delete(local.keys().next().value!)
                local.set(track.id, text)
                setManual(text)
                setError('')
              } catch {
                setError('Выбери текстовый LRC или TXT до 500 КБ.')
              }
            }}
          />
        </label>
      </div>
      {error && (
        <button
          onClick={() => {
            setError('')
            bump((x) => x + 1)
          }}
        >
          {error} Повторить
        </button>
      )}
      <div className="lines" ref={ref} onWheel={() => follow(false)} onTouchMove={() => follow(false)}>
        {!rows.length && !error && (
          <div className="verse-state" role="status">
            {!allow ? (
              'Открой текст с компьютера или разреши поиск по названию.'
            ) : !window.orion ? (
              'Для поиска открой ORION через npm run desktop.'
            ) : body === undefined ? (
              <>
                <div className="verse-pulse" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                Ищем текст…
              </>
            ) : (
              <>
                Текст этой версии не найден.{' '}
                <button
                  onClick={() => {
                    setBody(undefined)
                    bump((n) => n + 1)
                  }}
                >
                  Искать ещё раз
                </button>
              </>
            )}
          </div>
        )}
        {rows.map(({ text, at }, i) =>
          at < 0 ? (
            <p key={i}>{text}</p>
          ) : (
            <button
              className={i < current ? 'past' : i === current + 1 ? 'upcoming' : ''}
              aria-current={current === i}
              key={i}
              onClick={() => {
                follow(true)
                seek(at)
              }}
            >
              {text || '•••'}
            </button>
          ),
        )}
      </div>
    </div>
  )
}
