import { useEffect, useState } from 'react'
import { lastAttempt, sampleTracks } from './lookup'
import { Copy, RefreshCw, Play } from 'lucide-react'
import type { Network, Connection, Track } from './music'

const modes = { system: 'Системные настройки', http: 'HTTP', socks5: 'SOCKS5' }
export function NetworkSettings({
  stage,
  issue,
  test,
}: {
  stage?: string
  issue?: string
  test: (t: Track) => void
}) {
  const info = lastAttempt()
  const [net, setNet] = useState<Network>()
  const [mode, setMode] = useState<Connection['mode']>('system')
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    const read = async (first = false) => {
      try {
        const data = await window.orion!.network()
        if (!active) return
        setNet(data)
        if (first) {
          setMode(data.prefs.mode)
          setPort(String(data.prefs.port ?? ''))
        }
      } catch {
        if (active) setMessage('Не удалось получить состояние сети.')
      }
    }
    void read(true)
    const timer = window.setInterval(() => void read(), 1200)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])
  const license = net?.sites.find((s) => s.id === 'license')
  const valid = mode === 'system' || (/^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) <= 65535)
  const changed = net && (net.prefs.mode !== mode || (mode !== 'system' && net.prefs.port !== Number(port)))
  const run = async (apply = false) => {
    setBusy(true)
    setMessage('')
    try {
      if (apply) setNet(await window.orion!.connection({ mode, port: Number(port) }))
      const data = await window.orion!.checkNetwork()
      setNet(data)
      const ok = data.sites.filter((x) => ['search', 'widget'].includes(x.id)).every((x) => x.code === 'OK')
      setMessage(
        ok
          ? 'Публичные ссылки и скрипт плеера доступны. Запусти трек для проверки звука.'
          : 'Проверка не прошла. Код ошибки указан в таблице.',
      )
    } catch {
      setMessage('Не удалось проверить подключение. Повтори попытку.')
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    if (!net) return
    try {
      await window.orion!.copyNetwork(lastAttempt())
      setMessage('Отчёт скопирован.')
    } catch {
      setMessage('Скопируй строки из таблицы вручную.')
    }
  }
  return (
    <div className="network-settings sound-scroll">
      <div className="net-top">
        <strong>Последние запросы</strong>
        <button className="try-version" disabled={!net || busy} onClick={copy}>
          <Copy size={14} />
          Скопировать отчёт
        </button>
      </div>
      {info.times && (
        <div className="lookup-stats">
          <b>
            Последний запуск · {info.cache} · попыток {info.attempts}
          </b>
          <span>
            Поиск {info.times.source} мс · Виджет {info.times.widget} мс · Звук {info.times.audio} мс
          </span>
          <span>
            {info.phase === 'playback' ? 'До продвижения позиции' : 'Прошло'} {info.times.total} мс
          </span>
          {info.checks?.map((check, i) => (
            <span key={i}>{check}</span>
          ))}
          {info.reason && <span>{info.reason}</span>}
          {license?.code && !['OK', '…'].includes(license.code) && (
            <span>
              Последний запрос лицензии не прошёл · {license.code}. Проверь подключение и доступ к записи.
            </span>
          )}
        </div>
      )}
      {info.pages.length > 0 && (
        <div className="lookup-stats">
          <b>{info.prior ? 'Предыдущий подбор' : 'Подбор трека'}</b>
          {info.pages.map((s, i) => (
            <span key={i}>
              Запрос {i + 1} · доступно {s.available} из {s.total}
              {s.blocked > 0 ? ' · поток запрещён для ' + s.blocked : ''}
              {s.embedding ? ' · без встраивания ' + s.embedding : ''}
              {s.private ? ' · приватные ' + s.private : ''}
              {s.preview ? ' · фрагменты ' + s.preview : ''}
              {s.incomplete ? ' · неполные данные ' + s.incomplete : ''}
            </span>
          ))}
        </div>
      )}
      <div className="direct-play">
        <strong>Прямой запуск SoundCloud</strong>
        <small>Нажми на трек, чтобы проверить звук без поиска. Он заменит текущую очередь.</small>
        <div>
          {sampleTracks.map((t) => (
            <button
              key={t.id}
              title={t.artist + ' — ' + t.title}
              disabled={busy}
              onClick={() => test({ ...t, direct: true })}
            >
              <Play size={12} fill="currentColor" />
              {t.title}
            </button>
          ))}
        </div>
      </div>
      <div className="net-info">
        {net?.sites.map((s) => (
          <div key={s.id}>
            <b>{s.name}</b>
            <span>{s.host || (s.id === 'audio' ? 'После запуска трека' : 'Нет запросов')}</span>
            <strong data-state={s.code === 'OK' ? 'ok' : s.code && s.code !== '…' ? 'error' : ''}>
              {s.code === 'OK' ? 'Есть связь' : s.code || '—'}
            </strong>
          </div>
        ))}
      </div>
      <div className="net-top">
        <button className="net-check" disabled={!net || busy} onClick={() => run()}>
          <RefreshCw size={14} className={busy ? 'spin' : ''} />
          {busy ? 'Проверяем…' : 'Проверить SoundCloud'}
        </button>
        <small role="status">
          {message ||
            issue ||
            stage ||
            'Проверим публичную ссылку и загрузку плеера. Для проверки аудио запусти трек.'}
        </small>
      </div>
      <details className="net-proxy">
        <summary>Прокси для ORION</summary>
        <div className="net-top">
          <select
            aria-label="Режим подключения"
            disabled={!net || busy}
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as Connection['mode'])
              setMessage('')
            }}
          >
            {Object.entries(modes).map(([v, title]) => (
              <option key={v} value={v}>
                {title}
              </option>
            ))}
          </select>
          {mode !== 'system' && (
            <label>
              127.0.0.1{' '}
              <input
                value={port}
                aria-label="Порт"
                placeholder="Порт"
                inputMode="numeric"
                maxLength={5}
                disabled={busy}
                onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}
          <button className="net-apply" disabled={!changed || !valid || busy} onClick={() => run(true)}>
            Применить
          </button>
        </div>
        <small>
          {mode === 'system'
            ? 'По умолчанию ORION использует настройки сети системы. Если на ПК уже работает локальный прокси, здесь можно указать его порт.'
            : 'Укажи порт своего локального прокси от 1 до 65535. Смена подключения может прервать онлайн-трек. Настройки Windows останутся прежними.'}
        </small>
      </details>
    </div>
  )
}
