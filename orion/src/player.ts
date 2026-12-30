import { reserve } from './reserve.ts'
import { mark, wave as rankWave } from './wave.ts'
import { inspectAhead, prefetchSource, suggestions } from './sources.ts'
import { Graph, initial, type Sound } from './sound.ts'
import { source, unique, type Track } from './music.ts'
import { CloudAudio } from './cloudAudio.ts'

type Deck = {
  track: Track
  el?: HTMLAudioElement
  cloud?: CloudAudio
  input?: MediaElementAudioSourceNode
  gain?: GainNode
  closed: boolean
  waiting: boolean
  level: number
  rise?: number
  counted?: boolean
  last?: number
  clock?: number
  error?: string
}
export type Now = {
  current: Track | null
  queue: Track[]
  playing: boolean
  buffering: boolean
  pos: number
  duration: number
  alternatives?: Track[]
  stage?: string
  transition?: string
  actualRate?: number
  pendingTitle?: string
  issue?: string
}
export const empty: Now = { current: null, queue: [], playing: false, buffering: false, pos: 0, duration: 0 }
type Listener = {
  change: (n: Now) => void
  history: (t: Track) => void
  listened: (track: Track, seconds: number, first: boolean) => void
  warn: (message: string) => void
  nativeVolume?: (v: number) => void
  preparing?: (label: string) => void
  pitchError: () => void
}
const duration = (d: Deck) => d.cloud?.duration || (Number.isFinite(d.el?.duration) ? d.el!.duration : 0)
const position = (d: Deck) => d.cloud?.position ?? d.el?.currentTime ?? 0
const rate = (d: Deck) => d.el?.playbackRate || d.cloud?.actualRate || 1
const left = (d: Deck) => (duration(d) ? Math.max(0, (duration(d) - position(d)) / rate(d)) : Infinity)
const stopped = (d: Deck) => d.cloud?.paused ?? d.el!.paused
const ended = (d: Deck) => d.cloud?.ended ?? d.el!.ended
const start = (d: Deck, from?: number) => (d.cloud ? d.cloud.play(from) : d.el!.play())
const pause = (d: Deck) => (d.cloud ? d.cloud.pause() : d.el!.pause())
export class Player {
  private graph?: Graph
  private active?: Deck
  private outgoing?: Deck
  private pending?: Deck
  private prepared?: Deck
  private album?: Deck
  private ahead?: AbortController
  private queueWarmup?: AbortController
  private repeat: 'off' | 'all' | 'one' = 'off'
  get isWave() {
    return this.waveMode
  }
  configureStartup(fast: boolean, saver: boolean) {
    this.fast = fast
    this.saver = saver
    this.queueWarmup?.abort()
    this.resetPreparation()
    if (this.active) this.warmQueue(this.active.track, this.list)
  }
  fast = true
  saver = false
  private waveMode = false
  private artistMode = false
  private exploredArtists = new Set<number>()
  private expandWave(d: Deck, signal: AbortSignal) {
    const id = d.track.lookup?.artistId
    if (!id || this.exploredArtists.has(id) || this.list.length >= 120) return
    this.exploredArtists.add(id)
    void suggestions(d.track, signal)
      .then((rows) => {
        if (!this.waveMode || signal.aborted || d !== this.active || !rows.length) return
        const extra = rankWave(rows, [], [], [], [], Date.now()).filter(
          (t) => !this.list.some((x) => x.id === t.id || x.cloud === t.cloud),
        )
        if (!extra.length) return
        const current = this.list.indexOf(d.track)
        if (current < 0) return
        const start = this.list.findIndex((t, i) => i > current + 1 && !t.local && !t.verifiedAt && !t.cloud)
        const insert = start < 0 ? this.list.length : start
        this.list = [...this.list.slice(0, insert), ...extra.slice(0, 2), ...this.list.slice(insert)]
        this.report()
      })
      .catch(() => {})
  }
  private list: Track[] = []
  private config = initial
  private volume = 0.72
  private watch?: number
  private ramp?: number
  private skipped = new Set<Track>()
  private dismissed = false
  private events: Listener
  constructor(events: Listener) {
    this.events = events
  }
  private audio() {
    if (!this.graph) {
      this.graph = new Graph(this.events.pitchError)
      this.graph.out.gain.value = this.volume
      this.graph.configure(this.config)
    }
    void this.graph.ctx.resume()
    return this.graph
  }
  private report() {
    const d = this.active
    if (!d) {
      const p = this.pending
      if (p && !p.closed)
        this.events.change({
          ...empty,
          current: p.cloud?.track ?? p.track,
          queue: this.list,
          buffering: true,
          stage: p.cloud?.stage,
          duration: duration(p) || p.track.duration,
        })
      return
    }
    this.events.change({
      current: d.track,
      queue: this.list,
      playing: !stopped(d) && !ended(d),
      buffering: d.waiting || !!this.pending,
      actualRate: rate(d),
      pos: position(d),
      duration: duration(d),
      transition: this.outgoing?.track.title,
      pendingTitle: this.pending?.track.title,
      stage: this.pending?.cloud?.stage ?? (d.waiting ? d.cloud?.stage : undefined),
      issue: this.dismissed ? undefined : d.error,
    })
  }
  private next(d: Deck) {
    if (this.repeat === 'one') return d.track
    const index = this.list.indexOf(d.track)
    if (index < 0) return
    for (let i = index + 1; i < this.list.length; i++) {
      const t = this.list[i]
      if (!this.skipped.has(t)) return t
    }
    if (this.repeat === 'all') return this.list.find((t) => !this.skipped.has(t))
  }
  private tick() {
    const d = this.active
    if (!d || stopped(d) || d.waiting || ended(d)) return
    const pos = position(d),
      clock = performance.now()
    const delta = pos - (d.last ?? 0)
    if (delta > 0 && delta < 3 && !d.el?.seeking) {
      const seconds = Math.min(delta / rate(d), (clock - (d.clock ?? clock - 250)) / 1000)
      if (seconds > 0) {
        this.events.listened(d.track, seconds, !d.counted)
        if (!d.counted) {
          d.counted = true
          this.events.history(d.track)
        }
      }
      d.clock = clock
    }
    d.last = pos
    this.report()
    if (this.outgoing || this.pending || d.el?.seeking || position(d) < 0.15 || !duration(d)) return
    const next = this.next(d)
    if (
      !next &&
      this.waveMode &&
      d.track.lookup?.artistId &&
      !this.exploredArtists.has(d.track.lookup.artistId)
    ) {
      this.ahead ??= new AbortController()
      this.expandWave(d, this.ahead.signal)
    }
    const fadeOut =
      next && next !== d.track && (d.cloud || !next.local)
        ? Math.min(this.config.fade, (duration(d) / rate(d)) * 0.45)
        : 0
    const rise = Math.min(d.rise || 0, this.config.fade, (duration(d) / rate(d)) * 0.45)
    const fraction = Math.min(1, rise ? pos / rate(d) / rise : 1, fadeOut ? left(d) / fadeOut : 1)
    if (fraction < 1 || d.level !== 1) this.level(d, Math.sin((fraction * Math.PI) / 2))
    if (rise && pos >= rise * rate(d)) d.rise = 0
    if (!next || next === d.track) return
    if (!this.fast || (this.saver && left(d) > 12)) return
    const remaining = left(d),
      fade = d.cloud || !next.local ? 0 : Math.min(this.config.fade, (duration(d) / rate(d)) * 0.45)
    if (this.album && this.album.track.id !== next.id && left(d) > Math.max(14, fade + 5)) return
    if (this.album && this.album.track.id !== next.id) this.resetPreparation()
    if (!this.prepared) {
      this.ahead?.abort()
      this.prepared = this.deck(next, 1)
      this.ahead = new AbortController()
      const controller = this.ahead
      if (this.waveMode)
        window.setTimeout(() => {
          if (
            !controller.signal.aborted &&
            this.active === d &&
            this.prepared &&
            !this.prepared.cloud?.preparing
          )
            this.expandWave(d, controller.signal)
        }, 8000)
    }
    if (
      this.prepared.track.id === next.id &&
      !this.prepared.error &&
      !this.prepared.cloud?.preparing &&
      fade > 0 &&
      remaining <= fade &&
      remaining > 0.08
    )
      void this.begin(next, this.list, fade, true)
  }
  private deck(track: Track, priority = 0): Deck {
    const d: Deck = { track, level: 0, waiting: false, closed: false }
    const update = () => {
      if (d === this.active) this.report()
    }
    const finish = () => {
      if (d.closed) return
      if (d === this.outgoing) {
        this.finishFade()
        return
      }
      if (d !== this.active) return
      this.finishFade()
      if (this.pending) {
        this.report()
        return
      }
      const next = this.next(d)
      if (next === d.track) {
        d.last = 0
        d.clock = performance.now()
        d.counted = false
        d.waiting = true
        this.report()
        void start(d)
          .then(() => {
            d.waiting = false
            update()
          })
          .catch(() => {
            if (!d.closed && d.waiting) fail('Не удалось повторить запись.')
          })
      } else if (next) void this.begin(next, this.list, 0, true)
      else this.report()
    }
    const fail = (reason: string) => {
      if (this.active === d) this.dismissed = false
      d.error = reason
      d.waiting = false
      if (d !== this.active || d.closed) return
      this.finishFade()
      if (this.waveMode) {
        mark(d.track, { reason, at: Date.now() })
        const next = this.next(d)
        if (next && next !== d.track) {
          void this.begin(next, this.list, 0, true)
          return
        }
      }
      this.report()
    }
    if (!track.local) {
      d.cloud = new CloudAudio(
        track,
        {
          status: () => {
            if (d === this.pending || d === this.active) this.report()
          },
          progress: () => {
            if (d.waiting) {
              d.waiting = false
              update()
            }
          },
          volume: (v) => {
            if (this.active === d) this.events.nativeVolume?.(v)
          },
          pause: update,
          end: finish,
          error: fail,
        },
        priority,
      )
      d.cloud.speed(this.config.speed)
    } else {
      const g = this.audio()
      const el = (d.el = new Audio())
      el.preload = 'auto'
      el.crossOrigin = 'anonymous'
      d.input = g.ctx.createMediaElementSource(el)
      d.gain = g.ctx.createGain()
      d.gain.gain.value = 0
      d.input.connect(d.gain).connect(g.input)
      el.preservesPitch = !this.config.linked
      el.defaultPlaybackRate = el.playbackRate = this.config.speed
      el.onwaiting = () => {
        d.waiting = !el.paused
        update()
      }
      el.onplaying = el.onpause = () => {
        d.waiting = false
        update()
      }
      el.onloadedmetadata = update
      el.onended = finish
      el.onerror = () => fail('Файл недоступен. Проверь его расположение.')
      document.getElementById('decks')?.append(el)
      el.src = source(track)
    }
    return d
  }
  private level(d: Deck, value: number, sec = 0) {
    d.level = value
    if (d.cloud) {
      d.cloud.volume(value * this.volume)
      return
    }
    const p = d.gain!.gain,
      now = this.graph!.ctx.currentTime
    p.cancelScheduledValues(now)
    if (!sec && value > 0 && value < 1) p.setTargetAtTime(value, now, 0.04)
    else if (!sec) p.setValueAtTime(value, now)
    else {
      const curve = new Float32Array(65)
      for (let i = 0; i < curve.length; i++)
        curve[i] = value ? Math.sin((i * Math.PI) / 128) : Math.cos((i * Math.PI) / 128)
      p.setValueCurveAtTime(curve, now, sec)
    }
  }
  private crossfade(old: Deck, next: Deck, sec: number) {
    this.outgoing = old
    old.cloud?.frame?.classList.remove('current')
    if (old.el) this.level(old, 0, sec)
    if (next.el) this.level(next, 1, sec)
    const since = performance.now()
    const mix = () => {
      const f = Math.min(1, (performance.now() - since) / (sec * 1000))
      if (old.cloud) this.level(old, Math.cos((f * Math.PI) / 2))
      if (next.cloud) this.level(next, Math.sin((f * Math.PI) / 2))
      if (f >= 1) {
        this.finishFade()
        this.report()
      }
    }
    this.ramp = window.setInterval(mix, 35)
    mix()
  }
  private release(d?: Deck) {
    if (!d || d.closed) return
    d.closed = true
    d.cloud?.dispose()
    const el = d.el
    if (!el) return
    el.onplaying = el.onpause = el.onended = el.onerror = el.onwaiting = el.onloadedmetadata = null
    el.pause()
    el.removeAttribute('src')
    el.load()
    el.remove()
    d.input?.disconnect()
    d.gain?.disconnect()
  }
  private finishFade() {
    window.clearInterval(this.ramp)
    if (!this.outgoing) return
    this.release(this.outgoing)
    this.outgoing = undefined
    if (this.active) this.level(this.active, 1)
  }
  private cancelNext() {
    this.queueWarmup?.abort()
    this.release(this.pending)
    this.pending = undefined
    this.resetPreparation()
    this.skipped.clear()
  }
  configSound(s: Sound) {
    this.config = s
    this.graph?.configure(s)
    for (const d of [this.active, this.pending, this.outgoing, this.prepared]) {
      d?.cloud?.speed(s.speed)
      if (d?.el) d.el.preservesPitch = !s.linked
      if (d?.el && d.el.playbackRate !== s.speed) d.el.defaultPlaybackRate = d.el.playbackRate = s.speed
    }
    if (!s.fade) this.finishFade()
  }
  setVolume(value: number) {
    this.volume = value
    this.graph?.volume(value)
    for (const d of [this.active, this.outgoing, this.pending]) if (d?.cloud) this.level(d, d.level)
  }
  private async begin(track: Track, list: Track[], seconds: number, auto: boolean, resume = 0) {
    const requestedAt = performance.now()
    if (this.watch === undefined) this.watch = window.setInterval(() => this.tick(), 250)
    this.finishFade()
    this.release(this.pending)
    const ready = this.prepared
    this.prepared = this.album = undefined
    this.ahead?.abort()
    const d =
      ready &&
      !ready.error &&
      ready.track.id === track.id &&
      (!track.cloud || ready.cloud?.track.cloud === track.cloud)
        ? ready
        : this.deck(track)
    if (ready !== d) this.release(ready)
    this.pending = d
    this.list = list
    this.warmQueue(track, list)
    if (resume > 0) {
      if (d.cloud) d.cloud.seek(resume)
      else d.el!.currentTime = resume
      d.last = resume
    }
    const old = this.active
    if (old && !seconds && this.config.fade && !stopped(old) && !ended(old) && !old.waiting && !resume) {
      // A manual skip should remain responsive even with a long automatic transition.
      const level = old.level
      for (let i = 1; i <= 5; i++) {
        this.level(old, level * (1 - i / 5))
        await new Promise((resolve) => window.setTimeout(resolve, 30))
        if (d.closed || this.pending !== d) {
          if (this.active === old && !this.pending) this.level(old, 1)
          return
        }
      }
      d.rise = 0.45
    } else if (auto && old && (old.cloud || d.cloud) && !seconds && this.config.fade)
      d.rise = this.config.fade
    if (old?.cloud && d.cloud && !seconds) d.cloud.reusePlayer(old.cloud)
    if (!old || stopped(old) || ended(old) || seconds <= 0) {
      this.release(old)
      this.active = undefined
      this.list = list
      this.report()
      this.level(d, d.rise ? 0.04 : 1)
    } else this.report()
    try {
      d.waiting = true
      if (d.error && !d.cloud) throw Error(d.error)
      await start(d, requestedAt)
    } catch (error) {
      if (this.pending !== d || d.closed) return
      this.pending = undefined
      list = this.list
      this.release(d)
      const issue =
        d.error ||
        (d.cloud && error instanceof Error ? error.message : 'Файл не открылся. Проверь его расположение.')
      mark(track, { reason: issue, at: Date.now() })
      if (auto && this.skipped.size < (this.waveMode || this.artistMode ? 12 : 3)) {
        this.skipped.add(track)
        const next = list.slice(list.indexOf(track) + 1).find((t) => !this.skipped.has(t))
        if (next) {
          this.events.warn(
            this.waveMode
              ? '«' + track.title + '» недоступна. Включаем следующую.'
              : 'Пропускаю «' + track.title + '». ' + issue,
          )
          void this.begin(next, list, seconds, true)
          return
        }
      }
      if (this.active && !stopped(this.active) && !ended(this.active)) {
        if (auto) this.skipped.add(track)
        this.events.warn('«' + track.title + '» · ' + issue)
        this.report()
      } else {
        this.release(this.active)
        this.active = undefined
        this.list = list
        this.events.change({
          ...empty,
          current: track,
          queue: list,
          duration: duration(d) || track.duration,
          alternatives: !auto && d.cloud?.needsChoice ? d.cloud.alternatives : undefined,
          issue,
        })
      }
      return
    }
    if (d.closed || this.pending !== d) return
    d.waiting = false
    const prev = this.active
    this.pending = undefined
    this.active = d
    mark(track, { reason: undefined, at: Date.now() })
    this.dismissed = false
    if (d.el && duration(d)) d.track = { ...d.track, duration: Math.round(duration(d)) }
    if (d.cloud) {
      d.track = d.cloud.track
      d.cloud.frame?.classList.add('current')
    }
    this.list = this.list.map((t) => (t.id === track.id ? d.track : t))
    this.skipped.clear()
    const sec =
      prev && !stopped(prev) && !ended(prev)
        ? Math.min(seconds, this.config.fade, left(prev), left(d) * 0.45)
        : 0
    if (prev && sec > 0.055) this.crossfade(prev, d, sec)
    else {
      this.release(prev)
      this.level(d, d.rise ? 0.04 : 1)
    }
    this.events.warn('')
    this.report()
  }
  play(t: Track | undefined, list: Track[], wave = false, artist = false) {
    this.artistMode = artist
    this.waveMode = wave
    this.exploredArtists.clear()
    if (!t) return
    this.events.warn('')
    this.skipped.clear()
    const old = this.active
    if (
      old &&
      !old.error &&
      !old.waiting &&
      !this.pending &&
      !ended(old) &&
      old.track.id === t.id &&
      old.track.cloud === t.cloud
    ) {
      this.finishFade()
      this.resetPreparation()
      this.list = unique(list.map((x) => (x.id === t.id ? old.track : x)))
      old.counted = false
      this.seek(0)
      if (stopped(old)) {
        old.waiting = true
        void start(old)
          .then(() => {
            old.waiting = false
            this.report()
          })
          .catch(() => {
            old.waiting = false
            this.report()
          })
      }
      return
    }
    const queue = unique(list)
    void this.begin(queue.find((x) => x.id === t.id) ?? t, queue, 0, wave || artist)
  }
  toggle(state: Now, rows: Track[]) {
    if (this.pending) {
      this.cancelNext()
      if (!this.active) {
        this.events.change({
          ...state,
          current: state.queue.find((t) => t.id === state.current?.id) ?? state.current,
          buffering: false,
          playing: false,
        })
        return
      }
    }
    const d = this.active
    if (!d || d.error) {
      if (state.current && state.pos > 0 && !state.issue)
        void this.begin(state.current, state.queue, 0, false, state.pos)
      else this.play(state.current || rows[0], state.current ? state.queue : rows)
      return
    }
    this.finishFade()
    if (!stopped(d) || d.waiting) {
      pause(d)
      d.waiting = false
    } else {
      if (d.el) this.audio()
      this.events.warn('')
      d.waiting = true
      start(d)
        .then(() => {
          if (!d.closed) {
            d.waiting = false
            this.report()
          }
        })
        .catch(() => {
          if (!d.closed) {
            d.waiting = false
            this.report()
          }
        })
    }
    this.report()
  }
  seek(seconds: number) {
    if (!this.active) {
      if (this.pending?.cloud) this.pending.cloud.seek(seconds)
      else if (this.pending?.el) this.pending.el.currentTime = seconds
      return
    }
    if (this.pending || duration(this.active) - seconds > 50) this.cancelNext()
    this.finishFade()
    this.active.last = seconds
    this.active.clock = performance.now()
    if (this.active.cloud) this.active.cloud.seek(seconds)
    else this.active.el!.currentTime = seconds
    this.report()
  }
  step(state: Now, delta: number) {
    if (!state.queue.length) return
    const i = state.queue.findIndex((t) => t.id === state.current?.id)
    this.play(state.queue[(i + delta + state.queue.length) % state.queue.length], state.queue, this.waveMode)
  }
  dismissIssue() {
    this.dismissed = true
  }
  setRepeat(value: 'off' | 'all' | 'one') {
    this.repeat = value
    this.resetPreparation()
  }
  replaceQueue(state: Now, items: Track[]) {
    const queue = unique(items)
    if (!queue.length) {
      this.stop()
      return
    }
    const current = queue.find((t) => t.id === state.current?.id)
    const index = state.queue.findIndex((t) => t.id === state.current?.id)
    if (!current && state.current) {
      const next = queue[Math.max(0, Math.min(index, queue.length - 1))]
      if (state.playing || state.buffering) {
        this.play(next, queue)
        return
      }
      this.stop()
    }
    if (this.active && this.pending) {
      this.release(this.pending)
      this.pending = undefined
    }
    this.resetPreparation()
    this.queueWarmup?.abort()
    this.skipped.clear()
    this.list = this.active
      ? queue.map((t) => (t.id === this.active!.track.id ? this.active!.track : t))
      : queue
    if (this.active || this.pending) this.warmQueue((this.active || this.pending)!.track, this.list)
    if (this.active || this.pending) this.report()
    else this.events.change({ ...empty, ...(current ? state : {}), queue, current: current ?? queue[0] })
  }
  private warmQueue(track: Track, list: Track[]) {
    this.queueWarmup?.abort()
    const controller = (this.queueWarmup = new AbortController())
    const index = list.findIndex((t) => t.id === track.id)
    if (index < 0) return
    this.events.preparing?.('')
    if (!this.fast) return
    const next = list.slice(index + 1, index + (this.saver ? 2 : 4))
    if (!next.length) return
    let done = 0,
      found = 0
    const update = () =>
      this.events.preparing?.('Проверено ' + done + '/' + next.length + ' · найдено ' + found)
    update()
    const checks = next.map(async (t, i) => {
      const [sc, yt] = await Promise.all([
        t.youtubeId && !t.cloud ? false : inspectAhead(t, controller.signal, i + 1),
        t.youtubeId ? { video: t.youtubeId } : this.saver ? undefined : reserve(t, controller.signal, i + 1),
      ])
      const match = sc || !!yt?.video
      if (!controller.signal.aborted) {
        done++
        if (match) found++
        update()
      }
      return match
    })
    void Promise.all(checks)
      .then((ok) => {
        if (
          controller.signal.aborted ||
          (!this.waveMode && !this.artistMode) ||
          this.list[index]?.id !== track.id ||
          next.some((t, k) => this.list[index + k + 1] !== t)
        )
          return
        if (!ok.some((v, k) => v && ok.slice(0, k).includes(false))) return
        const sorted = next.filter((_, k) => ok[k]).concat(next.filter((_, k) => !ok[k]))
        if (this.prepared && this.prepared.track !== sorted[0]) this.resetPreparation()
        this.list = [...this.list.slice(0, index + 1), ...sorted, ...this.list.slice(index + 1 + next.length)]
        this.report()
      })
      .catch(() => {})
  }
  prepare(tracks: Track[]) {
    if (this.saver || !this.fast) return
    const first = tracks[0]
    if (
      !first ||
      first.local ||
      this.pending ||
      this.outgoing ||
      this.active?.track.id === first.id ||
      (this.active && left(this.active) < 15)
    )
      return
    if (this.prepared?.track.id === first.id && !this.prepared.error) return
    this.resetPreparation()
    const controller = (this.ahead = new AbortController())
    const preview = (this.album = this.prepared = this.deck(first, 2))
    for (const t of tracks.slice(1, 4)) prefetchSource(t, controller.signal)
    return () => {
      controller.abort()
      if (this.album === preview) this.resetPreparation()
    }
  }
  resetPreparation() {
    this.album = undefined
    this.ahead?.abort()
    this.release(this.prepared)
    this.prepared = undefined
  }
  stop() {
    this.waveMode = false
    this.events.preparing?.('')
    this.queueWarmup?.abort()
    this.cancelNext()
    this.finishFade() // stop both decks
    this.release(this.active)
    this.active = undefined
    this.list = []
    window.clearInterval(this.watch)
    this.watch = undefined
    this.skipped.clear()
    this.events.warn('')
    this.events.change(empty)
  }
  dispose() {
    this.queueWarmup?.abort()
    window.clearInterval(this.watch)
    this.watch = undefined
    this.cancelNext()
    this.finishFade()
    this.release(this.active)
    this.active = undefined
    void this.graph?.ctx.close()
    this.graph = undefined
  }
}
