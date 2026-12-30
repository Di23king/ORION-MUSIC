const fs = require('node:fs/promises')
const path = require('node:path')
const { embedUrl, clearResults } = require('./cloud.cjs')

// Only retain host names and transport results. URLs can contain signed media links.
const sites = {
  license: 'Лицензия SC',
  search: 'Поиск SC',
  widget: 'Плеер SC',
  bootstrap: 'Запуск SC',
  track: 'Данные трека',
  audio: 'Аудио',
  cover: 'Обложки',
  catalog: 'Каталог',
  chart: 'Чарт',
}
function category(host, resourceType, path = '') {
  if (host === 'license.media-streaming.soundcloud.cloud') return 'license'
  if (host === 'soundcloud.com' || host === 'api.soundcloud.com') return 'search'
  if (/^i\d+\.sndcdn\.com$/.test(host)) return 'cover'
  if (host === 'dwt.soundcloud.com') return 'bootstrap'
  if (host === 'api-widget.soundcloud.com') return 'track'
  if (host === 'w.soundcloud.com' || (host === 'widget.sndcdn.com' && resourceType === 'script'))
    return 'widget'
  if (
    /(^|\.)media-streaming\.soundcloud\.cloud$/.test(host) ||
    /^(?:cf-)?(?:media|hls|preview|a[0-9]+)(?:-[a-z0-9-]+)?\.sndcdn\.com$/.test(host) ||
    (resourceType === 'media' && /\.(sndcdn\.com|soundcloud\.cloud)$/.test(host))
  )
    return 'audio'
  if (host === 'itunes.apple.com') return 'catalog'
  if (host === 'rss.applemarketingtools.com') return 'chart'
}
function validate(p) {
  if (p?.mode === 'system') return { mode: 'system' }
  if (!['http', 'socks5'].includes(p?.mode) || !Number.isInteger(p.port) || p.port < 1 || p.port > 65535)
    throw Error('Некорректный адрес прокси')
  return { mode: p.mode, port: p.port }
}
function rules(p) {
  const { mode, port } = validate(p)
  if (mode === 'system') return { mode }
  return { mode: 'fixed_servers', proxyRules: mode + '://127.0.0.1:' + port }
}
async function installConnection(session, data, ipcMain, guard) {
  const settings = path.join(data, 'orion-network.json')
  let prefs = { mode: 'system' }
  try {
    const saved = validate(JSON.parse(await fs.readFile(settings, 'utf8')))
    if (saved.mode !== 'system') await session.setProxy(rules(saved))
    prefs = saved
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('[ORION] Используются системные настройки сети')
  }
  const last = new Map(),
    pending = new Map()
  const snapshot = () => ({
    prefs,
    sites: Object.entries(sites).map(([id, name]) => ({ id, name, ...last.get(id) })),
  })
  function update(id, host, code) {
    const old = last.get(id)
    last.set(id, {
      host,
      code,
      successes: (old?.successes || 0) + Number(code === 'OK'),
      error: code === '…' ? old?.error : code === 'OK' ? undefined : code,
    })
  }
  const filter = { urls: ['https://*/*'] }
  const web = session.webRequest
  web.onBeforeRequest(filter, (d, done) => {
    const host = new URL(d.url).hostname
    const id = category(host, d.resourceType, new URL(d.url).pathname)
    if (id) {
      pending.set(d.id, { id, host })
      if (!last.has(id)) update(id, host, '…')
    }
    done({})
  })
  const finish = (d) => {
    let entry = pending.get(d.id)
    // A request cancelled before it starts can still report a transport error.
    if (!entry && d.url) {
      const host = new URL(d.url).hostname
      const id = category(host, d.resourceType)
      if (id) entry = { id, host }
    }
    pending.delete(d.id)
    if (!entry) return
    const { id, host } = entry
    if (d.error === 'net::ERR_ABORTED') {
      if (last.get(id)?.code === '…' && ![...pending.values()].some((e) => e.id === id)) last.delete(id)
      return
    }
    const error = d.error && (d.error.match(/ERR_[A-Z0-9_]+/)?.[0] || 'Сбой сети')
    update(id, host, error || (d.statusCode >= 400 ? 'HTTP ' + d.statusCode : 'OK'))
  }
  // onCompleted can include the string "net::OK" in the error field.
  web.onCompleted(filter, (d) =>
    finish({ id: d.id, statusCode: d.statusCode, url: d.url, resourceType: d.resourceType }),
  )
  web.onErrorOccurred(filter, finish)
  let busy = false
  async function check(url, parse) {
    const host = new URL(url).hostname
    const id = category(host)
    const signal = AbortSignal.timeout(10000)
    try {
      const r = await session.fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
      const body = await r.text()
      if (!r.ok) update(id, host, 'HTTP ' + r.status)
      else if (!body) update(id, host, 'Пустой ответ')
      else if (parse && !parse(body)) update(id, host, 'Формат ответа')
      else update(id, host, 'OK')
    } catch (e) {
      update(id, host, signal.aborted ? 'Тайм-аут' : e.message.match(/ERR_[A-Z0-9_]+/)?.[0] || 'Сбой ответа')
    }
  }
  ipcMain.handle('network:status', (e) => {
    guard(e)
    return snapshot()
  })
  ipcMain.handle('network:copy', (e, info) => {
    guard(e)
    const result = snapshot()
    const lines = result.sites.map((s) => [s.name, s.host, s.code || '—'].filter(Boolean).join(' · '))
    require('electron').clipboard.writeText(
      ['ORION MUSIC 1.0 · ' + result.prefs.mode, ...diagnosis(info), ...lines].join('\n'),
    )
  })
  ipcMain.handle('network:check', async (e) => {
    guard(e)
    if (busy) throw Error('Идёт проверка')
    busy = true
    try {
      await Promise.all([
        check(embedUrl('https://soundcloud.com/osamason/habits'), (body) => !!JSON.parse(body).html),
        check('https://w.soundcloud.com/player/api.js', (body) => body.includes('Widget')),
      ])
      return snapshot()
    } finally {
      busy = false
    }
  })
  ipcMain.handle('network:apply', async (e, input) => {
    guard(e)
    const choice = validate(input)
    if (busy) throw Error('Идёт проверка')
    busy = true
    try {
      await fs.writeFile(settings + '.tmp', JSON.stringify(choice), 'utf8')
      await session.setProxy(rules(choice))
      await session.closeAllConnections()
      await fs.rename(settings + '.tmp', settings)
      prefs = choice
      pending.clear()
      clearResults()
      last.clear()
      return snapshot()
    } catch (error) {
      await session.setProxy(rules(prefs))
      throw error
    } finally {
      busy = false
    }
  })
}
// The clipboard receives only validated counters and fixed messages, never search terms.
function diagnosis(info) {
  const count = (v) => (Number.isSafeInteger(v) && v >= 0 && v <= 9999 ? v : 0)
  const phases = new Map(
    Object.entries({
      idle: 'Попыток запуска не было',
      search: 'Идёт подбор',
      empty: 'Пустая выдача',
      unavailable: 'Нет полных записей для встроенного плеера',
      mismatch: 'Нет уверенного совпадения',
      offline: 'Не удалось получить или разобрать выдачу',
      widget: 'Открытие плеера',
      audio: 'Ожидание звука',
      playback: 'Воспроизведение началось',
      failed: 'Не удалось воспроизвести',
      cancelled: 'Запуск отменён',
    }),
  )
  const lines = ['Запуск · ' + (phases.get(info?.phase) || 'Нет данных')]
  if (!info) return lines
  if (Array.isArray(info.engines))
    lines.push(
      'Источники · ' +
        info.engines
          .filter((k) => ['SoundCloud'].includes(k))
          .slice(0, 3)
          .join(' → '),
    )
  if (info.times)
    lines.push(
      'Время, мс · ' +
        ['source', 'widget', 'audio', 'total']
          .map(
            (k) =>
              k + ' ' + (Number.isSafeInteger(info.times[k]) && info.times[k] >= 0 ? info.times[k] : '—'),
          )
          .join(' · '),
    )
  if (info.prior === true) lines.push('Выдача предыдущего подбора')
  if (Array.isArray(info.pages))
    for (const [i, s] of info.pages.slice(0, 4).entries()) {
      lines.push(
        'Выдача ' +
          (i + 1) +
          ' · всего ' +
          count(s?.total) +
          ' · допущено ' +
          count(s?.available) +
          ' · запрет потока ' +
          count(s?.blocked) +
          ' · фрагменты ' +
          count(s?.preview) +
          ' · запрет встраивания ' +
          count(s?.embedding) +
          ' · приватные ' +
          count(s?.private) +
          ' · неполные данные ' +
          count(s?.incomplete),
      )
    }
  lines.push('Совпадения · ' + count(info.candidates) + ' · попытки открыть плеер ' + count(info.attempts))
  return lines
}
module.exports = { installConnection, category, validate, rules, diagnosis }
