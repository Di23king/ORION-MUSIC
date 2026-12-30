module.exports = async ({ scenario, js, sleep, click, log, capture, win, wc, dir }) => {
  const wait = async (expr, ms = 20000) => {
    const start = Date.now()
    while (Date.now() - start < ms) {
      if (await js(expr)) return true
      await sleep(130)
    }
    return false
  }
  const dom = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const has = (selector, ms) => wait('!!' + dom(selector), ms)
  const input = async (selector, q) => {
    await js(
      '(()=>{const i=' +
        dom(selector) +
        ";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i," +
        JSON.stringify(q) +
        ");i.dispatchEvent(new Event('input',{bubbles:true}))})()",
    )
    await sleep(100)
  }
  const search = async (q) => {
    await input('.search input', q)
    await click('.search button')
    await sleep(300)
  }
  const map = async (selector) =>
    js('Array.from(document.querySelectorAll(' + JSON.stringify(selector) + '),e=>e.innerText)')
  const license = async () => js("window.orion.network().then(n=>n.sites.find(s=>s.id==='license'))")
  const track = async (selector, label) => {
    const before = (await license())?.successes || 0
    const start = Date.now()
    log('click', label, start)
    await click(selector)
    let audible = false,
      first = 0
    await sleep(130)
    for (let i = 0; i < 800; i++) {
      const state = await js(
        "({pos:+document.querySelector('input[aria-label=Позиция]')?.value,title:document.querySelector('footer b')?.textContent,warning:document.querySelector('.warning')?.innerText,loading:!!document.querySelector('footer .spin')})",
      )
      if (state.pos > 0 && !state.loading && !first) first = Date.now() - start
      if (first && wc.isCurrentlyAudible()) {
        audible = true
        break
      }
      if (state.warning && !state.loading) break
      await sleep(100)
    }
    const after = await license()
    log(
      'playback',
      label,
      {
        audible,
        first,
        elapsed: Date.now() - start,
        license: (after?.successes || 0) - before,
        licenseStatus: after?.code,
      },
      await js("document.querySelector('footer')?.innerText"),
      await js("document.querySelector('.warning')?.innerText"),
    )
    if (!audible) log('network', await js('window.orion.network()'))
    await sleep(1050)
  }
  if (scenario === 'albums11') {
    for (const [query, title, number] of [
      ['cardinparis love fetish', 'love: fetish', 1],
      ['Платина Король', 'Король', 2],
    ]) {
      await search(query)
      const find =
        "Array.from(document.querySelectorAll('main .tiles:not(.people) button b')).find(x=>x.textContent===" +
        JSON.stringify(title) +
        ')'
      if (!(await wait('!!' + find))) {
        log('no album', title)
        continue
      }
      await js(find + '?.click()')
      await has('main .row')
      await sleep(5500)
      log(
        'album11',
        await map('main h1'),
        (await map('main .row b')).length,
        await js("document.querySelectorAll('iframe').length"),
        wc.isCurrentlyAudible(),
      )
      await js("document.querySelectorAll('main .row .select')[" + (number - 1) + "].classList.add('qa11')")
      await track('.qa11', title)
      if (wc.isCurrentlyAudible()) {
        await sleep(4700)
        await track('footer [title=Следующий]', title + ' next')
      }
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await sleep(900)
    }
    return
  }
  if (scenario === 'final11') {
    for (const name of ['OG BUDA', 'Платина', 'Che']) {
      await search(name)
      await has('.people button')
      await js(
        "Array.from(document.querySelectorAll('.people button')).find(e=>e.querySelector('b').textContent.toLowerCase()===" +
          JSON.stringify(name.toLowerCase()) +
          ')?.click()',
      )
      await has('.artist-card')
      await sleep(3500)
      const titles = await map('main .row b')
      log('final artist', name, titles.slice(0, 6))
      if (titles.length) {
        await track('main .row .select', name)
        if (wc.isCurrentlyAudible()) await click('footer .play')
        await sleep(600)
      }
    }
    await search('Платина Король')
    await sleep(3000)
    log('release search', await map('main .tiles:not(.people) b'))
    return
  }
  if (scenario === 'profiles11') {
    log(
      'persist11',
      await js("JSON.parse(localStorage.getItem('orion11.recordings')||'[]').length"),
      wc.isCurrentlyAudible(),
    )
    for (const name of ['OG BUDA', 'Che', 'cardinparis', 'Платина']) {
      await search(name)
      await has('.people button')
      await js(
        "Array.from(document.querySelectorAll('.people button')).find(e=>e.querySelector('b').textContent.toLowerCase()===" +
          JSON.stringify(name.toLowerCase()) +
          ')?.click()',
      )
      await has('.artist-card', 4000)
      await sleep(3500)
      if (name === 'cardinparis') {
        await click('main .tabs button:nth-child(2)')
        await sleep(600)
        await js(
          "Array.from(document.querySelectorAll('main .tiles button b')).find(x=>x.textContent.toLowerCase().includes('love: fetish'))?.click()",
        )
        await sleep(2300)
      }
      log('artist11', name, await map('main h1'), (await map('main .row b')).slice(0, 12))
      const sc = 'main .row:has(.origin) .select'
      const idx = await js(
        "Array.from(document.querySelectorAll('main .row')).findIndex(e=>e.querySelector('.origin')?.textContent==='SoundCloud')",
      )
      if (idx >= 0)
        await js("document.querySelectorAll('main .row .select')[" + idx + "].classList.add('qa11')")
      if (await has(sc, 2000)) await track(idx >= 0 ? '.qa11' : sc, name)
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await sleep(700)
    }
    return
  }
  if (scenario === 'flow11') {
    const sample = () =>
      require('electron')
        .app.getAppMetrics()
        .map((m) => [m.type, m.memory.workingSetSize, m.cpu.percentCPUUsage])
    sample()
    await sleep(6500)
    log('quiet11', sample(), await js("document.querySelectorAll('iframe').length"), wc.isCurrentlyAudible())
    await search('Kai Angel 9mice LIPSTICK')
    await has('main .row .select[title=LIPSTICK]')
    const row = 'main .row:has(.select[title=LIPSTICK]) '
    await click(row + '.heart:not(.liked)')
    await click(row + '[title^=Меню]')
    await sleep(220)
    await click('.menu button:nth-child(3)')
    await sleep(200)
    if (
      await js(
        "!!document.querySelector('.choices .nav:not(.active)')&&!document.querySelector('.choices .nav svg.lucide-check')",
      )
    )
      await click('.choices .nav')
    await click('dialog[open] .heading button')
    await sleep(300)
    const stop = async () => {
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await sleep(700)
    }
    for (const [name, nav] of [
      ['favorites', 'aside .nav:nth-of-type(4)'],
      ['history', 'aside .nav:nth-of-type(5)'],
      ['playlist', '.playlists .nav'],
    ]) {
      await click(nav)
      await sleep(500)
      if (await has(row + '.select', 1200)) await track(row + '.select', name)
      else log('missing', name)
      if (name === 'favorites') {
        await click('footer [title="Во весь экран"]')
        await sleep(240)
        await click('.side-queue .tabs button:nth-child(2)')
        await sleep(6200)
        log(
          'lrclib',
          await js("document.querySelectorAll('.lines button').length"),
          await js("document.querySelectorAll('.lines p').length"),
          await map('.verse>button'),
        )
        const attach = async (text) => {
          await js(
            "(()=>{const f=document.querySelector('.verse-bar input');const d=new DataTransfer();d.items.add(new File([" +
              JSON.stringify(text) +
              "],'example.lrc'));f.files=d.files;f.dispatchEvent(new Event('change',{bubbles:true}))})()",
          )
          await sleep(400)
        }
        await attach('Строка один\nСтрока два')
        log('plain', await map('.lines p'))
        await attach('[00:00.00]Первая строка\n[00:20.00]Вторая строка')
        await click('.lines button:nth-child(2)')
        await sleep(1500)
        log(
          'line',
          await map('.lines [aria-current=true]'),
          await js("document.querySelector('input[aria-label=Позиция]').value"),
        )
        await click('[title="Свернуть плеер"]')
      }
      await stop()
    }
    await click('aside .nav')
    await sleep(1500)
    await track('main .cta', 'wave')
    await stop()
    log('record count', await js("JSON.parse(localStorage.getItem('orion11.recordings')||'[]').length"))
    await click('.appearance-button')
    await sleep(180)
    await click('.hub button:nth-child(3)')
    await sleep(270)
    await track('.direct-play button:nth-child(1)', 'direct Habits 11')
    return
  }
  if (scenario === 'experience') {
    const a = await js('window.orion.albumsChart()')
    const king = a.find((x) => x.title === 'Король' && x.artist === 'Платина')
    if (king) {
      await wait(
        "Array.from(document.querySelectorAll('main .tiles button b')).some(x=>x.textContent==='Король')",
      )
      await js(
        "Array.from(document.querySelectorAll('main .tiles button b')).find(x=>x.textContent==='Король')?.click()",
      )
      await has('main .row')
      await sleep(1400)
      log('Король', await map('main h1'), await map('main .row b'))
      await capture('king11')
      await track('main .row .select', 'Платина')
    }
    const stop = async () => {
      await js("document.querySelector('dialog[open] .icon')?.click()")
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await sleep(650)
    }
    for (const name of [
      'OG Buda',
      'Kai Angel 9mice LIPSTICK',
      'OsamaSon Habits',
      'OsamaSon Worldwide',
      'OsamaSon Addicted',
      'cardinparis love fetish',
      'Playboi Carti Magnolia',
      'Che Miley Cyrus',
      'MACAN Нас укроет ночь',
      'Adele Hello',
      'Miles Davis So What',
    ]) {
      await stop()
      await search(name)
      await has('main .row', 9000)
      await sleep(500)
      const titles = await map('main .row b')
      log('search11', name, titles.slice(0, 6))
      if (name.includes('cardinparis')) {
        await js(
          "Array.from(document.querySelectorAll('main .tiles button b')).find(x=>x.textContent.toLowerCase().includes('love: fetish'))?.click()",
        )
        await sleep(2300)
        log('love', await map('main h1'), await map('main .row b'))
      }
      const idx = titles.findIndex((t) => name.toLowerCase().endsWith(t.toLowerCase()))
      if (titles.length) {
        await js(
          "document.querySelectorAll('main .row .select')[" + Math.max(0, idx) + "]?.classList.add('qa11')",
        )
        await track('.qa11', name)
      }
    }
    log('idle11', appMetrics(), await js("document.querySelectorAll('iframe').length"))
    function appMetrics() {
      return require('electron')
        .app.getAppMetrics()
        .map((m) => [m.type, m.memory.workingSetSize, m.cpu.percentCPUUsage])
    }
    return
  }
  if (scenario === 'probe') {
    const get = async (u) => {
      try {
        const r = await wc.session.fetch(u, { signal: AbortSignal.timeout(11000) })
        return await r.json()
      } catch {
        return {}
      }
    }
    const albums = await js('window.orion.albumsChart()')
    const king = albums.find((a) => /Король/i.test(a.title))
    log('king', king)
    for (const country of ['ru', 'us']) {
      const data = await get(
        'https://itunes.apple.com/search?entity=album&country=' +
          country +
          '&term=' +
          encodeURIComponent('Платина Король'),
      )
      const id = king?.id || data.results?.[0]?.collectionId
      const rows = await get(
        'https://itunes.apple.com/lookup?entity=song&limit=200&country=' + country + '&id=' + id,
      )
      log(
        country,
        id,
        data.results?.slice(0, 3).map((a) => [a.collectionId, a.collectionName, a.artistName]),
        rows.results?.map((x) => [x.collectionId, x.trackName || x.collectionName]),
      )
    }
    return
  }
  if (scenario === 'desktop') {
    const { dialog } = require('electron')
    const file = require('node:path').join(dir, 'control-export.json')
    const read = dialog.showOpenDialog,
      write = dialog.showSaveDialog
    const press = (label) =>
      js(
        "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===" +
          JSON.stringify(label) +
          ')?.click()',
      )
    const stats = () =>
      js("JSON.parse(localStorage.getItem('orion1.playlists')||'[]').map(x=>[x.name,x.tracks.length])")
    const pref = await js('window.orion.desktop()')
    log('settings initial', pref)
    try {
      await js("window.orion.desktop('tray',true)")
      win.minimize()
      await sleep(900)
      log('tray minimized', !win.isVisible())
      win.show()
      win.restore()
      win.focus()
      await sleep(850)
      log('restored window', win.isVisible(), win.isMinimized())
      await js("window.orion.desktop('tray'," + pref.tray + ')')
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] })
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] })
      await sleep(250)
      log('ctrl-f', await js("document.activeElement===document.querySelector('.search input')"))
      await js('document.activeElement.blur()')
      await click('.sub button')
      await sleep(180)
      await input('dialog[open] input', 'Temporary QA')
      await click('dialog[open] .cta')
      await sleep(200)
      await press('Переименовать')
      await sleep(200)
      await input('dialog[open] input', 'Roundtrip QA')
      await click('dialog[open] .cta')
      await sleep(200)
      const before = await stats()
      log('rename', before)
      // Paths and confirmations are test fixtures in .qa only.
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      await js('window.confirm=()=>true;true')
      await click('.appearance-button')
      await sleep(350)
      await press('Экспорт плейлистов и настроек')
      await sleep(500)
      log('export', await map('.hub [role=status]'))
      await press('Импорт плейлистов и настроек')
      await sleep(650)
      log('import', await map('.hub [role=status]'), (await stats()).length === 2 * before.length)
      await click('.panel .pref-title .icon')
      await sleep(200)
      if (await js("document.querySelector('.playlists .nav')?.textContent.includes('Roundtrip QA')")) {
        await click('.playlists .nav')
        await sleep(140)
        await press('Удалить')
        await sleep(260)
        log('delete', (await stats()).length === 2 * before.length - 1)
      }
      await click('aside .nav')
      await sleep(3000)
      log('home', await map('main h2'))
      await capture('home-final')
    } finally {
      dialog.showOpenDialog = read
      dialog.showSaveDialog = write
      await js("window.orion.desktop('tray'," + pref.tray + ')')
    }
    return
  }
  if (scenario === 'network') {
    const { session } = require('electron')
    const net = session.defaultSession
    const saved = () => js("localStorage.getItem('orion.playbackCache.v1')")
    const stats = () => js("localStorage.getItem('orion1.listens')")
    const open = async () => {
      await click('.appearance-button')
      await sleep(175)
      await click('.hub button:nth-child(3)')
      await sleep(300)
    }
    await open()
    const before = [await saved(), await stats()]
    // Only simulate network failure. No access to request headers or data.
    let denied = 0,
      delayed = 0,
      offline = 0
    const block = () =>
      net.webRequest.onBeforeRequest({ urls: ['https://*/*'] }, (_, done) => {
        offline++
        done({ cancel: true })
      })
    try {
      net.webRequest.onBeforeRequest(
        { urls: ['https://license.media-streaming.soundcloud.cloud/*'] },
        (_, done) => {
          denied++
          done({ cancel: true })
        },
      )
      await track('.direct-play button:nth-child(3)', 'license network failure')
      log('denied', denied, 'unchanged', before[0] === (await saved()), before[1] === (await stats()))
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await open()
      net.webRequest.onBeforeRequest({ urls: ['https://w.soundcloud.com/*'] }, (_, done) => {
        delayed++
        setTimeout(() => done({}), 1200)
      })
      await track('.direct-play button:nth-child(5)', 'slow widget')
      log('delayed', delayed)
      if (!wc.isCurrentlyAudible()) return
      block()
      await input('input[aria-label=Позиция]', '95')
      await wait("!!document.querySelector('.warning')", 32000)
      log(
        'lost',
        offline,
        wc.isCurrentlyAudible(),
        await js("document.querySelector('footer')?.innerText"),
        await js("document.querySelector('.warning')?.innerText"),
      )
      net.webRequest.onBeforeRequest(null)
      if (wc.isCurrentlyAudible()) await click('footer .play')
      await open()
      await track('.direct-play button:nth-child(2)', 'network restored')
    } finally {
      net.webRequest.onBeforeRequest(null)
    }
    return
  }
  if (scenario === 'offline') {
    const { session } = require('electron')
    const net = session.defaultSession
    const saved = await js("localStorage.getItem('orion.playbackCache.v1')")
    const before = await js("localStorage.getItem('orion1.listens')")
    // Test only. Block HTTPS for this isolated profile, never change the OS or production profile.
    net.webRequest.onBeforeRequest({ urls: ['https://*/*'] }, (_details, done) => done({ cancel: true }))
    try {
      await search('Offline validation ORION')
      await sleep(2200)
      log('catalog offline', await js("document.querySelector('main').innerText.slice(0,225)"))
      await click('.appearance-button')
      await sleep(150)
      await click('.hub button:nth-child(3)')
      await sleep(200)
      await track('.direct-play button:nth-child(3)', 'offline')
      log(
        'cache unchanged',
        saved === (await js("localStorage.getItem('orion.playbackCache.v1')")),
        'stats unchanged',
        before === (await js("localStorage.getItem('orion1.listens')")),
      )
      await capture('offline-error')
      await click('aside .nav:nth-of-type(3)')
      await sleep(450)
      await track('main .row .select', 'offline-local')
      await click('footer .play')
    } finally {
      net.webRequest.onBeforeRequest(null)
    }
    return
  }
  if (scenario === 'meter') {
    await sleep(6000)
    log(
      'restart',
      await map('footer b'),
      wc.isCurrentlyAudible(),
      await js("document.querySelectorAll('.cloud-frame').length"),
    )
    await track('footer .play', 'restored after exit')
    await sleep(1900)
    await click('footer .play')
    await sleep(1300)
    await click('.appearance-button')
    await sleep(160)
    await click('.hub button:nth-child(3)')
    await sleep(300)
    await capture('diagnostics')
    await track('.direct-play button:nth-child(5)', 'LIPSTICK')
    await sleep(500)
    await click('footer .play')
    await sleep(1200)
    await search('OsamaSon')
    await has('.people button')
    await sleep(5100)
    await capture('results-fixed')
    log(
      'portrait count',
      await js("Array.from(document.querySelectorAll('.people .portrait img.loaded')).length"),
    )
    await click('.people button')
    await has('.tiles button')
    const albums = () =>
      js("Array.from(document.querySelectorAll('main .tiles button b')).map(e=>e.innerText)")
    const names = await albums()
    log('releases', names.slice(0, 4))
    if (names.length >= 2) {
      await click('main .tiles button')
      await sleep(180)
      await click('main .return')
      await has('main .tiles button')
      await click('main .tiles button:nth-child(2)')
      await has('main .row')
      await sleep(4200)
      log(
        'switched',
        await map('main h1'),
        await js("document.querySelectorAll('.cloud-frame').length"),
        wc.isCurrentlyAudible(),
      )
      await track('main .row .select', 'second album')
    }
    return
  }
  if (scenario === 'edge') {
    const counts = () => js("JSON.parse(localStorage.getItem('orion1.listens')||'[]').length")
    const open = async (n) => {
      await click('.appearance-button')
      await sleep(130)
      await click('.hub button:nth-child(3)')
      await sleep(160)
      if (n) await click('.direct-play button:nth-child(' + n + ')')
    }
    const before = await counts()
    await open(3)
    await sleep(180)
    await click('footer .play')
    await sleep(550)
    log(
      'cancelled',
      (await counts()) === before,
      !wc.isCurrentlyAudible(),
      await js("document.querySelectorAll('.cloud-frame').length"),
    )
    await open(2)
    await sleep(165)
    await open(3)
    await sleep(190)
    await open()
    await track('.direct-play button:nth-child(1)', 'rapid -> Habits')
    log('rapid result', (await counts()) - before)
    await input('input[aria-label=Позиция]', '32')
    await sleep(1550)
    log('seek', await js("document.querySelector('input[aria-label=Позиция]').value"))
    await click('footer .play')
    await sleep(1000)
    log('paused', !wc.isCurrentlyAudible())
    await track('footer .play', 'resume')
    await click('footer .play')
    await sleep(1000)
    await open()
    await track('.direct-play button:nth-child(1)', 'repeat Habits')
    await click('footer .play')
    await sleep(1000)
    await click('aside .nav:nth-of-type(3)')
    await sleep(360)
    await track('main .row .select', 'local WAV')
    await click('footer [title="Включить повтор очереди"]')
    await sleep(150)
    await click('footer [title="Повторять трек"]')
    await sleep(8200)
    log(
      'repeat one',
      wc.isCurrentlyAudible(),
      await js("document.querySelector('input[aria-label=Позиция]').value"),
      (await counts()) - before,
    )
    await click('footer .play')
    await click('footer [title="Выключить повтор"]')
    await click('aside .nav:nth-of-type(5)')
    await sleep(450)
    await capture('stats')
    await open(2)
    await sleep(125)
    log('close pending', await js("!!document.querySelector('footer .spin')"))
    return
  }
  if (scenario === 'profiles') {
    log('restored', await map('footer b'), await map('.playlists .nav'), wc.isCurrentlyAudible())
    for (const name of ['cardinparis', 'Che']) {
      await search(name)
      await has('.people button')
      log('artist hits', name, await map('.people button b'))
      await js(
        "Array.from(document.querySelectorAll('.people button')).find(e=>e.querySelector('b').textContent.toLowerCase()===" +
          JSON.stringify(name.toLowerCase()) +
          ')?.click()',
      )
      await has('.artist-card')
      await wait("document.querySelector('main').innerText.includes('Записи SoundCloud')", 15500)
      await sleep(600)
      log('artist page', name, (await js("document.querySelector('main').innerText")).slice(0, 830))
      await capture('detail-' + name)
      const idx = await js(
        "Array.from(document.querySelectorAll('main .row')).findIndex(e=>e.querySelector('.origin')?.textContent==='SoundCloud')",
      )
      if (idx >= 0) {
        await js(
          "Array.from(document.querySelectorAll('main .row'))[" +
            idx +
            "].querySelector('.select').classList.add('qa-target')",
        )
        await track('.qa-target', 'profile ' + name)
      } else if (name === 'Che') {
        await search('https://soundcloud.com/che/miley-cyrus')
        await has('main .row')
        await track('main .row .select', 'Che direct link')
      }
      if (await js("!!document.querySelector('footer .lucide-pause')")) await click('footer .play')
    }
    return
  }
  if (scenario === 'tracks') {
    for (const n of [1, 2, 3, 5, 4, 6]) {
      if (await js("!!document.querySelector('footer .lucide-pause')")) await click('footer .play')
      await click('.appearance-button')
      await sleep(160)
      await click('.hub button:nth-child(3)')
      await sleep(320)
      await track('.direct-play button:nth-child(' + n + ')', 'direct ' + n)
      await capture('playing-' + n)
    }
    return
  }
  if (scenario === 'restore') {
    await sleep(2300)
    await capture('restored')
    log(
      'restored',
      await map('footer b'),
      await map('.playlists .nav'),
      await js('document.querySelectorAll(".cloud-frame").length'),
    )
    return
  }
  if (scenario === 'album') {
    await search('OsamaSon')
    await has('.people button')
    log('matches', await map('.people button b'))
    await sleep(1500)
    await capture('results')
    await click('.people button')
    await has('.artist-card')
    await has('.tiles button')
    log('albums', await map('.tiles button b'))
    await click('.artist-card [title="Любимый исполнитель"]')
    await sleep(900)
    await capture('artist')
    await js(
      "Array.from(document.querySelectorAll('.tiles button')).find(e=>/psykotik|psykotic/i.test(e.innerText))?.click()",
    )
    await has('[title="Добавить альбом"]', 3000)
    await has('main .row')
    await click('.artist-card [title="Добавить альбом"]')
    await sleep(6500)
    log(
      'album',
      await map('main h1'),
      await map('main .row b'),
      await js("document.querySelectorAll('.cloud-frame').length"),
      wc.isCurrentlyAudible(),
    )
    await capture('album-page')
    await track('.artist-card .cta', 'first in album')
    if (!(await js('!!document.querySelector("dialog[open]")'))) {
      await sleep(5000)
      await track('footer [title=Следующий]', 'next')
      await click('footer [title="Во весь экран"]')
      await sleep(700)
      await capture('full')
      await click('.side-queue [title="Свернуть плеер"]')
    }
    return
  }
  if (scenario === 'ui') {
    await click('.sub button')
    await sleep(180)
    await input('dialog[open] input', 'ORION QA')
    await click('dialog[open] .cta')
    await sleep(180)
    await click('aside .nav')
    await sleep(4500)
    await capture('home')
    await click('.appearance-button')
    await sleep(300)
    await capture('settings')
    await click('.panel .pref-title .icon')
    await search('OsamaSon Habits')
    await has('main .row')
    await click('main .row .heart')
    await click('main .row [title^=Меню]')
    await sleep(300)
    await capture('menu')
    await click('.menu button:nth-child(3)')
    await sleep(200)
    await click('.choices .nav')
    await click('dialog[open] .heading button')
    await click('main .row [title^=Меню]')
    await sleep(150)
    await click('.menu button:nth-child(2)')
    await sleep(200)
    await click('footer [title="Очередь"]')
    await sleep(350)
    await capture('queue')
    log('ui', await map('main .row b'), await map('.playlists .nav'))
    win.setSize(860, 600)
    await sleep(700)
    await capture('small')
    win.setSize(1240, 804)
    return
  }
}
