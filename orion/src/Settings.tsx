import { useState, useEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import {
  AudioLines,
  Wifi,
  ArrowLeft,
  ChevronRight,
  ListMusic,
  Palette,
  RotateCcw,
  Settings2,
  SlidersVertical,
  X,
} from 'lucide-react'
import type { Track } from './music'
import { NetworkSettings } from './Network'
import { bands, presets, initial, tune, type Sound } from './sound'
export type Panel = 'settings' | 'sound' | 'look' | 'network' | null

function PanelFrame({
  title,
  back,
  close,
  children,
  wide = false,
}: {
  title: string
  back?: () => void
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    box.current?.showModal()
  }, [])
  return (
    <dialog
      ref={box}
      className={'panel ' + (wide ? 'wide' : '')}
      onCancel={close}
      aria-label={title}
      onClick={(e) => {
        if (e.target !== box.current) return
        const r = box.current!.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
      }}
    >
      <div className="pref-title">
        {back ? (
          <button className="icon" title="Все настройки" onClick={back}>
            <ArrowLeft size={18} />
          </button>
        ) : (
          <Settings2 size={20} />
        )}
        <h2>{title}</h2>
        <button className="icon" title="Закрыть" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Settings({
  setPanel,
  hide,
  setHide,
  children,
}: {
  children: ReactNode
  setPanel: (v: Panel) => void
  hide: boolean
  setHide: (v: boolean) => void
}) {
  return (
    <PanelFrame title="Настройки" close={() => setPanel(null)}>
      <div className="hub">
        <button onClick={() => setPanel('sound')}>
          <SlidersVertical />
          <span>
            Настройка музыки<small>Эквалайзер, скорость, питч и переходы</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button onClick={() => setPanel('look')}>
          <Palette />
          <span>
            Оформление<small>Тема, цвет и вид коллекции</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button onClick={() => setPanel('network')}>
          <Wifi />
          <span>
            Подключение<small>Проверка звука, поиска и настройки прокси</small>
          </span>
          <ChevronRight size={17} />
        </button>
        <button role="switch" aria-checked={hide} onClick={() => setHide(!hide)}>
          <ListMusic />
          <span>
            Скрыть ремиксы и биты<small>В результатах поиска</small>
          </span>
          <i className="switch" />
        </button>
        {children}
        <small>ORION MUSIC · 1.1.1</small>
      </div>
    </PanelFrame>
  )
}
export function NetworkPanel({
  setPanel,
  stage,
  issue,
  test,
}: {
  setPanel: (v: Panel) => void
  test: (t: Track) => void
  stage?: string
  issue?: string
}) {
  return (
    <PanelFrame wide title="Подключение" close={() => setPanel(null)} back={() => setPanel('settings')}>
      <NetworkSettings test={test} stage={stage} issue={issue} />
    </PanelFrame>
  )
}
const signed = (n: number) => (n > 0 ? '+' + n : String(n))
const freq = (hz: number) => (hz >= 1000 ? hz / 1000 + 'к' : String(hz))
function Range({
  label,
  display,
  value,
  set,
  min,
  max,
  step,
  reset,
  disabled,
}: {
  label: string
  display: string
  value: number
  set: (n: number) => void
  min: number
  max: number
  step: number
  reset: number
  disabled?: boolean
}) {
  return (
    <label className="mix-param">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={display}
        style={{ '--progress': (100 * (value - min)) / (max - min) + '%' } as CSSProperties}
        disabled={disabled}
        onChange={(e) => set(Number(e.currentTarget.value))}
        onDoubleClick={() => set(reset)}
      />
      <output>{display}</output>
    </label>
  )
}
export function SoundPanel({
  youtubeRate,
  online,
  s,
  change,
  setPanel,
  failed,
}: {
  youtubeRate?: number
  online: boolean
  s: Sound
  change: (v: Sound) => void
  setPanel: (v: Panel) => void
  failed: boolean
}) {
  const selected = Object.keys(presets).find((p) => presets[p].every((v, i) => s.bands[i] === v))
  function band(i: number, value: number) {
    const levels = s.bands.slice()
    levels[i] = value
    change({ ...s, eq: true, bands: levels })
  }
  return (
    <PanelFrame title="Настройка музыки" wide close={() => setPanel(null)} back={() => setPanel('settings')}>
      <div className="sound-scroll">
        <div className="fade-settings">
          <div className="fade-heading">
            <strong>Плавный переход</strong>
            <span>{s.fade ? s.fade + ' с' : 'Выкл.'}</span>
          </div>
          <Range
            label="Переход"
            display={s.fade ? s.fade + ' с' : 'Выкл.'}
            min={0}
            max={12}
            step={1}
            reset={initial.fade}
            value={s.fade}
            set={(fade) => change({ ...s, fade })}
          />
          <div className="preset-list">
            {[0, 3, 6, 9, 12].map((fade) => (
              <button key={fade} aria-pressed={s.fade === fade} onClick={() => change({ ...s, fade })}>
                {fade ? fade + ' с' : 'Выкл.'}
              </button>
            ))}
          </div>
          <p>
            Между файлами — наложение. В очереди с онлайн-музыкой один трек затихает, затем нарастает
            следующий. Загрузка может добавить паузу.
          </p>
        </div>
        {online && (
          <p className="alert-audio">
            {youtubeRate
              ? 'YouTube · сейчас ' +
                youtubeRate.toFixed(2) +
                '×. Выбирается ближайшая доступная скорость без изменения питча.'
              : 'SoundCloud · доступен плавный переход. Скорость и высота звука в виджете фиксированы.'}{' '}
            Эквалайзер и связанный питч работают для файлов с ПК.
          </p>
        )}
        {failed && !online && (
          <div className="alert-audio">Обработчик питча недоступен. Остальные настройки работают.</div>
        )}
        <div className="eq-title">
          <AudioLines size={17} />
          <strong>Эквалайзер</strong>
          <span>дБ</span>
          <button
            role="switch"
            aria-checked={s.eq}
            aria-label="Эквалайзер"
            onClick={() => change({ ...s, eq: !s.eq })}
          >
            <span className="switch" />
          </button>
        </div>
        <div className="preset-list">
          {Object.keys(presets).map((n) => (
            <button
              key={n}
              aria-pressed={s.eq && selected === n}
              onClick={() => change({ ...s, eq: true, bands: presets[n] })}
            >
              {n}
            </button>
          ))}
        </div>
        <div className={'equalizer ' + (!s.eq ? 'off' : '')}>
          {bands.map((hz, i) => (
            <label key={hz}>
              <output>{signed(s.bands[i])}</output>
              <div
                className="eq-rail"
                style={
                  {
                    '--lo': Math.min(50, ((s.bands[i] + 12) * 100) / 24) + '%',
                    '--hi': Math.max(50, ((s.bands[i] + 12) * 100) / 24) + '%',
                  } as CSSProperties
                }
              >
                <input
                  type="range"
                  aria-label={hz + ' Гц'}
                  min={-12}
                  max={12}
                  value={s.bands[i]}
                  aria-valuetext={signed(s.bands[i]) + ' дБ'}
                  step={1}
                  onDoubleClick={() => band(i, 0)}
                  onChange={(e) => band(i, Number(e.target.value))}
                />
              </div>
              <span>{freq(hz)}</span>
            </label>
          ))}
        </div>
        <div className="preset-list">
          <button
            aria-pressed={!!s.linked}
            onClick={() =>
              change(s.linked ? { ...s, linked: false } : tune({ ...s, linked: true }, 'speed', s.speed))
            }
          >
            {s.linked ? 'Связаны · как винил' : 'Связать скорость и питч'}
          </button>
        </div>
        <div className="mix-controls">
          <Range
            label="Скорость"
            display={s.speed.toFixed(2) + '×'}
            min={0.5}
            max={2}
            step={0.01}
            reset={1}
            value={s.speed}
            set={(speed) => change(tune(s, 'speed', speed))}
          />
          <Range
            label="Питч"
            display={signed(Number(s.pitch.toFixed(2))) + ' полут.'}
            min={-12}
            max={12}
            step={s.linked ? 0.01 : 1}
            reset={0}
            value={s.pitch}
            disabled={failed && !s.linked}
            set={(pitch) => change(tune(s, 'pitch', pitch))}
          />
        </div>
        <p className="mix-help">
          Двойной щелчок по ползунку сбрасывает его значение. Настройки сохраняются автоматически.
        </p>
      </div>
      <div className="pref-bottom">
        <button className="reset" onClick={() => change(initial)}>
          <RotateCcw size={15} />
          Сбросить звук
        </button>
        <button className="cta" onClick={() => setPanel(null)}>
          Готово
        </button>
      </div>
    </PanelFrame>
  )
}

export function General({
  readTags,
  changeTags,
  volume,
  setVolume,
  clear,
  flush,
  transfer,
  pick,
  hotkeys,
  keys,
  notifications,
  notify,
}: {
  readTags: boolean
  changeTags: (v: boolean) => void
  volume: number
  setVolume: (v: number) => void
  clear: () => void
  flush: () => void
  transfer: (save: boolean) => Promise<string>
  pick: () => void
  hotkeys: boolean
  keys: (v: boolean) => void
  notifications: boolean
  notify: (v: boolean) => void
}) {
  const [prefs, setPrefs] = useState<Awaited<ReturnType<NonNullable<Window['orion']>['desktop']>>>()
  const [message, setMessage] = useState('')
  function update(key?: 'tray' | 'startup' | 'cache', v?: boolean) {
    window.orion
      ?.desktop(key, v)
      .then(setPrefs)
      .catch(() => setMessage('Не удалось изменить настройку Windows.'))
  }
  useEffect(() => {
    update()
  }, [])
  function toggle(label: string, checked: boolean, set: (v: boolean) => void, note?: string) {
    return (
      <button role="switch" aria-checked={checked} onClick={() => set(!checked)}>
        <span>
          {label}
          {note && <small>{note}</small>}
        </span>
        <i className="switch" />
      </button>
    )
  }
  return (
    <>
      <Range
        label="Громкость"
        display={Math.round(volume * 100) + '%'}
        value={volume}
        min={0}
        max={1}
        step={0.01}
        reset={0.72}
        set={setVolume}
      />
      {toggle(
        'Горячие клавиши',
        hotkeys,
        keys,
        'Пробел — пауза, Ctrl + ← / → — смена песни, Ctrl + F — поиск, Ctrl + L — текст, Alt + ← / → — 10 секунд',
      )}
      {toggle('Уведомления о новой песне', notifications, notify, 'Когда окно не в фокусе')}
      {prefs && toggle('Сворачивать в трей', prefs.tray, (v) => update('tray', v))}
      {prefs && toggle('Запускать вместе с Windows', prefs.startup, (v) => update('startup', v))}
      {toggle(
        'Читать теги файлов',
        readTags,
        changeTags,
        'Исполнитель, название, жанр и встроенные обложки MP3 и FLAC',
      )}
      <button onClick={pick}>Добавить файлы с компьютера</button>
      <button onClick={() => transfer(true).then(setMessage)}>Экспорт плейлистов и настроек</button>
      <button onClick={() => transfer(false).then(setMessage)}>Импорт плейлистов и настроек</button>
      {message && <p role="status">{message}</p>}
      <button onClick={clear}>Очистить историю и статистику</button>
      {prefs && (
        <button
          onClick={() => {
            if (confirm('Очистить сетевой кэш и портреты? Библиотека и проверенные ID сохранятся.')) {
              flush()
              update('cache')
            }
          }}
        >
          Очистить кэш · {Math.round(prefs.size / 1048576)} МБ
        </button>
      )}
    </>
  )
}
