const path = require('node:path')
const fs = require('node:fs/promises')
const { protocol, app } = require('electron')
const appId = 'io.orionmusic.desktop'
function installEmbed() {
  if (process.platform === 'win32') app.setAppUserModelId(appId)
  protocol.handle('orion-player', async (request) => {
    const u = new URL(request.url)
    if (
      u.host !== 'embed' ||
      ![
        '/warm.html',
        '/warm.js',
        '/youtube.html',
        '/youtube.js',
        '/sound.html',
        '/sound.js',
        '/profile.html',
        '/profile.js',
      ].includes(u.pathname)
    )
      return new Response(null, { status: 404 })
    const data = await fs.readFile(path.join(__dirname, 'embed', u.pathname.slice(1)))
    return new Response(data, {
      headers: {
        'Content-Type': u.pathname.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  })
}
module.exports = { installEmbed }
