export function parseLyrics(raw: string) {
  const offset = Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000
  const rows = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !/^\[(?:ar|al|ti|by|offset|length|re|ve):/i.test(x))
  const timed = rows.flatMap((row) => {
    const tags = [...row.matchAll(/\[(\d+):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)]
    const text = row.replace(/\[\d+:\d+(?:[.:]\d+)?\]|<\d+:\d+(?:\.\d+)?>/g, '').trim()
    return tags.map((m) => ({
      at: Math.max(0, +m[1] * 60 + +m[2] + Number('0.' + (m[3] || 0)) - offset),
      text,
    }))
  })
  return timed.length ? timed.sort((a, b) => a.at - b.at) : rows.map((text) => ({ at: -1, text }))
}
export function lineAt(rows: { at: number }[], time: number) {
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (rows[m].at <= time) lo = m + 1
    else hi = m
  }
  return rows[0]?.at >= 0 ? lo - 1 : -1
}
