// Run with the existing Castlabs Electron executable, outside the user's profile.
if (!process.versions.electron) return
const { app, components } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const extended = [
  'finalaudit',
  'sample',
  'audit',
  'radio',
  'artcheck',
  'vill',
  'inspect',
  'probe',
  'covers',
  'links',
].includes(process.argv[2])
const stage = process.argv[2] === 'stage9'
const dir = path.resolve(__dirname, stage ? '../../.qa/stage9' : extended ? '../../.qa/111' : '../../.qa')
fs.mkdirSync(path.join(dir, 'profile'), { recursive: true })
const profileDir = path.join(
  dir,
  process.argv[2] === 'finalaudit'
    ? 'fresh'
    : process.argv[2] === 'links'
      ? 'links-test'
      : ['inspect', 'artcheck', 'vill', 'probe', 'covers', 'links'].includes(process.argv[2])
        ? 'meta'
        : 'profile',
)
fs.mkdirSync(profileDir, { recursive: true })
app.setPath('userData', profileDir)
const sleep = (n) => new Promise((r) => setTimeout(r, n))
const log = (...args) => fs.appendFileSync(path.join(dir, 'results.txt'), JSON.stringify(args) + '\n')
const scenario = process.argv[2] || 'baseline'
if (scenario === 'edge') {
  const name = path.join(dir, 'ORION — Проверка.wav')
  const samples = 44100 * 8
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + samples * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(44100, 24)
  wav.writeUInt32LE(88200, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(2400 * Math.sin((2 * Math.PI * 330 * i) / 44100), 44 + i * 2)
  fs.writeFileSync(name, wav)
  fs.writeFileSync(
    path.join(dir, 'profile', 'tracks-v1.json'),
    JSON.stringify([['ef303208-0280-40ee-bede-6a0105909c79', name]]),
  )
}
log(scenario, new Date().toISOString())
setTimeout(
  () => {
    log('timeout')
    app.exit(2)
  },
  extended ? 8000000 : 360000,
)
app.on('browser-window-created', (_, win) => {
  win.on('closed', () => log('window closed'))
  const wc = win.webContents
  let previous = ''
  const timer = setInterval(() => {
    const ids = app
      .getAppMetrics()
      .map((m) => m.pid)
      .join('\n')
    if (previous !== ids) {
      fs.writeFileSync(path.join(dir, profileDir.endsWith('meta') ? 'meta-pids.txt' : 'qa-pids.txt'), ids)
      previous = ids
    }
  }, 500)
  win.on('closed', () => clearInterval(timer))
  const js = (code) => wc.executeJavaScript(code, true)
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ')?.click()')
  const capture = async (name) =>
    fs.writeFileSync(path.join(dir, name + '.png'), (await wc.capturePage()).toPNG())
  wc.on('console-message', (details) => {
    if (/robustness|Content Security Policy|uncaught/i.test(details.message))
      log(
        'warning',
        details.frame === wc.mainFrame
          ? 'app'
          : details.sourceId?.startsWith('https:')
            ? 'provider'
            : 'frame',
        details.message.replace(/https?:[^\s'"]+/g, '[url]').slice(0, 170),
      )
  })
  wc.once('did-finish-load', async () => {
    try {
      log('loaded', components.status())
      await sleep(1200)
      await capture(scenario)
      if (scenario === 'baseline') {
        await click('.appearance-button')
        await sleep(150)
        await click('.hub button:nth-child(3)')
        await sleep(250)
        const start = Date.now()
        await click('.direct-play div:last-child button:last-child')
        for (let i = 0; i < 320; i++) {
          await sleep(150)
          const pos = await js("document.querySelector('input[aria-label=Позиция]')?.value")
          if (i % 32 === 0) log('position', pos, await js("document.querySelector('footer')?.innerText"))
          if (wc.isCurrentlyAudible() && +pos > 0) {
            log('audible', Date.now() - start, pos)
            break
          }
          if (await js("!!document.querySelector('.warning')")) break
        }
        log(
          'state',
          await js("document.querySelector('footer')?.innerText"),
          await js("document.querySelector('.warning')?.innerText"),
          await js('window.orion.network()'),
        )
      } else
        await require(stage ? './live/stage9.cjs' : extended ? './live/audit.cjs' : './live/scenarios.cjs')({
          scenario,
          js,
          sleep,
          click,
          log,
          capture,
          win,
          wc,
          dir,
        })
      win.close()
      setTimeout(() => app.quit(), 300)
    } catch (e) {
      log('failed', e.stack.slice(0, 350))
      app.exit(1)
    }
  })
})
require('../electron.cjs')
