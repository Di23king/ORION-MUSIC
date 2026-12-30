import type { Track } from './music'
import { normalize } from './discovery.ts'
import { safeCover } from './music.ts'
import { OnlineSources, remember } from './sources.ts'
import { recordAttempt, finishAttempt, newInfo, emptyReason } from './lookup.ts'
import { reserve, queryOf } from './reserve.ts'
const origin = 'orion-player://embed'
const START_TIMEOUT_MS = 15_000
type Signals = {
  volume?: (value: number) => void
  status: () => void
  progress: () => void
  pause: () => void
  end: () => void
  error: (reason: string) => void
}
// One isolated provider frame per deck. Only the documented player controls cross the frame.
export class CloudAudio {
  track: Track
  frame?: HTMLIFrameElement
  ready = false
  paused = true
  ended = false
  position = 0
  duration: number
  actualRate = 1
  private requestedRate = 1
  speed(value: number) {
    if (value === this.requestedRate) return
    this.requestedRate = value
    if (this.video) this.send('rate', value)
  }
  private sent = -1
  private level = 0
  private timer?: number
  private watchdog?: number
  private dead = false
  private signals: Signals
  private start?: { ok: () => void; fail: (reason: Error) => void }
  private failure = ''
  private wanted = false
  private resumeAt?: number
  stage = 'Ищем запись…'
  private info = newInfo()
  private resolver: OnlineSources
  private started = false
  private deadline?: number
  private slow?: number
  private reason = ''
  private serial = 0
  private requestedAt?: number
  private phaseAt = 0
  private measuring?: 'source' | 'widget' | 'audio'
  private sought = false
  private measure(next?: 'source' | 'widget' | 'audio') {
    if (this.requestedAt === undefined || !this.info.times) return
    const now = performance.now()
    const times = this.info.times
    if (this.measuring) times[this.measuring] += Math.max(0, Math.round(now - this.phaseAt))
    times.total = Math.max(0, Math.round(now - this.requestedAt))
    this.phaseAt = now
    this.measuring = next
    if (!next) {
      this.requestedAt = undefined
      finishAttempt(this.info)
    }
  }
  get alternatives() {
    return this.resolver.alternatives
  }
  get needsChoice() {
    return this.info.phase === 'mismatch'
  }
  get preparing() {
    return !this.ready
  }
  constructor(track: Track, signals: Signals, priority = 0) {
    this.track = track.viaYT ? { ...track, viaYT: false } : track
    this.duration = track.duration
    this.signals = signals
    this.resolver = new OnlineSources(this.track, this.info, priority)
    this.preferVideo = !track.direct && !track.cloud && /^[\w-]{11}$/.test(track.youtubeId || '')
    if (this.preferVideo) {
      this.original = this.track
      this.stage = 'Подготовлен YouTube'
    } else void this.open()
  }
  private status = (message: string) => {
    this.stage = message
    this.signals.status()
  }
  private async open() {
    const seq = ++this.serial
    const active = () => !this.dead && !this.failure && this.serial === seq
    this.measure('source')
    this.info.phase = 'search'
    try {
      const match = await this.resolver.next(active, this.status)
      if (!active()) return
      if (!match) {
        if (this.resolver.triedCount) {
          this.fail(this.reason || 'Не удалось открыть выбранную запись.')
          return
        }
        if (this.resolver.restriction) {
          this.info.phase = 'unavailable'
          this.fail(this.resolver.restriction)
          return
        }
        if (this.resolver.offline) {
          this.info.phase = 'offline'
          this.fail('Поиск недоступен. Проверь подключение.')
          return
        }
        if (this.alternatives.length) {
          this.info.phase = 'mismatch'
          this.fail('Записи отличаются. Выбери подходящую версию.')
        } else {
          const result = this.info.pages.length
            ? emptyReason(this.info.pages)
            : { phase: 'empty', message: 'Нет точной записи.' }
          this.info.phase = result.phase
          this.fail(
            result.phase === 'empty'
              ? 'Не нашли точную запись. Вставь публичную ссылку SoundCloud в «Версии».'
              : result.message,
          )
        }
        return
      }
      this.track = match
      this.duration = match.duration || this.duration
      this.mount()
    } catch {
      if (!active()) return
      this.info.phase = 'offline'
      this.fail('Не удалось подготовить запись. Открой «Версии».')
    }
  }
  private previousVideo?: string
  reusePlayer(old: CloudAudio) {
    if (
      !this.preferVideo ||
      this.frame ||
      !old.frame ||
      !old.ready ||
      !old.video ||
      old.video === this.track.youtubeId
    )
      return
    old.pause()
    this.previousVideo = old.video
    this.frame = old.frame
    old.frame = undefined
    this.frame.classList.remove('current')
  }
  private preferVideo = false
  private original?: Track
  private video?: string
  private switching = false
  private backup?: ReturnType<typeof reserve>
  private abort = new AbortController()
  private async switchProvider(reason: string) {
    this.switching = true
    this.serial++
    this.resolver.cancel()
    if (!this.previousVideo) this.detach()
    window.clearTimeout(this.deadline)
    this.status('Подбираем YouTube…')
    const result = await this.backup
    if (this.dead || !this.wanted) return
    if (!result?.video) {
      this.fail(reason + ' ' + (result?.error || 'YouTube не нашёл совпадения.'))
      return
    }
    this.video = result.video
    this.position = 0
    this.track = {
      ...this.track,
      cloud: undefined,
      viaYT: true,
      youtubeId: this.video,
      verifyDuration: false,
      uploader: undefined,
    }
    this.info.engines = ['SoundCloud', 'YouTube']
    this.deadline = window.setTimeout(() => this.fail('YouTube не ответил вовремя.'), 20000)
    this.mount()
  }
  private mount() {
    this.measure('widget')
    this.info.phase = 'widget'
    this.info.attempts++
    this.status(this.video ? 'Открываем YouTube…' : 'Открываем SoundCloud…')
    if (this.previousVideo && this.frame && this.video) {
      window.addEventListener('message', this.receive)
      this.frame.title = 'YouTube · ' + this.track.title
      this.frame.contentWindow?.postMessage(
        { orionSound: this.previousVideo, action: 'cue', value: this.video },
        origin,
      )
      this.previousVideo = undefined
      this.timer = window.setTimeout(() => {
        if (!this.dead && !this.ready && this.video) {
          this.detach()
          this.mount()
        }
      }, 4500)
      return
    }
    const frame = document.createElement('iframe')
    frame.title = (this.video ? 'YouTube · ' : 'SoundCloud · ') + this.track.title
    frame.allow = 'autoplay; encrypted-media'
    frame.src =
      origin + (this.video ? '/youtube.html?id=' + this.video : '/sound.html?id=' + this.track.cloud)
    frame.className = this.video ? 'yt-frame' : 'cloud-frame'
    window.addEventListener('message', this.receive)
    this.frame = frame
    document.getElementById(this.video ? 'yt-slot' : 'cloud-decks')!.append(frame)
    this.timer = window.setTimeout(
      () => this.retry('Плеер SoundCloud не ответил. Проверь подключение.'),
      32000,
    )
  }
  private detach() {
    window.clearTimeout(this.timer)
    window.clearTimeout(this.watchdog)
    window.removeEventListener('message', this.receive)
    this.frame?.remove()
    this.frame = undefined
    this.previousVideo = undefined
    this.ready = false
    this.sent = -1
  }
  private retry(reason: string) {
    if (this.dead || this.failure) return
    if (this.video) {
      this.fail('YouTube не смог воспроизвести запись.')
      return
    }
    if (this.started || !this.resolver.canRetry) {
      this.fail(this.reason ? this.reason + ' ' + reason : reason)
      return
    }
    this.reason = reason
    this.detach()
    this.position = 0
    void this.open()
  }
  private send(action: string, value?: number) {
    if (!this.ready || this.dead) return
    this.frame?.contentWindow?.postMessage(
      { orionSound: this.video || this.track.cloud, action, value },
      origin,
    )
  }
  private fail(reason: string) {
    if (this.dead || this.failure) return
    if (this.preferVideo && !this.started && this.wanted && this.original) {
      this.preferVideo = false
      this.switching = false
      this.backup = undefined
      this.detach()
      this.video = undefined
      this.track = this.original
      this.actualRate = 1
      this.duration = this.original.duration
      this.resolver = new OnlineSources(this.track, this.info, 0)
      window.clearTimeout(this.deadline)
      this.deadline = window.setTimeout(
        () => this.fail('SoundCloud не запустился за 15 секунд.'),
        START_TIMEOUT_MS,
      )
      void this.open()
      return
    }
    if (!this.switching && !this.started && this.wanted && this.backup) {
      void this.switchProvider(reason)
      return
    }
    if (this.resolver.triedCount && this.info.phase !== 'offline') this.info.phase = 'failed'
    this.failure = reason
    this.info.reason = reason
    this.measure()
    this.resolver.cancel()
    window.clearTimeout(this.deadline)
    window.clearTimeout(this.slow)
    this.pause()
    this.detach()
    this.start?.fail(new Error(reason))
    this.start = undefined
    this.signals.error(reason)
  }
  private begin() {
    if (!this.ready || !this.wanted) return
    this.send('volume', this.level)
    if (this.resumeAt !== undefined) {
      this.send('seek', this.resumeAt)
      this.resumeAt = undefined
    }
    this.measure('audio')
    this.info.phase = 'audio'
    this.status(this.video ? 'YouTube · Загрузка звука…' : 'SoundCloud · Загрузка звука…')
    this.send('play')
    this.watch()
  }
  private watch() {
    window.clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(
      () =>
        this.retry(
          (this.video ? 'YouTube' : 'SoundCloud') +
            (this.started
              ? ' прервал воспроизведение. Проверь соединение.'
              : ' не загрузил звук. Проверь сеть и статус лицензии в разделе «Подключение».'),
        ),
      this.started ? 25000 : 42000,
    )
  }
  private receive = (e: MessageEvent) => {
    if (
      this.dead ||
      this.failure ||
      e.source !== this.frame?.contentWindow ||
      e.origin !== origin ||
      e.data?.orionSound !== (this.video || this.track.cloud)
    )
      return
    const { event, value } = e.data
    if (this.video && event === 'rate' && Number.isFinite(value) && value >= 0.25 && value <= 4)
      this.actualRate = value
    if (this.video && event === 'volume' && Number.isFinite(value) && value >= 0 && value <= 1) {
      this.signals.volume?.(value)
      return
    }
    if (event === 'service') {
      this.retry('Не загрузился плеер SoundCloud. Проверь подключение.')
      return
    }
    if (event === 'unavailable') {
      this.retry(
        value === 'preview'
          ? 'SoundCloud предлагает только фрагмент этой записи.'
          : value === 'blocked'
            ? 'SoundCloud ограничил доступ к этой записи.'
            : value === 'id'
              ? 'Идентификатор записи не совпал.'
              : 'Эта запись SoundCloud недоступна для полного воспроизведения.',
      )
      return
    }
    if (event === 'metadata') {
      const { uploader, artwork, verified, avatar, link } = e.data
      if (typeof uploader === 'string')
        this.track = {
          ...this.track,
          uploader: uploader.slice(0, 150),
          cover:
            this.track.lookup?.cover ||
            this.track.cover ||
            (!this.track.lookup || verified ? safeCover(artwork) : undefined),
          official: !!verified,
          permalink:
            typeof link === 'string' && /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/.test(link)
              ? link
              : undefined,
        }
      if (
        verified &&
        safeCover(avatar) &&
        typeof uploader === 'string' &&
        normalize(uploader) === normalize(this.track.lookup?.artist || '')
      )
        window.dispatchEvent(
          new CustomEvent('orion-portrait', {
            detail: { name: uploader, avatar, artistId: this.track.lookup?.artistId },
          }),
        )
      return
    }
    if (event === 'error') {
      this.retry('Запись недоступна или SoundCloud не смог получить лицензию. Попробуй позже.')
      return
    }
    if (event === 'ready' && !this.ready) {
      const expected = this.track.lookup?.duration
      if (
        expected &&
        (this.track.verifyDuration || value !== undefined) &&
        (!Number.isFinite(value) ||
          value < 1 ||
          Math.abs(value - expected) > Math.max(6, Math.min(12, expected * 0.045)))
      ) {
        this.retry('Длительность записи отличается от каталога. Выбери версию вручную.')
        return
      }
      if (Number.isFinite(value) && value > 0) {
        this.duration = value
        this.track = { ...this.track, duration: Math.round(value) }
      }
      window.clearTimeout(this.timer)
      this.ready = true
      if (this.video) this.send('rate', this.requestedRate)
      this.send('volume', this.level)
      this.begin()
    }
    if (event === 'duration' && Number.isFinite(value) && value > 0) {
      this.duration = value
      this.signals.status()
    }
    if (event === 'end') {
      if (this.start) {
        this.retry('Запись завершилась до начала воспроизведения.')
        return
      }
      if (this.ended || (!this.wanted && this.position < this.duration - 1)) return
      this.ended = true
      this.paused = true
      this.wanted = false
      this.position = this.duration
      window.clearTimeout(this.watchdog)
      this.signals.end()
    }
    if (event === 'pause' && !this.start && !this.ended) {
      this.paused = true
      this.wanted = false
      window.clearTimeout(this.watchdog)
      this.signals.pause()
    }
    if (event === 'play' && !this.wanted) {
      if (this.frame?.classList.contains('current') && (this.video || this.frame.closest('.open')))
        this.wanted = true
      else {
        this.send('pause')
        return
      }
    }
    if ((event === 'progress' || event === 'seek') && Number.isFinite(value) && value >= 0) {
      if (event === 'seek') {
        this.position = value
        this.sought = true
        return
      }
      if (!this.wanted || this.ended) return
      // PLAY fires before the remote data arrives. Keep the outgoing deck audible until time advances.
      if (this.sought) {
        this.position = value
        this.sought = false
        return
      }
      if (this.video && value < this.position - 0.5) this.position = value
      if (value <= this.position || value <= 0) return
      this.position = value
      this.info.phase = 'playback'
      this.measure()
      if (!this.started) {
        if (this.video) window.orion?.youtubePlayed(queryOf(this.track), this.video)
        else {
          this.abort.abort()
          remember(this.track)
        }
      }
      this.started = true
      window.clearTimeout(this.deadline)
      window.clearTimeout(this.slow)
      this.paused = false
      this.watch()
      this.start?.ok()
      this.start = undefined
      this.signals.progress()
    }
  }
  play(from = performance.now()): Promise<void> {
    if (!this.started && !this.backup) {
      this.backup = reserve(this.track, this.abort.signal)
      if (this.preferVideo && this.track.youtubeId) {
        // The local ID is enough to mount the player. Registration can finish in parallel.
        this.backup = Promise.resolve({ video: this.track.youtubeId })
      }
    }
    this.resolver.promote()
    if (this.preferVideo && !this.started) this.info.cache = 'Прямой ID YouTube'
    if (this.ready) this.info.cache = this.started ? (this.ended ? 'Повтор' : 'Пауза') : 'Готовый виджет'
    this.requestedAt = this.phaseAt = from
    this.info.times = { source: 0, widget: 0, audio: 0, total: 0 }
    this.measuring = this.ready ? 'audio' : this.frame ? 'widget' : 'source'
    recordAttempt(this.info, () => {
      if (this.requestedAt === undefined || !this.info.times || !this.measuring) return this.info
      const now = performance.now()
      const times = { ...this.info.times, total: Math.max(0, Math.round(now - this.requestedAt)) }
      times[this.measuring] += Math.max(0, Math.round(now - this.phaseAt))
      return { ...this.info, times }
    })
    if (this.failure) {
      this.measure()
      return Promise.reject(new Error(this.failure))
    }
    if (this.ended) {
      this.sought = true
      this.resumeAt = 0
      this.position = 0
      this.ended = false
    }
    this.wanted = true
    return new Promise((ok, fail) => {
      this.start = { ok, fail }
      if (this.preferVideo && !this.video) {
        void this.switchProvider('Видео недоступно.')
        return
      }
      if (this.backup && !this.video && !this.started) {
        const backup = this.backup
        void backup.then((result) => {
          if (
            result?.remembered &&
            result.video &&
            !this.frame &&
            !this.switching &&
            !this.dead &&
            this.wanted &&
            !this.failure &&
            this.backup === backup
          ) {
            this.preferVideo = true
            this.original = this.track
            this.info.cache = 'Проверенный YouTube'
            void this.switchProvider('Видео недоступно.')
          }
        })
        this.slow = window.setTimeout(() => {
          void backup.then((result) => {
            if (
              result?.video &&
              !this.dead &&
              this.wanted &&
              !this.started &&
              !this.frame &&
              !this.switching &&
              !this.failure &&
              this.backup === backup
            )
              void this.switchProvider('Поиск SoundCloud не завершён.')
          })
        }, 3000)
      }
      if (this.video) {
        this.deadline = window.setTimeout(() => this.fail('YouTube не ответил вовремя.'), 20000)
        this.begin()
        return
      }
      this.deadline = window.setTimeout(
        () => this.fail('SoundCloud не запустился за 15 секунд. Переключаемся на резервный источник.'),
        START_TIMEOUT_MS,
      )
      this.begin()
    })
  }
  pause() {
    window.clearTimeout(this.slow)
    window.clearTimeout(this.deadline)
    if (!this.failure && this.start) {
      this.measure()
      this.info.phase = 'cancelled'
      this.start.fail(new Error('Остановлено'))
      this.start = undefined
    }
    this.wanted = false
    this.paused = true
    window.clearTimeout(this.watchdog)
    this.send('pause')
  }
  seek(seconds: number) {
    this.sought = true
    this.position = seconds
    if (!this.ready) this.resumeAt = seconds
    else this.send('seek', seconds)
  }
  volume(value: number) {
    this.level = value
    if (this.sent === value) return
    this.sent = value
    this.send('volume', value)
  }
  dispose() {
    this.pause()
    this.dead = true
    this.abort.abort()
    this.resolver.cancel()
    this.detach()
  }
}
