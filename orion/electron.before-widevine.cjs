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
async function start() {
  store = path.join(app.getPath('userData'), 'tracks-v1.json')
  try {
    files = new Map(JSON.parse(await fs.readFile(store, 'utf8')))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  protocol.handle('orion-track', stream)
  ipcMain.handle('music:metadata', async (event, kind, value) => {
    guard(event)
    return getCatalog(kind, value)
  })
  ipcMain.handle('music:chart', (event) => {
    guard(event)
    return getChart()
  })
  await require('./connection.cjs').installConnection(
    session.defaultSession,
    app.getPath('userData'),
    ipcMain,
    guard,
  )
  installEmbed()
  ipcMain.handle('music:videos', (event, q) => {
    guard(event)
    return require('./video.cjs').searchVideo(q)
  })
  ipcMain.handle('music:searchPage', (event, q, general) => {
    guard(event)
    return requestPage(q, general === true)
  })
  ipcMain.handle('music:sounds', async (event, q) => {
    guard(event)
    return searchCloud(q)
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
  win = new BrowserWindow({
    title: 'ORION MUSIC',
    width: 1240,
    height: 804,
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
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  
  for (const url of [
    'https://www.youtube.com',
    'https://www.youtube-nocookie.com',
    'https://w.soundcloud.com',
    'https://api-widget.soundcloud.com',
    'https://m.soundcloud.com',
    'https://i1.sndcdn.com'
  ]) {
    try {
      session.defaultSession.preconnect({
        url,
        numSockets: 2
      })
    } catch (error) {
      console.warn('Preconnect:', url, error.message)
    }
  }

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return

    if (
      input.key === 'F12' ||
      (input.control && input.shift && input.key.toLowerCase() === 'i')
    ) {
      event.preventDefault()

      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools()
      } else {
        win.webContents.openDevTools({ mode: 'detach' })
      }
    }
  })

  // Warm up the official SoundCloud Widget API.
  void (async () => {
    const started = Date.now()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15000)

    try {
      const response = await session.defaultSession.fetch(
        'https://w.soundcloud.com/player/api.js',
        {
          signal: controller.signal,
          cache: 'default'
        }
      )

      if (!response.ok) throw Error('HTTP ' + response.status)

      await response.arrayBuffer()

      console.log(
        '[ORION] SoundCloud API warmup:',
        Date.now() - started,
        'ms'
      )
    } catch (error) {
      console.warn('[ORION] Warmup:', error.message)
    } finally {
      clearTimeout(timeout)
    }
  })()

  await win.loadFile(index)
  win.webContents.openDevTools({ mode: 'detach' })
}
if (process.platform === 'win32' && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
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
