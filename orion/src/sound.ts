export const bands = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
export const presets: Record<string, number[]> = {
  Ровно: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Бас: [5, 5, 4, 2, 0, -1, -1, 0, 1, 1],
  'Хип-хоп': [5, 4, 3, 0, -1, 1, 2, 1, 3, 2],
  Вокал: [-3, -2, -1, 0, 1, 3, 4, 3, 1, 0],
  Рок: [3, 3, 1, -1, -2, 0, 2, 3, 3, 2],
  Электро: [4, 3, 1, 0, -2, 0, 1, 3, 4, 3],
}
export type Sound = {
  linked?: boolean
  bands: number[]
  speed: number
  pitch: number
  fade: number
  eq: boolean
}
export const initial: Sound = { linked: true, bands: presets['Ровно'], speed: 1, pitch: 0, fade: 3, eq: true }
const valid = (v: unknown, lo: number, hi: number, def: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def
export function safeSound(s: Partial<Sound> | null): Sound {
  return {
    linked: s?.linked ?? (!s?.pitch && (!s?.speed || s.speed === 1)),
    eq: s?.eq !== false,
    bands: bands.map((_, i) => valid(s?.bands?.[i], -12, 12, 0)),
    speed: valid(s?.speed, 0.5, 2, 1),
    pitch: valid(s?.pitch, -12, 12, 0),
    fade: valid(s?.fade, 0, 12, 3),
  }
}
export function tune(s: Sound, knob: 'speed' | 'pitch', value: number): Sound {
  if (!s.linked) return { ...s, [knob]: value }
  const speed = knob === 'speed' ? value : 2 ** (value / 12)
  return { ...s, speed, pitch: 12 * Math.log2(speed) }
}
type Shift = AudioWorkletNode & { schedule: (v: { active: boolean; semitones: number }) => Promise<unknown> }
const smooth = (ctx: AudioContext, p: AudioParam, value: number) => {
  p.setTargetAtTime(value, ctx.currentTime, 0.009)
}

export class Graph {
  ctx = new AudioContext({ latencyHint: 'playback' })
  input = this.ctx.createGain()
  dry = this.ctx.createGain()
  wet = this.ctx.createGain()
  trim = this.ctx.createGain()
  filters = bands.map((hz, i) => {
    const f = this.ctx.createBiquadFilter()
    f.type = i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking'
    f.frequency.value = hz
    f.Q.value = 1.35
    return f
  })
  out = this.ctx.createGain()
  pitch?: Shift
  loading = false
  failed = false
  config = initial
  onFailure: () => void
  constructor(fail: () => void) {
    this.onFailure = fail
    this.wet.gain.value = 0
    this.input.connect(this.dry).connect(this.trim)
    this.wet.connect(this.trim)
    let last: AudioNode = this.trim
    for (const f of this.filters) {
      last.connect(f)
      last = f
    }
    last.connect(this.out).connect(this.ctx.destination)
  }
  async prepare() {
    if (this.loading || this.pitch || this.failed) return
    this.loading = true
    try {
      const url = new URL('vendor/SignalsmithStretch.mjs', document.baseURI).href
      const { default: stretch } = await import(/* @vite-ignore */ url)
      stretch.moduleUrl = url
      const node = await Promise.race<Shift>([
        stretch(this.ctx, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: 'explicit',
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout')), 6000)),
      ])
      if (this.ctx.state === 'closed') return
      this.pitch = node
      node.onprocessorerror = () => this.disable()
      this.input.connect(node).connect(this.wet)
      this.shift(this.config.linked ? 0 : this.config.pitch)
    } catch (error) {
      console.warn('Pitch', error)
      this.disable()
    } finally {
      this.loading = false
    }
  }
  disable() {
    this.failed = true
    smooth(this.ctx, this.dry.gain, 1)
    smooth(this.ctx, this.wet.gain, 0)
    this.onFailure()
  }
  shift(value: number) {
    if (this.failed) return
    if (!this.pitch) {
      if (value) void this.prepare()
      return
    }
    const node = this.pitch
    void node.schedule({ active: true, semitones: value }).catch(() => this.disable())
    smooth(this.ctx, this.dry.gain, value === 0 ? 1 : 0)
    smooth(this.ctx, this.wet.gain, value === 0 ? 0 : 1)
  }
  configure(s: Sound) {
    const old = this.config
    this.config = s
    if (old.linked !== s.linked || (!s.linked && old.pitch !== s.pitch)) this.shift(s.linked ? 0 : s.pitch)
    if (old.eq !== s.eq || old.bands !== s.bands) {
      const db = s.eq ? s.bands : initial.bands
      this.filters.forEach((f, i) => smooth(this.ctx, f.gain, db[i]))
      // Reduce preamp gain for overlapping boosts, staying at unity on flat EQ.
      const peak = Math.max(
        0,
        ...db.map((v, i) => v + 0.24 * (Math.max(0, db[i - 1] || 0) + Math.max(0, db[i + 1] || 0))),
      )
      smooth(this.ctx, this.trim.gain, 10 ** (-peak / 20))
    }
  }
  volume(x: number) {
    smooth(this.ctx, this.out.gain, x)
  }
}
