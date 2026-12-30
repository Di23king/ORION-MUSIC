const { BrowserWindow } = require('electron')
const { setTimeout: delay } = require('node:timers/promises')
// Only read the public playlist's visible metadata. No user-provided code runs here.
function readPage() {
  const get = (el, key) =>
    el
      .querySelector('[data-testid="' + key + '"]')
      ?.innerText?.replace(/\s+/g, ' ')
      .trim() || ''
  const area = document.querySelector('[data-testid="MusicPlaylistPage_Tracks"]')
  if (!area) return null
  const items = [...area.querySelectorAll('[data-testid="MusicTrackRow"]')]
  const more = [...area.querySelectorAll('button,a,span,div')]
    .reverse()
    .find((x) => /^(Показать все|Show all)$/i.test(x.innerText?.trim()))
  if (more) more.click()
  else items.at(-1)?.scrollIntoView()
  const rows = items
    .slice(0, 10001)
    .map((el) => ({
      title: get(el, 'MusicTrackRow_Title'),
      artist: get(el, 'MusicTrackRow_Authors'),
      duration: get(el, 'MusicTrackRow_Duration'),
    }))
  const subtitle = get(document, 'MusicPlaylist_Header_Subtitle')
  return JSON.stringify({
    name: get(document, 'MusicPlaylistPage_Title'),
    rows,
    total: Number(subtitle.match(/(\d+)\s*(?:трек|песн|аудиозапис|tracks?)/i)?.[1]) || 0,
    more: !!more,
  })
}
module.exports = async function vkPlaylist(id, signal) {
  if (typeof id !== 'string' || !/^-?\d{1,15}_\d{1,15}(?:_[a-zA-Z0-9-]{1,100})?$/.test(id))
    throw Error('Неверный ID VK')
  signal.throwIfAborted()
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    webPreferences: {
      partition: 'orion-public-vk',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const wc = win.webContents
  const url = 'https://vk.ru/music/playlist/' + id
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.session.setPermissionRequestHandler((_wc, _perm, done) => done(false))
  wc.session.setPermissionCheckHandler(() => false)
  wc.setAudioMuted(true)
  wc.on('will-navigate', (e) => e.preventDefault())
  const stop = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const timer = setTimeout(stop, 90000)
  signal.addEventListener('abort', stop)
  try {
    await win.loadURL(url)
    let best,
      stable = 0
    for (let i = 0; i < 110; i++) {
      await delay(700, undefined, { signal })
      if (wc.getURL().split(/[?#]/)[0] !== url) break
      const raw = await wc.executeJavaScriptInIsolatedWorld(999, [
        { code: '(' + readPage.toString() + ')()' },
      ])
      if (!raw) {
        if (i > 20) break
        continue
      }
      const data = JSON.parse(raw)
      if (data.rows.length > 10000) throw Error('Больше 10 000 треков. Раздели плейлист.')
      if (!data.rows.length) continue
      if (!best || data.rows.length > best.rows.length) {
        best = data
        stable = 0
      } else stable++
      if (!data.more && data.total && data.rows.length === data.total) return data
      if (stable >= 8) break
    }
    if (best) return best
    throw Error('VK не показал треки. Проверь публичный доступ или выбери CSV/JSON.')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    stop()
  }
}
