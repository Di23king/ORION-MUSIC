const fs = require('node:fs')
module.exports = async ({ scenario, js, sleep, click, log, capture, wc, dir }) => {
  const save = (name, data) => fs.writeFileSync(dir + '/' + name + '.json', JSON.stringify(data, null, 2))
  const read = (name) => JSON.parse(fs.readFileSync(dir + '/' + name + '.json', 'utf8'))
  const call = (op, ...args) => js('window.orion.' + op + '(...' + JSON.stringify(args) + ')')
  const meta = (kind, id) => call('metadata', kind, id, 'audit-' + Date.now())
  if (scenario === 'sample') {
    const sample = []
    for (const name of [
      'VILLIAN',
      'OG Buda',
      'Платина',
      'Kai Angel',
      '9mice',
      'cardinparis',
      'MACAN',
      'Пошлая Молли',
      'Баста',
      'Скриптонит',
      'SALUKI',
      'PHARAOH',
      'OsamaSon',
      'Playboi Carti',
      'Che',
      'Travis Scott',
      'Billie Eilish',
      'The Weeknd',
      'Lana Del Rey',
      'Charli xcx',
      'Yeat',
      'Ken Carson',
      'Denzel Curry',
      'Joji',
      'Bladee',
      'Miyagi',
      'Eminem',
      'Adele',
    ]) {
      try {
        const matches = await meta('artist', name)
        const artist = matches.find((x) => x.name.toLowerCase() === name.toLowerCase())
        if (!artist) {
          log('missing', name, matches)
          continue
        }
        await sleep(1600)
        let songs = await meta('top', artist.id)
        const seen = new Set()
        const selected = songs
          .filter((t) => {
            const key = t.title.toLowerCase()
            if (
              !t.duration ||
              seen.has(key) ||
              sample.some((a) => a.tracks.some((b) => b.id === t.id)) ||
              !t.artist.toLowerCase().includes(name.toLowerCase())
            )
              return false
            seen.add(key)
            return true
          })
          .slice(0, 5)
        log(
          name,
          artist.id,
          songs.length,
          selected.map((x) => x.title),
        )
        if (selected.length) {
          sample.push({ artist, tracks: selected })
          save('sample', sample)
        }
        if (sample.reduce((a, b) => a + b.tracks.length, 0) >= 110) break
      } catch (err) {
        log(name, err.message)
      }
      await sleep(3900)
    }
    return
  }
  const sample = read('sample')
  if (scenario === 'probe') {
    const { net } = require('electron')
    const providers = require('../../providers.cjs')
    const info = []
    for (const { artist } of sample) {
      const id = artist.id
      const meta = await providers.artistData(id).catch((e) => ({ error: e.message }))
      const owner = await providers.identity(id).catch(() => null)
      const row = { ...artist, meta, owner }
      if (meta?.images?.length) {
        const file = decodeURIComponent(meta.images[0].split('/').pop())
        const url =
          'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=500&titles=' +
          encodeURIComponent('File:' + file)
        try {
          const r = await net.fetch(url, {
            headers: { 'Api-User-Agent': 'ORION-Music/1.1.1 (desktop music library)' },
            credentials: 'omit',
            signal: AbortSignal.timeout(10000),
          })
          row.status = r.status
          const text = await r.text()
          if (!r.ok) row.issue = text.slice(0, 200)
          else {
            const data = JSON.parse(text)
            const img = Object.values(data.query.pages)[0]?.imageinfo?.[0]
            row.author = img?.extmetadata?.Artist?.value
              ?.replace(/<[^>]*>/g, '')
              .trim()
              .slice(0, 250)
            row.license = img?.extmetadata?.LicenseShortName?.value
            row.url = img?.thumburl
          }
        } catch (e) {
          row.error = e.message
        }
      }
      info.push(row)
      log('probe', artist.name, owner, row.status, row.license, row.issue?.slice(0, 60))
      save('probe', info)
      await sleep(1300)
    }
    return
  }
  if (scenario === 'vill') {
    await putArtists()
    async function putArtists() {
      await js(
        "localStorage.setItem('orion1.artists'," + JSON.stringify(JSON.stringify([sample[0].artist])) + ')',
      )
    }
    await new Promise((resolve) => {
      wc.once('did-finish-load', resolve)
      wc.reload()
    })
    await sleep(900)
    await click('.people button')
    await sleep(19000)
    log(
      'vill page',
      await js("document.querySelector('main').innerText.slice(0,600)"),
      await js("document.querySelector('.artist-card .cta')?.disabled"),
    )
    await capture('vill-results')
    await click('.discovery .expand')
    await sleep(350)
    log('vill expanded', await js("[...document.querySelectorAll('main .row .select')].map(b=>b.title)"))
    const ids = sample.map((x) => '"' + x.artist.id + '"').join(' ')
    const query =
      'SELECT ?id ?q ?p ?mb ?sc WHERE { VALUES ?id { ' +
      ids +
      ' } ?q wdt:P2850 ?id . OPTIONAL {?q wdt:P18 ?p} OPTIONAL {?q wdt:P434 ?mb} OPTIONAL {?q wdt:P3040 ?sc} } LIMIT 100'
    const r = await require('electron').net.fetch(
      'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query),
      {
        headers: { 'Api-User-Agent': 'ORION-Music/1.1.1 (desktop music library)' },
        signal: AbortSignal.timeout(20000),
      },
    )
    log('wikidata', r.status)
    if (r.ok) save('wikidata', (await r.json()).results.bindings)
    return
  }
  if (scenario === 'inspect') {
    const report = {}
    for (const [i, handle] of [
      'villian',
      'ogbuda',
      'platina',
      'kaiangel',
      '9mice',
      'cardinparis',
      'macan',
      'poshlayamolly',
      'scriptonite',
      'saluki',
      'pharaoh',
      'osamason',
      'playboicarti',
      'che',
      'travisscott',
      'billieeilish',
      'theweeknd',
      'lanadelrey',
      'charlixcx',
      'yeat',
      'kencarson',
      'denzelcurry',
    ].entries()) {
      const result = await js(`new Promise(resolve=>{
 const f=document.createElement('iframe')
 f.src='orion-player://embed/profile.html?artist=${handle}'
 const done=rows=>{removeEventListener('message',on);f.remove();resolve(rows)}
 const on=e=>{if(e.source===f.contentWindow&&e.data.profile==='${handle}')done(e.data.rows)}
 addEventListener('message',on)
 document.getElementById('cloud-decks').append(f)
 setTimeout(()=>done([]),13000)
 })`)
      report[handle] = { artist: sample[i]?.artist, rows: result }
      log(
        'profile',
        handle,
        result.length,
        result.filter((x) => !x.restriction).length,
        result[0]?.artist,
        result[0]?.official,
        result.slice(0, 2).map((x) => x.title),
      )
      save('inspect', report)
      await sleep(1300)
    }
    return
  }
  const tracks = sample
    .flatMap((a) => a.tracks)
    .map((s) => ({
      id: 'catalog:' + s.id,
      title: s.title,
      artist: s.artist,
      duration: s.duration,
      lookup: s,
      cover: s.cover,
      genre: s.genre,
    }))
  const reload = async () => {
    const ready = new Promise((r) => wc.once('did-finish-load', r))
    wc.reload()
    await ready
    await sleep(1400)
  }
  const put = (key, data) =>
    js(
      'localStorage.setItem(' +
        JSON.stringify('orion1.' + key) +
        ',' +
        JSON.stringify(JSON.stringify(data)) +
        ')',
    )
  const state = () =>
    js(
      `({pos:+document.querySelector('input[aria-label=Позиция]')?.value||0,warning:document.querySelector('.warning')?.firstChild?.textContent,id:document.querySelector('iframe.current')?.src.split('id=').pop(),title:document.querySelector('iframe.current')?.title})`,
    )
  if (scenario === 'links') {
    const { net } = require('electron')
    const providers = require('../../providers.cjs')
    const info = []
    for (const handle of [
      'kaiangel-9mice',
      'kai-angel',
      'villian',
      'villianmusic',
      'saluki2076',
      'madk1d',
      'platinarnbklub',
      'ogbuda',
      'macan',
    ]) {
      const r = await net.fetch(require('../../cloud.cjs').embedUrl('https://soundcloud.com/' + handle), {
        credentials: 'omit',
        signal: AbortSignal.timeout(9000),
      })
      const row = r.ok ? await r.json() : {}
      log('link', handle, r.status, row.author_name, row.author_url, row.thumbnail_url)
      await sleep(1100)
    }
    for (const path of [
      'artist/d4ae5608-d7a0-46d1-b37a-f81138804b3c?inc=url-rels',
      'artist/a78be557-1019-48bc-a4ed-6da7a50841ef?inc=url-rels',
      'release/18571ca4-a2ea-4030-9e9c-ee6fa8ccb540?inc=url-rels',
    ]) {
      try {
        const r = await net.fetch('https://musicbrainz.org/ws/2/' + path + '&fmt=json', {
          credentials: 'omit',
          headers: { 'User-Agent': 'ORION-Music/1.1.1 (personal desktop library)' },
          signal: AbortSignal.timeout(16000),
        })
        const data = r.ok ? await r.json() : {}
        const links = data.relations
          ?.map((r) => r.url?.resource)
          .filter((s) => /soundcloud|music.apple.com/.test(s))
        log('MB', path, r.status, links)
        info.push({ path, links })
      } catch (e) {
        log('MB', path, e.message)
      }
      await sleep(1400)
    }
    save('links', info)
    log(
      'linked set',
      await providers
        .releaseSet({ albumId: 1836427637, artist: 'Kai Angel', album: 'damage' })
        .catch((e) => e.message),
    )
    return
  }
  if (scenario === 'covers') {
    const audit = read('audit')
    const result = []
    const api = require('../../providers.cjs')
    const kai = await api
      .releaseSet({ albumId: 1836427637, artist: 'Kai Angel', album: 'damage' })
      .catch((e) => e.message)
    log('crosslink', kai)
    for (const id of new Set(tracks.map((t) => t.lookup.albumId))) {
      const list = tracks.filter((t) => t.lookup.albumId === id)
      try {
        const songs = await meta('album', id)
        for (const t of list) {
          const s = songs.find((r) => r.id === t.lookup.id && r.albumId === id)
          const [width, height, url] = audit.find((x) => x.id === t.lookup.id).cover
          const equal =
            s?.cover && url && s.cover.split('/').slice(-2, -1)[0] === url.split('/').slice(-2, -1)[0]
          result.push({ id: t.lookup.id, album: id, width, height, equal: Boolean(equal), track: !!s })
        }
      } catch (e) {
        log('album error', id, e.message)
      }
      save('covers', result)
      await sleep(3300)
    }
    log('art total', result.length, result.filter((x) => x.equal).length)
    return
  }
  if (scenario === 'artcheck') {
    await put(
      'artists',
      sample.map((a) => a.artist),
    )
    await js("localStorage.removeItem('orion.portraits.v1')")
    await reload()
    const data = []
    for (const { artist } of sample) {
      const id = String(artist.id)
      const selector = JSON.stringify('.people button[title="' + artist.name + '"]')
      await js('document.querySelector(' + selector + ")?.scrollIntoView({block:'center'})")
      let result
      for (let i = 0; i < 100; i++) {
        await sleep(350)
        result = await js(`(()=>{
 const e=document.querySelector(${selector})
 const img=e?.querySelector('img')
 const m=new Map(JSON.parse(localStorage.getItem('orion.portraits.v1')||'[]'))
 const entry=m.get('${id}')||m.get('verified-id:${id}')
 return {loaded:img?.naturalWidth||0,credit:entry?.photo?.credit,done:!!entry,link:entry?.photo?.source,src:img?.src}
 })()`)
        if (result.loaded || (result.done && !result.credit)) break
      }
      data.push({ ...artist, ...result })
      log('art', artist.name, result.loaded, result.credit?.slice(0, 40))
      save('artcheck', data)
    }
    await js(
      `(()=>{const box=document.querySelector('.people');const clone=box.cloneNode(true);clone.style.cssText='position:fixed;inset:0;display:grid;grid-auto-flow:row;grid-template-columns:repeat(6,1fr);align-content:start;z-index:9999;background:#10121c;overflow:auto;gap:4px;padding:12px';clone.querySelectorAll('button').forEach(b=>b.style.cssText='display:flex;align-items:center;flex-direction:column;min-width:0');clone.querySelectorAll('.portrait').forEach(e=>e.style.cssText='width:106px;height:106px');clone.querySelectorAll('img').forEach(i=>i.loading='eager');document.body.append(clone)})()`,
    )
    await sleep(1800)
    await capture('artists')
    return
  }
  if (scenario === 'radio') {
    const started = Date.now()
    const stats = { started, items: [], warnings: [], silences: [], samples: 0, audible: 0, maxGap: 0 }
    log('wave start', await js("JSON.parse(localStorage.getItem('orion11.recordings')||'[]').length"))
    await click('main .hero .cta')
    let first = 0,
      quiet = 0,
      last = '',
      warning = '',
      progress = started,
      position = -1,
      lastSave = 0
    while (true) {
      await sleep(500)
      const s = await state()
      const now = Date.now()
      const audible = wc.isCurrentlyAudible()
      if (s.id && s.pos > 0 && audible) {
        if (!first) {
          first = now
          stats.first = now
        }
        if (last !== s.id) {
          stats.items.push({ id: s.id, title: s.title, at: now })
          log('wave', s.title, now - first)
          last = s.id
        }
        if (position !== s.pos) progress = now
        position = s.pos
      }
      if (s.warning && s.warning !== warning) {
        stats.warnings.push([now, s.warning])
        log('wave warning', s.warning)
      }
      warning = s.warning
      if (first) {
        stats.samples++
        if (audible) {
          stats.audible++
          if (quiet) {
            stats.silences.push([quiet, now - quiet])
            quiet = 0
          }
        } else quiet ||= now
        stats.maxGap = Math.max(stats.maxGap, now - progress)
        stats.elapsed = now - first
      }
      if (now - lastSave >= 5000 || stats.elapsed >= 1801000) {
        stats.feedback = await js(
          "JSON.parse(localStorage.getItem('orion11.feedback')||'[]').filter(x=>x[1].reason&&x[1].at>=" +
            started +
            ')',
        )
        stats.last = s
        save('radio', stats)
        lastSave = now
      }
      if (now - progress > 95000) throw Error('Остановка ' + JSON.stringify(s))
      if (stats.elapsed >= 1801000 && audible && s.pos > 0) {
        log('wave end', stats.elapsed, stats.items.length, stats.audible, stats.samples)
        break
      }
    }
    return
  }
  if (scenario === 'audit' || scenario === 'finalaudit') {
    await put('playlists', [{ id: 'qa111', name: 'Аудит', tracks }])
    await reload()
    await click('.playlists .nav')
    await sleep(600)
    for (let i = 0; i < 5; i++) {
      await click('main .expand')
      await sleep(150)
    }
    const titles = await js("[...document.querySelectorAll('main .row .select')].map(b=>b.title)")
    log('rows', titles.length, titles.slice(0, 4))
    if (tracks.some((t, i) => titles[i] !== t.title)) throw Error('Порядок треков изменился')
    await js(`(()=>{
 window.trial=[]
 addEventListener('message',e=>{
 if(e.origin!=='orion-player://embed'||!e.data.orionSound)return
 if(['ready','error','unavailable','service'].includes(e.data.event))window.trial.push([e.data.orionSound,e.data.event,e.data.value])
 })
 })()`)
    const rows = []
    for (const [i, t] of tracks.entries()) {
      await click('.warning button.icon')
      await sleep(120)
      await js("document.querySelectorAll('main .row .select')[" + i + "].scrollIntoView({block:'center'})")
      await js('window.trial=[]')
      const start = Date.now()
      await js("document.querySelectorAll('main .row .select')[" + i + '].click()')
      let result = { id: t.lookup.id, artist: t.artist, title: t.title, played: false }
      while (Date.now() - start < 80000) {
        await sleep(125)
        const s = await state()
        if (s.warning) {
          result.error = s.warning
          break
        }
        if (s.pos > 0 && s.id && wc.isCurrentlyAudible()) {
          Object.assign(result, { played: true, cloud: s.id, ms: Date.now() - start, pos: s.pos })
          await sleep(650)
          await click('main .row.now .select')
          break
        }
      }
      if (!result.error && !result.played) throw Error('Таймаут ' + JSON.stringify(await state()))
      result.elapsed = Date.now() - start
      result.cover = await js(
        "(()=>{const img=document.querySelectorAll('main .row .select')[" +
          i +
          "].closest('.row').querySelector('.cover img');return [img?.naturalWidth,img?.naturalHeight,img?.src]})()",
      )
      result.widget = await js('window.trial')
      if (result.error) {
        await click('.warning button.try-version')
        await sleep(175)
        result.diagnosis = await js("document.querySelector('.lookup-stats')?.innerText")
        await click('dialog button[title=Закрыть]')
        await sleep(90)
      }
      rows.push(result)
      save(scenario, rows)
      log(i + 1, t.title, result.error || result.ms, result.cover[0])
      if (result.played) await sleep(700)
    }
    return
  }
}
