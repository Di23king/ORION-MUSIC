const { app, screen, ipcMain, Menu, Tray, Notification, dialog, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const icon = path.join(__dirname, 'orion.ico')
const file = () => path.join(app.getPath('userData'), 'desktop-v1.json')
let prefs = {},
  tray
function windowOptions() {
  try {
    prefs = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}
  } catch {}
  const b = prefs.bounds
  const visible =
    b &&
    [b.x, b.y, b.width, b.height].every(Number.isFinite) &&
    screen
      .getAllDisplays()
      .some(
        ({ workArea: r }) =>
          b.x < r.x + r.width - 80 &&
          b.x + b.width > r.x + 80 &&
          b.y >= r.y - 16 &&
          b.y < r.y + r.height - 80,
      )
  return visible ? { icon, width: b.width, height: b.height, x: b.x, y: b.y } : { icon }
}
function installWindows(win, guard) {
  const persist = () => {
    prefs.bounds = win.getNormalBounds()
    prefs.maximized = win.isMaximized()
    try {
      fs.writeFileSync(file() + '.tmp', JSON.stringify(prefs))
      fs.renameSync(file() + '.tmp', file())
    } catch {}
  }
  const show = () => {
    win.show()
    if (win.isMinimized()) win.restore()
    win.focus()
  }
  if (prefs.maximized) win.maximize()
  win.on('close', persist)
  win.on('minimize', () => {
    if (!prefs.tray) return
    if (!tray) {
      tray = new Tray(icon)
      tray.setToolTip('ORION MUSIC')
      tray.on('click', show)
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Открыть ORION MUSIC', click: show },
          { label: 'Воспроизведение / пауза', click: () => win.webContents.send('desktop:toggle') },
          { label: 'Выйти', click: () => app.quit() },
        ]),
      )
    }
    win.hide()
  })
  win.on('restore', () => {
    tray?.destroy()
    tray = undefined
  })
  win.on('closed', () => {
    tray?.destroy()
    tray = undefined
  })
  ipcMain.handle('desktop:prefs', async (e, key, value) => {
    guard(e)
    if (key === 'tray' && typeof value === 'boolean') {
      prefs.tray = value
      persist()
    }
    const login = { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] }
    if (key === 'startup' && typeof value === 'boolean')
      app.setLoginItemSettings({ ...login, openAtLogin: value, name: 'OrionMusic' })
    if (key === 'cache') {
      await session.defaultSession.clearCache()
      require('./cloud.cjs').clearResults()
    }
    return {
      tray: prefs.tray === true,
      packaged: app.isPackaged,
      startup: app.getLoginItemSettings({ ...login, name: 'OrionMusic' }).openAtLogin,
      size: await session.defaultSession.getCacheSize(),
    }
  })
  ipcMain.on('desktop:notify', (e, title, body) => {
    guard(e)
    if (typeof title === 'string' && typeof body === 'string' && Notification.isSupported())
      new Notification({ title: title.slice(0, 160), body: body.slice(0, 160), icon, silent: true }).show()
  })
  ipcMain.handle('desktop:backup', async (e, text) => {
    guard(e)
    const filters = [{ name: 'ORION MUSIC', extensions: ['json'] }]
    const max = 8 * 1024 * 1024
    if (typeof text === 'string') {
      if (Buffer.byteLength(text) > max) throw Error('Размер файла')
      const result = await dialog.showSaveDialog(win, {
        title: 'Экспорт плейлистов и настроек',
        defaultPath: 'ORION-Music.json',
        filters,
      })
      if (result.canceled || !result.filePath?.toLowerCase().endsWith('.json')) return
      await fs.promises.writeFile(result.filePath, text, 'utf8')
      return true
    }
    const result = await dialog.showOpenDialog(win, {
      title: 'Импорт плейлистов и настроек',
      properties: ['openFile'],
      filters,
    })
    if (result.canceled) return
    const name = result.filePaths[0]
    if (!name.toLowerCase().endsWith('.json') || (await fs.promises.stat(name)).size > max)
      throw Error('Неверный файл')
    return fs.promises.readFile(name, 'utf8')
  })
}
module.exports = { installWindows, windowOptions }
