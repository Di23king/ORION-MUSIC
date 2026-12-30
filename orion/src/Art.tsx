import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Music2 } from 'lucide-react'
import { upgrade, cachedArt, repair } from './releaseArt'
import { profilePhoto } from './profile'
import type { Artist } from './discovery'
import { safeCover, type Track } from './music'
import { pool, byId, save } from './artCache'
function ArtImage({ url, missing }: { url?: string; missing?: () => void }) {
  const [failed, setFailed] = useState('')
  if (!url) return null
  const fallback = url.replace(/1200x1200bb/, '600x600bb').replace('-t500x500.', '-large.')
  if (failed === fallback) return null
  const src = failed === url ? fallback : url
  return (
    <img
      key={src}
      alt=""
      decoding="async"
      loading="lazy"
      src={src}
      onLoad={(e) => e.currentTarget.classList.add('loaded')}
      onError={() => {
        setFailed(src)
        if (src === fallback) missing?.()
      }}
    />
  )
}
export const Cover = memo(function Cover({
  track,
}: {
  track: Pick<Track, 'title' | 'cover' | 'lookup'> & { id?: string | number; official?: boolean }
}) {
  const id = track.lookup?.albumId || (typeof track.id === 'number' ? track.id : undefined)
  const base =
    upgrade(track.lookup?.cover) ||
    upgrade(!track.lookup || track.official || !track.cover?.includes('sndcdn.com') ? track.cover : undefined)
  const [failed, fail] = useState('')
  const [replacement, set] = useState<{ id: number; url?: string }>()
  const url = (replacement?.id === id ? replacement?.url : undefined) || cachedArt(id) || base
  useEffect(() => {
    if (!id || !window.orion || (url && failed !== url)) return
    const controller = new AbortController()
    const timer = setTimeout(
      () =>
        repair(id, track.lookup, failed, controller.signal)
          .then((result) => {
            if (!controller.signal.aborted && result) set({ id, url: result })
          })
          .catch(() => {}),
      450,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [id, failed, url, track.lookup])
  const hue = 182 + (((track.title.charCodeAt(0) || 0) * 13 + track.title.length * 23) % 156)
  return (
    <span
      className="cover"
      style={{
        background: 'linear-gradient(142deg,hsl(' + hue + ' 66% 57%), hsl(' + (hue + 42) + ' 41% 20%))',
      }}
    >
      <Music2 size={19} />
      <ArtImage key={url} missing={() => fail(url || '')} url={url} />
    </span>
  )
})
export const Portrait = memo(function Portrait({ artist }: { artist: Artist }) {
  const id = String(artist.id)
  const [stamp] = useState(Date.now)
  const get = useCallback(
    (id: string) => {
      const verified = byId.get('verified-id:' + id)
      const preferred = byId.get(id)
      if (preferred?.photo?.source?.startsWith('https://commons.wikimedia.org/') && preferred.until > stamp)
        return preferred
      return verified && verified.until > stamp ? verified : preferred
    },
    [stamp],
  )
  const [photo, set] = useState(get(id)?.photo)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const abort = new AbortController()
    const refresh = () => set(get(id)?.photo)
    refresh()
    window.addEventListener('orion-photo-ready', refresh)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        if ((get(id)?.until ?? 0) > Date.now() || !window.orion) return
        pool
          .request(
            id,
            1,
            abort.signal,
            async () =>
              (await window.orion!.portrait(artist.id, artist.name)) ||
              (await profilePhoto(artist.id, artist.name, abort.signal)),
          )
          .then((p) => {
            save(id, { photo: p, until: Date.now() + (p ? 86400000 : 120000) })
            window.dispatchEvent(new Event('orion-photo-ready'))
          })
          .catch(() => {})
      },
      { rootMargin: '100px' },
    )
    observer.observe(ref.current!)
    return () => {
      abort.abort()
      observer.disconnect()
      window.removeEventListener('orion-photo-ready', refresh)
    }
  }, [id, artist.name, artist.id, get])
  return (
    <span
      ref={ref}
      className="portrait"
      title={photo?.credit}
      style={{ '--h': (artist.id % 240) + 60 } as React.CSSProperties}
    >
      {artist.name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join('')
        .toUpperCase()}
      <ArtImage key={id} url={safeCover(photo?.url)?.replace('-large.', '-t500x500.')} />
      {photo && <span className="credit">{photo.credit}</span>}
    </span>
  )
})
