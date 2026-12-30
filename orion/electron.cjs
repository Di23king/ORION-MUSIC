const { app, BrowserWindow, dialog, ipcMain, protocol, session } = require('electron')
const { createReadStream } = require('node:fs')
const fs = require('node:fs/promises')
const { Readable } = require('node:stream')
const { randomUUID } = require('node:crypto')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const { getChart } = require('./chart.cjs')
const { getCatalog } = require('./catalog.cjs')
const { searchCloud, requestPage } = require('./cloud.cjs')
const { installEmbed } = require('./embed.cjs')
const index = path.join(__dirname, 'dist', 'index.html')
const mime = new Map(
  Object.entries({
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.opus': 'audio/ogg',
  }),
)
const extension = (name) => path.extname(name).toLowerCase()
let win, store
let files = new Map()

protocol.registerSchemesAsPrivileged([
  { scheme: 'orion-player', privileges: { standard: true, secure: true } },
  {
    scheme: 'orion-track',
    privileges: { standard: true, secure: true, stream: true, corsEnabled: true },
  },
])

// Only files selected in the native dialog are accessible by their opaque IDs.
async function stream(request) {
  const url = new URL(request.url)
  const name = files.get(url.pathname.slice(1))
  if (url.host === 'art' && request.method === 'GET')
    return require('./local.cjs').artwork(url.pathname.slice(1), name)
  if (url.host !== 'library' || !name || !mime.has(extension(name)))
    return new Response(null, { status: 404 })
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  try {
    const { size } = await fs.stat(name)
    const range = request.headers.get('range')
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range)
    let start = 0,
      end = size - 1
    if (match) {
      if (!match[1]) start = Math.max(0, size - Number(match[2]))
      else {
        start = Number(match[1])
        if (match[2]) end = Math.min(end, Number(match[2]))
      }
    }
    if (start > end || (range && !match))
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
    const headers = {
      'Content-Type': mime.get(extension(name)),
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'no-store',
    }
    if (match) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(name, { start, end }))
    return new Response(body, { status: match ? 206 : 200, headers })
  } catch {
    return new Response(null, { status: 404 })
  }
}

