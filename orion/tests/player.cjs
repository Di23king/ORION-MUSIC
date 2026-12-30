const test = require('node:test')
const assert = require('node:assert/strict')
const idle = () => new Promise(setImmediate)
const frames = new Set(),
  handlers = new Set(),
  commands = []
global.localStorage = { getItem: () => null, setItem() {} }
global.document = {
  createElement: () => ({
    contentWindow: {
      postMessage({ orionSound, action, value }) {
        commands.push([orionSound, action, value])
      },
    },
    classList: {
      add() {},
      remove() {},
      contains() {
        return false
      },
    },
    remove() {
      frames.delete(this)
    },
  }),
  getElementById: () => ({
    append(f) {
      frames.add(f)
    },
  }),
}
global.window = {
  setInterval,
  clearInterval,
  setTimeout,
  clearTimeout,
  addEventListener: (_, fn) => handlers.add(fn),
  removeEventListener: (_, fn) => handlers.delete(fn),
  orion: {
    searchPage: async () => {
      throw Error('offline')
    },
  },
}
function send(f, event, value) {
  for (const listener of [...handlers])
    listener({
      origin: 'orion-player://embed',
      source: f.contentWindow,
      data: { event, value, orionSound: f.src.split('=').pop() },
    })
}
const queue = [1, 2, 3].map((n) => ({
  id: 's' + n,
  cloud: String(n),
  artist: 'А',
  title: 'Трек ' + n,
  duration: 20,
}))
test('подготовка альбома без звука, отмена, быстрая смена, пауза, очередь, повтор', async (t) => {
  const { Player } = await import('../src/player.ts')
  let now,
    plays = 0
  const p = new Player({
    change: (n) => {
      now = n
    },
    listened: () => {},
    warn: () => {},
    history: () => plays++,
    pitchError: () => {},
  })
  t.after(() => p.dispose())
  const stop = p.prepare(queue)
  await idle()
  const old = [...frames][0]
  send(old, 'ready')
  assert.ok(!commands.some(([, cmd]) => cmd === 'play'))
  stop()
  assert.equal(frames.size, 0)
  p.prepare(queue.slice(1))
  await idle()
  const ready = [...frames][0]
  send(ready, 'ready')
  p.play(queue[1], queue)
  assert.equal([...frames][0], ready)
  p.play(queue[2], queue)
  await idle()
  send(ready, 'progress', 2)
  assert.equal(now.current.id, 's3')
  assert.equal(now.buffering, true)
  p.toggle(now, queue)
  assert.equal(now.buffering, false)
  assert.equal(frames.size, 0)
  assert.equal(plays, 0)
  p.play(queue[0], queue)
  await idle()
  const active = [...frames][0]
  send(active, 'ready')
  send(active, 'play')
  assert.equal(plays, 0)
  send(active, 'progress', 0.35)
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(plays, 1)
  assert.equal(frames.size, 2)
  p.replaceQueue(now, [queue[0], queue[2], queue[1]])
  assert.equal(frames.size, 1)
  send(active, 'progress', 19)
  p.tick()
  const fading = commands.filter(([id, action]) => id === '1' && action === 'volume').at(-1)[2]
  assert.ok(fading > 0 && fading < 0.72)
  send(active, 'end')
  await idle()
  assert.equal(now.current.id, 's3')
  const f = [...frames][0]
  send(f, 'ready')
  const quiet = commands.filter(([id, action]) => id === '3' && action === 'volume').at(-1)[2]
  assert.ok(quiet > 0 && quiet < 0.1)
  send(f, 'progress', 0.2)
  await idle()
  p.setRepeat('one')
  send(f, 'end')
  await idle()
  assert.equal(now.current.id, 's3')
  p.stop()
  assert.equal(frames.size + handlers.size, 0)
  assert.equal(now.current, null)
})
test('ошибка сети не подменяется сообщением о недоступности песни', async () => {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  const d = new CloudAudio(
    { ...queue[0], cloud: undefined },
    { status() {}, pause() {}, progress() {}, end() {}, error() {} },
  )
  await assert.rejects(d.play(), /подключение/)
  d.dispose()
})
test('длительность oEmbed должна совпадать до команды play', async () => {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  const d = new CloudAudio(
    {
      ...queue[0],
      direct: true,
      lookup: { artist: 'А', title: 'Песня', duration: 180 },
      verifyDuration: true,
    },
    { status() {}, pause() {}, progress() {}, end() {}, error() {} },
  )
  const prev = commands.length
  const failed = assert.rejects(d.play(), /Длительность/)
  await idle()
  send(d.frame, 'ready', 30)
  await failed
  assert.ok(!commands.slice(prev).some(([, cmd]) => cmd === 'play'))
  d.dispose()
})
test('SoundCloud ограничивает ожидание запуска 15 секундами', async () => {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  const original = window.setTimeout
  let deadline
  window.setTimeout = (fn, ms) => {
    if (ms === 15000) {
      deadline = fn
      return original(() => {}, 60000)
    }
    return original(fn, ms)
  }
  const d = new CloudAudio(queue[0], { status() {}, pause() {}, progress() {}, end() {}, error() {} })
  try {
    const rejected = assert.rejects(d.play(), /15 секунд/)
    assert.equal(typeof deadline, 'function')
    deadline()
    await rejected
  } finally {
    d.dispose()
    window.setTimeout = original
  }
})

