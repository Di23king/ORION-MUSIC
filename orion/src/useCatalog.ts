import { useEffect, useState } from 'react'
import { Pool } from './requests'
import type { Metadata } from './discovery'
const empty: never[] = []
const catalogPool = new Pool<Metadata[keyof Metadata][]>(4, (id) => window.orion?.cancel?.('meta' + id))
export function useCatalog<K extends keyof Metadata>(kind: K, value?: string | number) {
  type Snapshot = { key: string; items: Metadata[K][]; error: boolean }
  const [result, set] = useState<Snapshot>()
  const key = kind + '-' + value
  const [retry, bump] = useState(0)
  useEffect(() => {
    if (!value || (typeof value === 'string' && /^https?:/.test(value))) return
    let stale = false
    const controller = new AbortController()
    const request = catalogPool.request(key, kind === 'album' ? 0 : 1, controller.signal, (id) =>
      window.orion!.metadata(kind, value, 'meta' + id),
    ) as Promise<Metadata[K][]>
    request
      .then((items) => {
        if (!stale) set({ key, items, error: false })
      })
      .catch(() => {
        if (!stale) set({ key, items: [], error: true })
      })
    return () => {
      stale = true
      controller.abort()
    }
  }, [key, kind, value, retry])
  const active = result?.key === key ? result : undefined
  return {
    items: active?.items || empty,
    error: !!active?.error,
    loading: !!value && !active && !/^https?:/.test(String(value)),
    refresh: () => bump((n) => n + 1),
  }
}
