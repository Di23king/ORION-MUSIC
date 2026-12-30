const { contextBridge, ipcRenderer } = require('electron')
const result = (promise) =>
  promise.then((data) => {
    if (data === null) throw Error('Сервис временно недоступен')
    return data
  })
contextBridge.exposeInMainWorld('orion', {\n  authRequest: (path, options) => ipcRenderer.invoke('auth:request', path, options),
  vkList: (id, request) => ipcRenderer.invoke('vk:list', id, request),
  playlistPage: (...args) => ipcRenderer.invoke('youtube:list', ...args),
  youtubeFind: (...args) => ipcRenderer.invoke('youtube:find', ...args),
  youtubeCancel: (id) => ipcRenderer.send('youtube:cancel', id),
  youtubePlayed: (q, id) => ipcRenderer.send('youtube:played', q, id),
  releaseSet: (args) => ipcRenderer.invoke('provider:releaseSet', args),
  releaseArt: (args) => ipcRenderer.invoke('provider:releaseArt', args),
  albumLink: (args) => ipcRenderer.invoke('provider:albumLink', args),
  recording: (args) => ipcRenderer.invoke('provider:recording', args),
  identity: (id) => ipcRenderer.invoke('provider:identity', id),
  lyrics: (args) => result(ipcRenderer.invoke('provider:lyrics', args)),
  desktop: (key, value) => ipcRenderer.invoke('desktop:prefs', key, value),
  notify: (title, body) => ipcRenderer.send('desktop:notify', title, body),
  backup: (text) => ipcRenderer.invoke('desktop:backup', text),
  onToggle: (fn) => {
    const handler = () => fn()
    ipcRenderer.on('desktop:toggle', handler)
    return () => ipcRenderer.removeListener('desktop:toggle', handler)
  },
  copyNetwork: (info) => ipcRenderer.invoke('network:copy', info),
  searchPage: (q, general, id, link) => result(ipcRenderer.invoke('music:searchPage', q, general, id, link)),
  cancel: (id) => ipcRenderer.send('music:cancel', id),
  network: () => ipcRenderer.invoke('network:status'),
  checkNetwork: () => ipcRenderer.invoke('network:check'),
  connection: (prefs) => ipcRenderer.invoke('network:apply', prefs),
  portrait: (id, name) => ipcRenderer.invoke('music:portrait', id, name),
  albumsChart: () => result(ipcRenderer.invoke('music:albumsChart')),
  chart: () => result(ipcRenderer.invoke('music:chart')),
  metadata: (kind, value, id) => result(ipcRenderer.invoke('music:metadata', kind, value, id)),
  sounds: (text) => ipcRenderer.invoke('music:sounds', text),
  pick: () => ipcRenderer.invoke('tracks:pick'),
  tags: (ids) => ipcRenderer.invoke('tracks:tags', ids),
  list: () => ipcRenderer.invoke('tracks:list'),
})