test('После 15 секунд удаляется SoundCloud, запускается один резервный виджет', async (t) => {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  let deadline,
    played = 0
  window.orion.youtubeFind = async () => ({ video: 'abcdefghijk' })
  window.orion.youtubePlayed = () => played++
  window.setTimeout = (fn, ms) => {
    if (ms === 15000) deadline = fn
    return setTimeout(fn, ms)
  }
  const d = new CloudAudio(queue[0], { status() {}, pause() {}, progress() {}, end() {}, error() {} })
  t.after(() => {
    d.dispose()
    window.setTimeout = setTimeout
    delete window.orion.youtubeFind
  })
  const p = d.play()
  await idle()
  const old = d.frame
  assert.ok(old.src.includes('sound.html'))
  deadline()
  await idle()
  assert.equal(frames.size, 1)
  assert.equal(frames.has(old), false)
  assert.ok(d.frame.src.includes('youtube.html'))
  send(old, 'progress', 2)
  assert.equal(played, 0)
  send(d.frame, 'ready', 20)
  send(d.frame, 'progress', 0.3)
  await p
  assert.equal(played, 1)
  assert.equal(d.track.viaYT, true)
  d.dispose()
  assert.equal(frames.size, 0)
})
test('Отмена предварительного поиска освобождает общий запрос только после последнего клиента', async () => {
  const { reserve } = await import('../src/reserve.ts')
  let calls = 0,
    cancels = 0
  window.orion.youtubeFind = () => {
    calls++
    return new Promise(() => {})
  }
  window.orion.youtubeCancel = () => cancels++
  const a = new AbortController(),
    b = new AbortController()
  const pa = reserve(queue[1], a.signal, 2),
    pb = reserve(queue[1], b.signal, 0)
  await idle()
  assert.equal(calls, 1)
  a.abort()
  await pa
  assert.equal(cancels, 0)
  b.abort()
  await pb
  await idle()
  assert.equal(cancels, 1)
  delete window.orion.youtubeFind
})

test('YouTube по ID без ожидания SoundCloud и повторное использование одного плеера', async (t) => {
  const { CloudAudio } = await import('../src/cloudAudio.ts')
  window.orion.youtubeFind = async (q, d, id, video) => ({ video })
  window.orion.youtubePlayed = () => {}
  const create = (youtubeId) =>
    new CloudAudio(
      { ...queue[0], cloud: undefined, youtubeId },
      { status() {}, pause() {}, progress() {}, end() {}, error() {} },
    )
  const a = create('aaaaaaaaaaa'),
    b = create('bbbbbbbbbbb')
  t.after(() => {
    a.dispose()
    b.dispose()
    delete window.orion.youtubeFind
    delete window.orion.youtubePlayed
  })
  await idle()
  assert.equal(frames.size, 0)
  const p = a.play()
  await idle()
  const frame = a.frame
  assert.ok(frame.src.includes('youtube.html'))
  send(frame, 'ready', 20)
  send(frame, 'progress', 0.2)
  await p
  b.reusePlayer(a)
  a.dispose()
  const next = b.play()
  await idle()
  assert.equal(b.frame, frame)
  assert.deepEqual(commands.at(-1), ['aaaaaaaaaaa', 'cue', 'bbbbbbbbbbb'])
  send(frame, 'progress', 1)
  assert.equal(b.position, 0)
  frame.src = 'youtube.html?id=bbbbbbbbbbb'
  send(frame, 'ready', 20)
  send(frame, 'progress', 0.3)
  await next
  assert.equal(b.position, 0.3)
})

test('При недоступности прямого видео возвращаемся к SoundCloud без повторного запуска видео',async(t)=>{
  const {CloudAudio}=await import('../src/cloudAudio.ts')
  const d=new CloudAudio({...queue[0],cloud:undefined,youtubeId:'ccccccccccc'},{status(){},pause(){},progress(){},end(){},error(){}})
  t.after(()=>d.dispose())
  const p=assert.rejects(d.play(),/подключение|запись|версии/i)
  await idle()
  const old=d.frame
  assert.ok(old.src.includes('youtube.html'))
  send(old,'error',100)
  await p
  assert.equal(frames.has(old),false)
  assert.equal(d.track.viaYT,undefined)
})
