import { useEffect, useRef, useState, useId, memo } from 'react'
import { Check, Palette, Pipette, RotateCcw, X } from 'lucide-react'

import { modes, accents, artStyles, original, type Look } from './useAppearance'
export function Preferences({
  look,
  setLook,
  close,
}: {
  look: Look
  setLook: (look: Look) => void
  close: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(look.accent)
  useEffect(() => {
    box.current?.showModal()
  }, [])
  function apply(color: string) {
    setLook({ ...look, accent: color.toLowerCase() })
    setValue(color.toLowerCase())
  }
  function applyText() {
    if (/^#?[0-9a-f]{6}$/i.test(value)) apply('#' + value.replace('#', ''))
    else setValue(look.accent)
  }
  return (
    <dialog
      ref={box}
      aria-labelledby="prefs-title"
      className="prefs"
      onCancel={close}
      onClick={(e) => {
        if (e.target === box.current) {
          const r = box.current!.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
        }
      }}
    >
      <div className="pref-title">
        <Palette size={22} />
        <h2 id="prefs-title">Оформление</h2>
        <button className="icon" title="Закрыть оформление" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="pref-body">
        <h3>Тема</h3>
        <div className="modes">
          {modes.map(([id, text, Icon]) => (
            <button
              key={id}
              aria-pressed={look.mode === id}
              title={id === 'system' ? 'Как в системе' : text}
              onClick={() => setLook({ ...look, mode: id })}
            >
              <Icon size={20} />
              {text}
            </button>
          ))}
        </div>
        <h3>Цвет акцента</h3>
        <div className="swatches">
          {accents.map(([name, color]) => (
            <button
              key={color}
              title={name}
              aria-label={name}
              aria-pressed={look.accent === color}
              style={{ background: color }}
              onClick={() => apply(color)}
            >
              {look.accent === color && <Check size={16} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <div className="custom">
          <label>
            <Pipette size={16} />
            Свой цвет
            <span style={{ background: look.accent }} />
            <input
              type="color"
              aria-label="Выбрать свой цвет"
              value={look.accent}
              onChange={(e) => apply(e.currentTarget.value)}
            />
          </label>
          <input
            aria-label="Цвет HEX"
            className="hex"
            value={value}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
            onBlur={applyText}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </div>
        <h3>Вид «Твоей волны»</h3>
        <div className="art-options">
          {artStyles.map(([id, name]) => (
            <button
              key={id}
              aria-pressed={look.artwork === id}
              onClick={() => setLook({ ...look, artwork: id })}
            >
              <div className={'sample sample-' + id} aria-hidden="true">
                <Visual kind={id} />
              </div>
              {name}
            </button>
          ))}
        </div>
        <button
          className="compact"
          role="switch"
          aria-checked={look.compact}
          onClick={() => setLook({ ...look, compact: !look.compact })}
        >
          Компактный список треков
          <span className="switch" />
        </button>
      </div>
      <div className="pref-bottom">
        <button
          className="reset"
          onClick={() => {
            setLook(original)
            setValue(original.accent)
          }}
        >
          <RotateCcw size={15} />
          Сбросить
        </button>
        <button className="cta" onClick={close}>
          Готово
        </button>
      </div>
    </dialog>
  )
}

export const Visual = memo(function Visual({ kind }: { kind: Look['artwork'] }) {
  if (kind === 'plain') return null
  return kind === 'silk' ? <Silk /> : <Orbits />
})
function Silk() {
  const id = 'silk-' + useId()
  const ref = 'url(#' + id + ')'
  const ribbon = (i: number) => {
    const t = i / 64
    return (
      'M -45 ' +
      (238 + 70 * t) +
      ' C 168 ' +
      (300 - 276 * t) +
      ' 177 ' +
      (214 - 300 * t) +
      ' 346 ' +
      (95 + 150 * t) +
      ' S 590 ' +
      (230 - 338 * t) +
      ' 777 ' +
      (-115 + 288 * t)
    )
  }
  return (
    <svg
      className="wave silk"
      fill="none"
      viewBox="0 0 720 320"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="700" y2="0">
          <stop stopColor="var(--gleam)" stopOpacity="0" />
          <stop offset=".18" stopColor="var(--edge)" />
          <stop offset=".36" stopColor="var(--gleam)" />
          <stop offset=".56" stopColor="var(--secondary)" />
          <stop offset=".72" stopColor="var(--gleam)" />
          <stop offset="1" stopColor="var(--edge)" />
        </linearGradient>
      </defs>
      {Array.from({ length: 34 }, (_, i) => (
        <path
          key={i}
          d={
            'M -20 ' +
            (210 + i * 4) +
            ' C 120 275 274 ' +
            (57 + i * 6) +
            ' 437 ' +
            (83 + i * 3) +
            ' S 610 ' +
            (230 + i * 5) +
            ' 765 ' +
            (70 + i)
          }
          stroke={ref}
          strokeWidth="1.1"
          opacity=".23"
        />
      ))}
      {Array.from({ length: 65 }, (_, i) => (
        <path
          key={i}
          d={ribbon(i)}
          stroke={ref}
          strokeWidth={i % 8 === 0 ? 1.7 : 1.16}
          opacity={0.45 + Math.cos(i * 0.098) ** 2 * 0.52}
        />
      ))}
      {Array.from({ length: 15 }, (_, i) => (
        <path
          key={i}
          d={
            'M 0 266 C 192 ' +
            (370 - i * 4) +
            ' 293 ' +
            (85 - i * 4) +
            ' 427 ' +
            (158 + i * 3) +
            ' S 679 ' +
            (368 - i * 5) +
            ' 771 ' +
            (164 - i * 10)
          }
          stroke={ref}
          strokeWidth=".95"
          opacity=".51"
        />
      ))}
      {Array.from({ length: 41 }, (_, i) => (
        <circle
          key={i}
          cx={100 + ((i * 127) % 586)}
          cy={23 + ((i * 107) % 270)}
          r={i % 7 === 0 ? 1.55 : 0.75}
          fill="var(--gleam)"
          opacity={0.38 + (i % 6) / 10}
        />
      ))}
    </svg>
  )
}
function Orbits() {
  const name = 'orbit-' + useId()
  return (
    <svg className="wave orbit" viewBox="0 0 640 310" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={name}>
          <stop stopColor="var(--edge)" />
          <stop offset=".43" stopColor="var(--gleam)" />
          <stop offset=".82" stopColor="var(--edge)" />
          <stop offset="1" stopColor="var(--secondary)" />
        </linearGradient>
      </defs>
      <g transform="translate(356,154) rotate(-23)">
        {Array.from({ length: 87 }, (_, i) => {
          const p = (i / 86) * Math.PI * 2
          return (
            <ellipse
              key={i}
              cx={127 * Math.cos(p)}
              cy={59 * Math.sin(p)}
              rx={71 + 31 * Math.cos(p * 2 + 0.8)}
              ry={107 + 31 * Math.sin(p * 2)}
              transform={
                'rotate(' + 52 * Math.sin(p + 1) + ',' + 127 * Math.cos(p) + ',' + 59 * Math.sin(p) + ')'
              }
              stroke={'url(#' + name + ')'}
              opacity={0.47 + 0.4 * Math.sin(p) ** 2}
              strokeWidth="1.15"
            />
          )
        })}
      </g>
      <ellipse
        cx="346"
        cy="154"
        rx="313"
        ry="58"
        transform="rotate(-17 346 154)"
        stroke="var(--gleam)"
        opacity=".38"
      />
    </svg>
  )
}
