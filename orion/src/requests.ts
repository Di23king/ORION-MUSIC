import type { SearchPage } from './music'
type Job<T> = {
  key: string
  id: string
  priority: number
  active: boolean
  run: (id: string) => Promise<T>
  subscribers: Set<(result?: T, error?: unknown) => void>
}
// Smaller priorities run first. Reserve the last slot for a user action.
export class Pool<T> {
  private work = new Map<string, Job<T>>()
  private active = 0
  private serial = 0
  private limit: number
  private cancel?: (id: string) => void
  constructor(limit: number, cancel?: (id: string) => void) {
    this.limit = limit
    this.cancel = cancel
  }
  request(
    key: string,
    priority: number,
    signal: AbortSignal | undefined,
    run: (id: string) => Promise<T>,
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    let job = this.work.get(key)
    if (!job) {
      job = { key, id: 'lookup-' + ++this.serial, priority, active: false, run, subscribers: new Set() }
      this.work.set(key, job)
    }
    const task = job
    task.priority = Math.min(priority, task.priority)
    return new Promise<T>((resolve, reject) => {
      function finish(result?: T, error?: unknown) {
        signal?.removeEventListener('abort', abort)
        task.subscribers.delete(finish)
        if (error) reject(error)
        else resolve(result!)
      }
      const abort = () => {
        finish(undefined, signal?.reason)
        queueMicrotask(() => {
          if (task.subscribers.size || this.work.get(key) !== task) return
          this.work.delete(key)
          if (task.active) this.cancel?.(task.id)
        })
      }
      signal?.addEventListener('abort', abort, { once: true })
      task.subscribers.add(finish)
      this.pump()
    })
  }
  promote(key: string) {
    const job = this.work.get(key)
    if (job) {
      job.priority = 0
      this.pump()
    }
  }
  private pump() {
    while (this.active < this.limit) {
      const job = [...this.work.values()]
        .filter((j) => !j.active && j.subscribers.size)
        .sort((a, b) => a.priority - b.priority)[0]
      if (!job || (job.priority > 0 && this.active >= this.limit - 1)) return
      job.active = true
      this.active++
      const settle = (result?: T, error?: unknown) => {
        if (this.work.get(job.key) === job) this.work.delete(job.key)
        this.active--
        for (const done of job.subscribers) done(result, error)
        this.pump()
      }
      Promise.resolve()
        .then(() => job.run(job.id))
        .then(
          (result) => settle(result),
          (error) => settle(undefined, error),
        )
    }
  }
}
export const sourcePool = new Pool<SearchPage>(3, (id) => window.orion?.cancel?.(id))
