import { useEffect, useState, useLayoutEffect } from 'react'
import { Monitor, Moon, Sun, Eclipse } from 'lucide-react'
export const modes = [
  ['system', 'Авто', Monitor],
  ['dark', 'Тёмная', Moon],
  ['black', 'Чёрная', Eclipse],
  ['light', 'Светлая', Sun],
] as const
export const accents = [
  ['Лаванда', '#ac91ff'],
  ['Синий', '#538eff'],
  ['Голубой', '#32c3f4'],
  ['Мята', '#30d9aa'],
  ['Лайм', '#bcdf55'],
  ['Янтарь', '#ffb667'],
  ['Коралл', '#ff646f'],
  ['Розовый', '#f37abf'],
] as const
export const artStyles = [
  ['silk', 'Сияние'],
  ['orbit', 'Орбиты'],
  ['plain', 'Градиент'],
] as const
export type Look = {
  mode: (typeof modes)[number][0]
  accent: string
  artwork: (typeof artStyles)[number][0]
  compact: boolean
}
export const original: Look = { mode: 'dark', accent: accents[0][1], artwork: 'silk', compact: false }
const key = 'orion1.appearance'
function read(): Look {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      mode: modes.some(([id]) => id === saved.mode) ? saved.mode : original.mode,
      accent: /^#[0-9a-f]{6}$/i.test(saved.accent) ? saved.accent : original.accent,
      artwork: artStyles.some(([id]) => id === saved.artwork) ? saved.artwork : original.artwork,
      compact: saved.compact === true,
    }
  } catch {
    return original
  }
}
function lum(rgb: number[]) {
  return rgb.reduce((total, x, i) => {
    const n = x / 255
    return total + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  }, 0)
}
// Keep the selected hue readable even for white, black and very saturated custom colours.
function ink(hex: string, light: boolean) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  for (let i = 0; i < 32 && (light ? lum(rgb) > 0.115 : lum(rgb) < 0.405); i++) {
    for (let k = 0; k < 3; k++) rgb[k] = Math.round(rgb[k] * 0.93 + (light ? 0 : 255 * 0.07))
  }
  return 'rgb(' + rgb.join(',') + ')'
}
export function useAppearance() {
  const [look, setLook] = useState(read)
  const [systemLight, setSystemLight] = useState(() => matchMedia('(prefers-color-scheme: light)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: light)')
    const update = () => setSystemLight(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const mode = look.mode === 'system' ? (systemLight ? 'light' : 'dark') : look.mode
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = mode
    root.dataset.compact = String(look.compact)
    root.style.setProperty('--accent', look.accent)
    root.style.setProperty('--tint', ink(look.accent, mode === 'light'))
  }, [look, mode])
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(look))
    } catch {
      console.warn('Настройки оформления не сохранены.')
    }
  }, [look])
  return { look, setLook }
}
