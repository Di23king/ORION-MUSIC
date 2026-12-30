import { useEffect, useRef, useState } from 'react'
import { parseList, fetchList } from './importList'
import { inspectAhead } from './sources'
import { reserve } from './reserve'
import type { Playlist, Track } from './music'
export function ImportDialog({
  initial,
  close,
  save,
}: {
  initial?: Playlist
  close: () => void
  save: (list: Playlist) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const job = useRef<AbortController | null>(null)
  const [url, setUrl] = useState('')
  const [list, set] = useState(initial)
  const [notice, noticeVK] = useState('')
  const [busy, run] = useState(false)
  const [status, say] = useState('')
  const [count, update] = useState(0)
  const [total, max] = useState(0)
  const [cap, more] = useState(40)
  useEffect(() => {
    ref.current?.showModal()
    return () => job.current?.abort()
  }, [])
  async function start(file?: File) {
    if (job.current) return
    const c = (job.current = new AbortController())
    const signal = c.signal
    run(true)
    say('Читаем плейлист…')
    update(0)
    max(0)
    try {
      if (file && file.size > 20000000) throw Error('Раздели файл на части до 20 МБ')
      const data =
        list ||
        (file
          ? parseList(await file.text(), file.name.replace(/\.[^.]+$/, ''))
          : await fetchList(url, signal, (n) => say('Загружено · ' + n)))
      signal.throwIfAborted()
      const next = {
        id: initial?.id || crypto.randomUUID(),
        name: data.name,
        tracks: data.tracks.map((t) => ({ ...t })),
      }
      if ('vkNotice' in data) noticeVK(String(data.vkNotice))
      set(next)
      const missing = next.tracks.filter((t) => !t.matched).reverse()
      max(missing.length)
      let done = 0
      say('Сверяем источники…')
      async function worker() {
        while (missing.length && !signal.aborted) {
          const t = missing.pop() as Track
          const found = t.youtubeId || t.cloud || t.local || (await inspectAhead(t, signal))
          const video = !found ? (await reserve(t, signal, 3))?.video : undefined
          if (signal.aborted) return
          if (video) t.youtubeId = video
          t.matched = !!(found || video)
          done++
          if (done % 10 === 0 || !missing.length) update(done)
        }
      }
      await Promise.all([worker(), worker()])
      signal.throwIfAborted()
      set({ ...next })
      say(
        'Проверка завершена. Доступность звука уточняется при запуске.' +
          ('skipped' in data ? ' Пропущено строк и повторов · ' + data.skipped : ''),
      )
    } catch (err) {
      if (!signal.aborted) say(err instanceof Error ? err.message : 'Ошибка чтения файла')
    } finally {
      if (job.current === c) {
        job.current = null
        run(false)
      }
    }
  }
  const found = list?.tracks.filter((t) => t.matched).length || 0
  return (
    <dialog className="panel importer" ref={ref} onCancel={close}>
      <h2>Импорт плейлиста</h2>
      {!list && (
        <>
          <p>
            Вставь код виджета VK или публичную ссылку VK, SoundCloud, YouTube или YouTube Music. Для YouTube
            нужен ключ API.
          </p>
          <input
            placeholder="https://… или VK.Widgets.Playlist(…)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy}
          />
          <button className="cta" disabled={busy || !url.trim()} onClick={() => void start()}>
            Загрузить плейлист
          </button>
          <p>
            VK Музыка, Яндекс Музыка, Spotify и другие сервисы — CSV или JSON. Укажи исполнителя и название,
            по возможности длительность.
          </p>
          <input
            type="file"
            accept=".csv,.json"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void start(f)
              e.target.value = ''
            }}
          />
        </>
      )}
      {list && (
        <>
          {notice && <p>{notice}</p>}
          <h3>
            {list.name} · {list.tracks.length}
          </h3>
          <p>
            Найдены кандидаты · {found}　
            {busy
              ? 'Проверено ' + count + ' из ' + total
              : 'Без совпадений · ' + (list.tracks.length - found)}
          </p>
          {busy && <progress value={count} max={total || 1} />}
          <div className="importRows">
            {list.tracks.slice(0, cap).map((t) => (
              <p key={t.id}>
                {t.matched ? '✓' : busy ? '…' : '—'} {t.artist} · {t.title}
              </p>
            ))}
            {cap < list.tracks.length && <button onClick={() => more(cap + 100)}>Показать ещё</button>}
          </div>
        </>
      )}
      <p role="status">{status}</p>
      <div className="actions">
        {busy && list && !initial && list.tracks.length > 5 && (
          <button
            className="cta"
            onClick={() => {
              job.current?.abort()
              save({ ...list, tracks: list.tracks.map((t) => ({ ...t, matched: t.matched ?? false })) })
            }}
          >
            Сохранить без ожидания
          </button>
        )}
        {list && !busy && (
          <>
            <button className="cta" onClick={() => save(list)}>
              {initial ? 'Обновить' : 'Создать плейлист'}
            </button>
            {found < list.tracks.length && <button onClick={() => void start()}>Повторить поиск</button>}
          </>
        )}
        <button
          onClick={() => {
            job.current?.abort()
            close()
          }}
        >
          {busy ? 'Отменить' : 'Закрыть'}
        </button>
      </div>
    </dialog>
  )
}
