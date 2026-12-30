import { safeCover } from './music'
import { Pool } from './requests'
export type Photo = { url: string; credit: string; source?: string }
type Entry = { until: number; photo?: Photo; verified?: boolean }
const key = 'orion.portraits.v1'
export const byId = new Map<string, Entry>()
try {
  for (const [id, value] of JSON.parse(localStorage.getItem(key) || '[]'))
    if (value.until > Date.now()) byId.set(id, value)
} catch {
  /* ignore an invalid cache */
}
export function save(id: string, value: Entry) {
  byId.set(id, value)
  if (byId.size > 240) byId.delete(byId.keys().next().value!)
  try {
    localStorage.setItem(key, JSON.stringify([...byId]))
  } catch {
    /* memory cache */
  }
}
export const pool = new Pool<Photo | undefined>(3)
export function flushArt() {
  byId.clear()
  localStorage.removeItem(key)
  window.dispatchEvent(new Event('orion-photo-ready'))
}
window.addEventListener('orion-portrait', (e) => {
  const { name, avatar, artistId } = (e as CustomEvent).detail
  if (!Number.isSafeInteger(artistId) || !artistId || !safeCover(avatar) || !avatar.includes('/avatars-'))
    return
  save('verified-id:' + artistId, {
    until: Date.now() + 86400000,
    photo: { url: avatar.replace('-large.', '-t500x500.'), credit: 'SoundCloud · ' + name },
    verified: true,
  })
  window.dispatchEvent(new Event('orion-photo-ready'))
})
