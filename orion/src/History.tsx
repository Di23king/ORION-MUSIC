import { useState } from 'react'
import { log, rank } from './listens'
export function Stats({ clear }: { clear: () => void }) {
  const [days, set] = useState(7)
  const [stamp] = useState(Date.now)
  const rows = log.filter((r) => r.at >= stamp - days * 86400000)
  const seconds = Math.round(rows.reduce((n, r) => n + r.seconds, 0))
  return (
    <div className="stats">
      <div className="heading">
        <h2>Твоя статистика</h2>
        <button className="mini" onClick={clear}>
          Очистить историю
        </button>
      </div>
      <div className="tabs">
        {[7, 30, 365].map((n, i) => (
          <button key={n} aria-pressed={days === n} onClick={() => set(n)}>
            {['Неделя', 'Месяц', 'Год'][i]}
          </button>
        ))}
      </div>
      <p>
        {rows.reduce((n, r) => n + r.plays, 0)} прослушиваний · {Math.floor(seconds / 3600)} ч{' '}
        {Math.floor(seconds / 60) % 60} мин {seconds % 60} с
      </p>
      <div className="metrics">
        {(['artist', 'title', 'genre'] as const).map((field, i) => (
          <div key={field}>
            <strong>{['Исполнители', 'Песни', 'Жанры'][i]}</strong>
            {rank(rows, field).map(([v, n]) => (
              <div key={v}>
                <span title={v}>{v}</span>
                <b>{n}</b>
              </div>
            ))}
            {!rank(rows, field).length && <small>Пока нет данных</small>}
          </div>
        ))}
      </div>
    </div>
  )
}
