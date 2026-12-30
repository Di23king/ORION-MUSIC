module.exports = async ({ js, click, wc, win, log, sleep, capture }) => {
  const epoch = Date.now()
  const starts = new Map() // Only origin and timing are logged.
  wc.session.webRequest.onBeforeRequest((d, cb) => {
    if (/soundcloud|sndcdn|youtube|ytimg|googlevideo/.test(new URL(d.url).hostname))
      starts.set(d.id, Date.now())
    cb({})
  })
  wc.session.webRequest.onCompleted((d) => {
    const host = new URL(d.url).hostname
    if (
      (process.argv.includes('ytfast') || process.argv.includes('speed')) &&
      /soundcloud|sndcdn|youtube|ytimg|googlevideo/.test(host) &&
      !['image', 'font'].includes(d.resourceType)
    )
      log(
        'net',
        Date.now() - epoch,
        host.endsWith('.googlevideo.com') ? 'googlevideo.com' : host,
        d.resourceType,
        d.fromCache,
        Date.now() - starts.get(d.id),
      )
    starts.delete(d.id)
  })
  wc.on('did-fail-load', (_, code, msg, url) => {
    if (url.includes('youtube')) log('YT load error', code, msg)
  })
  const tracks = [
    { artist: '9mice', title: 'FACE', id: 'catalog:991', cloud: '1685397327', duration: 163 },
    {
      artist: 'YouTube Developers',
      title: 'YouTube IFrame API Demo',
      id: 'import:demo',
      youtubeId: 'M7lc1UVf-VE',
      duration: 0,
      lookup: {
        artist: 'YouTube Developers',
        title: 'YouTube IFrame API Demo',
        id: 0,
        artistId: 0,
        albumId: 0,
        duration: 0,
        album: '',
      },
    },
  ]
  if (process.argv.includes('ytfast'))
    tracks.push({
      ...tracks[1],
      id: 'import:second',
      title: 'YouTube second',
      youtubeId: 'jNQXAC9IVRw',
      lookup: { ...tracks[1].lookup, title: 'YouTube second' },
    })
  await js(
    "localStorage.setItem('orion1.playlists'," +
      JSON.stringify(JSON.stringify([{ id: 'qa9', name: 'Тест', tracks }])) +
      ')',
  )
  await new Promise((r) => {
    wc.once('did-finish-load', r)
    wc.reload()
  })
  await sleep(1300)
  await click('.importLink')
  await sleep(300)
  log('dialog', await js('document.querySelector(".importer")?.open'))
  await click('.importer .actions button')
  await click('.playlists .nav')
  await sleep(450)
  const play = async (i, label) => {
    const start = Date.now()
    log('pressed', label, start - epoch)
    await js("document.querySelectorAll('main .row .select')[" + i + '].click()')
    let sized = false
    for (let j = 0; j < 480; j++) {
      await sleep(100)
      const state = await js(
        "({video:!!document.querySelector('.yt-frame'),pos:+document.querySelector('[aria-label=Позиция]')?.value,warning:document.querySelector('.warning')?.innerText,source:document.querySelector('.service')?.innerText})",
      )
      if (state.video && !sized && label === 'youtube') {
        sized = true
        for (const [w, h] of [
          [900, 680],
          [1340, 830],
        ]) {
          win.setSize(w, h)
          await sleep(400)
          log(
            'size',
            await js(
              "(()=>{const f=document.querySelector('.yt-frame')?.getBoundingClientRect();return [innerWidth,f?.width,f?.height,f?.right,document.querySelector('section').getBoundingClientRect().left]})()",
            ),
          )
          await capture('stage-' + w)
        }
      }
      if (state.warning || (wc.isCurrentlyAudible() && state.pos > 0)) {
        log(label, Date.now() - start, state, wc.isCurrentlyAudible())
        if (!state.warning) {
          await sleep(2200)
          await capture(label)
          if (state.video && label === 'youtube') {
            await click('.sound-button')
            await sleep(350)
            for (const speed of [1.5, 1]) {
              await js(
                `(()=>{const s=document.querySelector('[aria-label=Скорость]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'${speed}');s.dispatchEvent(new Event('input',{bubbles:true}))})()`,
              )
              await sleep(900)
              log(
                'rate',
                await js("document.querySelector('.alert-audio')?.innerText"),
                await js("document.querySelector('[aria-label=Питч]')?.value"),
              )
            }
            await click('.pref-bottom .cta')
            await sleep(300)
            await js(
              `(()=>{const s=document.querySelector('[aria-label=Позиция]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'30');s.dispatchEvent(new Event('input',{bubbles:true}))})()`,
            )
            await sleep(1800)
            log('seek', await js("document.querySelector('[aria-label=Позиция]').value"))
            await click('aside .nav')
            await sleep(450)
            await capture('homeYT')
            await click('.playlists .nav')
            await sleep(300)
          }
          await click('footer .play')
          await sleep(850)
          log(
            'pause',
            wc.isCurrentlyAudible(),
            await js("JSON.parse(localStorage.getItem('orion1.recent')||'[]').map(t=>t.title)"),
          )
        }
        return
      }
    }
    log('timeout', label)
  }
  await js(
    "window.addEventListener('message',e=>{if(e.origin==='orion-player://embed'&&e.data?.orionSound&&!['progress'].includes(e.data.event))console.log('yt QA',e.data.event,e.data.value)})",
  )
  wc.on('console-message', (d) => {
    if (/yt QA|youtube|iframe api/i.test(d.message)) log('embed', d.message.slice(0, 150))
  })
  if (!process.argv.includes('ytfast')) await play(0, 'cold')
  if (process.argv.includes('speed')) return
  await play(1, 'youtube')
  if (process.argv.includes('ytfast')) {
    await play(2, 'nextVideo')
    await play(1, 'returnVideo')
    await js("window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,code:'KeyL',bubbles:true}))")
    await sleep(500)
    await js(
      `(()=>{const input=document.querySelector('.verse-bar input');const d=new DataTransfer();d.items.add(new File(['[00:00.00]В орбите звука\\n[00:01.00]Город на ладони\\n[00:02.00]В окнах загорается свет\\n[00:04.00]Ночь становится ближе\\n[00:05.00]Мы остаёмся здесь\\n[00:07.00]Пока играет музыка\\n[00:09.00]В орбите звука'],'QA.lrc'));input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    )
    await sleep(600)
    await capture('lyrics')
    log('lines', await js("document.querySelectorAll('.lines button[aria-current]').length"))
    log(
      'lyrics',
      await js(
        `window.orion.lyrics({artist:'Rick Astley - Topic',title:'Never Gonna Give You Up (Official Video)',album:'',duration:213}).then(x=>[x?.length,/\\[\\d+:/.test(x)]).catch(()=>['error'])`,
      ),
    )
    return
  }
  await play(0, 'repeat')
  log(
    'stats',
    await js(
      "JSON.parse(localStorage.getItem('orion1.listens')||'[]').slice(-3).map(t=>[t.title,t.seconds,t.plays])",
    ),
  )
  await click('aside .nav')
  await sleep(450)
  await click('.hero .cta')
  await sleep(200)
  log('wave', await js("document.querySelector('.hero .cta')?.innerText"))
  await capture('wave')
  await click('.waveAction')
  await sleep(500)
  log('wave after', await js("document.querySelector('.hero .cta')?.innerText"))

  await click('.importLink')
  await sleep(300)
  await js(
    `(()=>{const input=document.querySelector('.importer input[type=file]');const d=new DataTransfer();d.items.add(new File(['Artist,Title,Duration\\n9mice,FACE,163\\n9mice,FACE,163'],'QA.csv'));input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  )
  for (let i = 0; i < 120; i++) {
    await sleep(150)
    if (await js("!!document.querySelector('.importer .actions .cta')")) break
  }
  log('csv', await js("document.querySelector('.importer')?.innerText"))
  await capture('csv')
  await click('.importer .actions .cta')
  await sleep(400)
  log('saved', await js("JSON.parse(localStorage.getItem('orion1.playlists'))[0]?.name"))
}