function describe([id, file]) {
  const name = path.parse(file).name
  const parts = name.split(/\s+[-–—]\s+/)
  const artist = parts.length > 1 ? parts.shift() : 'На компьютере'
  return { id, title: parts.join(' — '), artist, local: true, duration: 0 }
}
function guard(event) {
  if (
    event.senderFrame !== win.webContents.mainFrame ||
    event.senderFrame.url !== pathToFileURL(index).href
  ) {
    throw Error('Unexpected origin')
  }
}
function warmup() {
  const net = session.defaultSession
  for (const host of [
    'www.youtube.com',
    'www.googleapis.com',
    'w.soundcloud.com',
    'widget.sndcdn.com',
    'api-widget.soundcloud.com',
    'dwt.soundcloud.com',
    'soundcloud.com',
    'i1.sndcdn.com',
    'itunes.apple.com',
    'license.media-streaming.soundcloud.cloud',
    'playback.media-streaming.soundcloud.cloud',
  ]) {
    net.preconnect({ url: 'https://' + host, numSockets: host === 'w.soundcloud.com' ? 2 : 1 })
  }
  net
    .fetch('https://w.soundcloud.com/player/api.js', { signal: AbortSignal.timeout(15000) })
    .then((r) => r.arrayBuffer())
    .catch(() => {})
}
async function start() {
  const { components } = require('electron')
  const cdm = components.whenReady().catch(() => null)

  store = path.join(app.getPath('userData'), 'tracks-v1.json')
  try {
    files = new Map(JSON.parse(await fs.readFile(store, 'utf8')))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  protocol.handle('orion-track', stream)
  ipcMain.handle('auth:request', async (event, requestPath, options = {}) => {
    guard(event)
    const profile = requestPath === '/api/auth/me'
    if (!profile && requestPath !== '/api/auth/register' && requestPath !== '/api/auth/login')
      throw Error('Недопустимый запрос аккаунта')
    const response = await require('electron').net.fetch(
      'https://orion-music-api.orion-music-di23king.workers.dev' + requestPath,
      {
        method: profile ? 'GET' : 'POST',
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(15000),
        headers: profile
          ? { authorization: 'Bearer ' + options.authorization }
          : { 'content-type': 'application/json' },
        body: profile ? undefined : options.body,
      },
    )
    return { status: response.status, data: await response.json().catch(() => ({})) }
  })
  ipcMain.handle('music:metadata', async (event, kind, value, id) => {
    guard(event)
    const controller = new AbortController()
    if (id) requests.set(id, controller)
    try {
      return await getCatalog(kind, value, controller.signal)
    } catch {
      return controller.signal.aborted ? [] : null
    } finally {
      requests.delete(id)
    }
  })
  ipcMain.handle('music:portrait', (event, id, name) => {
    guard(event)
    return require('./portraits.cjs').portrait(id, name)
  })
  ipcMain.handle('music:albumsChart', (event) => {
    guard(event)
    return require('./chart.cjs')
      .getAlbums()
      .catch(() => null)
  })
  ipcMain.handle('music:chart', (event) => {
    guard(event)
    return getChart().catch(() => null)
  })
  await require('./connection.cjs').installConnection(
    session.defaultSession,
    app.getPath('userData'),
    ipcMain,
    guard,
  )
  for (const name of ['identity', 'lyrics', 'recording', 'albumLink', 'releaseArt', 'releaseSet']) {
    ipcMain.handle('provider:' + name, async (event, args) => {
      guard(event)
      try {
        return await require('./providers.cjs')[name](args)
      } catch {
        return null
      }
    })
  }
  const youtubeApi = require('./youtube-api.cjs')
  await youtubeApi.loadSelections(path.join(app.getPath('userData'), 'youtube-selections-v3.json'))
  const jobs = new Map(),
    selections = new Map()
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/embed/*'] },
    (details, done) => {
      details.requestHeaders.Referer = 'https://io.orionmusic.desktop/'
      done({ requestHeaders: details.requestHeaders })
    },
  )
  ipcMain.on('youtube:cancel', (event, id) => {
    guard(event)
    jobs.get(id)?.abort()
  })
  ipcMain.handle('vk:list', async (event, id, request) => {
    guard(event)
    const controller = new AbortController()
    jobs.set(request, controller)
    const cancel = () => controller.abort()
    event.sender.once('destroyed', cancel)
    try {
      return await require('./vk.cjs')(id, controller.signal)
    } finally {
      event.sender.removeListener('destroyed', cancel)
      jobs.delete(request)
    }
  })
  ipcMain.handle('youtube:list', async (event, id, page, request) => {
    guard(event)
    const key = process.env.ORION_YOUTUBE_API_KEY?.trim()
    if (!key || !/^[-\w]{8,120}$/.test(id) || typeof page !== 'string' || page.length > 500)
      throw Error('Для ссылок YouTube нужен ORION_YOUTUBE_API_KEY. Можно выбрать CSV или JSON.')
    const controller = new AbortController()
    jobs.set(request, controller)
    const get = async (type, params) => {
      const response = await require('electron').net.fetch(
        'https://www.googleapis.com/youtube/v3/' +
          type +
          '?' +
          new URLSearchParams({ part: 'snippet', ...params }),
        {
          redirect: 'error',
          credentials: 'omit',
          headers: { 'X-Goog-Api-Key': key },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        },
      )
      if (!response.ok)
        throw Error('YouTube HTTP ' + response.status + '. Проверь публичность плейлиста и квоту API.')
      return response.json()
    }
    try {
      const name = page ? '' : (await get('playlists', { id })).items?.[0]?.snippet?.title
      const result = await get('playlistItems', { playlistId: id, pageToken: page, maxResults: '50' })
      return {
        name,
        next: result.nextPageToken || '',
        rows: result.items
          .map((x) => x.snippet)
          .filter((s) => s?.videoOwnerChannelTitle && youtubeApi.validId(s.resourceId?.videoId))
          .map((s) => ({
            artist: s.videoOwnerChannelTitle.replace(/ - Topic$/i, ''),
            title: s.title,
            youtubeId: s.resourceId.videoId,
          })),
      }
    } finally {
      jobs.delete(request)
    }
  })
  ipcMain.handle('youtube:find', async (event, query, duration, id, preferred) => {
    guard(event)
    if (typeof query !== 'string' || !query.trim() || query.length > 300 || typeof id !== 'string') return {}
    const controller = new AbortController()
    jobs.set(id, controller)
    try {
      const cached = youtubeApi.remembered(query)
      const video = youtubeApi.validId(preferred)
        ? preferred
        : cached ||
          youtubeApi.eligible(
            await youtubeApi.search(query, undefined, controller.signal),
            duration,
            query,
          )[0]?.id
      if (!video || controller.signal.aborted) return {}
      if (selections.size > 300) selections.delete(selections.keys().next().value)
      selections.set(query, video)
      return { video, remembered: video === cached }
    } catch (error) {
      return { error: error.message }
    } finally {
      jobs.delete(id)
    }
  })
  ipcMain.on('youtube:played', (event, query, id) => {
    guard(event)
    if (!id || selections.get(query) !== id) return
    youtubeApi.remember(query, id)
    void youtubeApi.saveSelections().catch(() => {})
  })
  installEmbed()
  const requests = new Map()
  ipcMain.on('music:cancel', (event, id) => {
    guard(event)
    requests.get(id)?.abort()
  })
  ipcMain.handle('music:searchPage', async (event, q, general, id, link) => {
    guard(event)
    const controller = new AbortController()
    if (id) requests.set(id, controller)
    try {
      return await requestPage(q, general === true, controller.signal, link)
    } catch {
      return null
    } finally {
      requests.delete(id)
    }
  })
  ipcMain.handle('music:sounds', async (event, q) => {
    guard(event)
    return searchCloud(q)
  })
  ipcMain.handle('tracks:tags', async (event, ids) => {
    guard(event)
    if (!Array.isArray(ids) || ids.length > 24) return []
    const items = []
    for (const id of ids) {
      const name = files.get(id)
      if (name) items.push(await require('./local.cjs').enrich(describe([id, name]), name))
    }
    return items
  })
  ipcMain.handle('tracks:list', (event) => {
    guard(event)
    return Array.from(files, describe)
  })
  ipcMain.handle('tracks:pick', async (event) => {
    guard(event)
    const result = await dialog.showOpenDialog(win, {
      title: 'Добавить музыку',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Аудио', extensions: Array.from(mime.keys(), (ext) => ext.slice(1)) }],
    })
    if (result.canceled) return []
    const next = new Map(files)
    const ids = new Map(Array.from(next, ([id, file]) => [file, id]))
    const selected = []
    for (const file of result.filePaths) {
      if (!mime.has(extension(file))) continue
      const id = ids.get(file) || randomUUID()
      ids.set(file, id)
      next.set(id, file)
      selected.push(describe([id, file]))
    }
    await fs.writeFile(store + '.tmp', JSON.stringify([...next]), 'utf8')
    await fs.rename(store + '.tmp', store)
    files = next
    return selected
  })
  warmup()
  await cdm
  win = new BrowserWindow({
    title: 'ORION MUSIC',
    width: 1240,
    height: 804,
    ...require('./windows.cjs').windowOptions(),
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#101014',
    autoHideMenuBar: true,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  require('./windows.cjs').installWindows(win, guard)

  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return

    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      event.preventDefault()

      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools()
      } else {
        win.webContents.openDevTools({ mode: 'detach' })
      }
    }
  })

  win.webContents.on('destroyed', () => {
    for (const task of requests.values()) task.abort()
  })
  await win.loadFile(index)
}
if (process.platform === 'win32' && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.show()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error(error)
      dialog.showErrorBox('ORION MUSIC', error.message)
      app.quit()
    })
}
