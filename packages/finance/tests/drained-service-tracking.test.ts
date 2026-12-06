import { describe, expect, it } from 'vitest'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'

describe('Tracking real async operations without changing their execution', () => {
  const { track, drain, afterPending } = drainedTest()
  it('starts all fifty calls concurrently and preserves arguments, this and results', async () => {
    const gates = new Map<number, (value: number) => void>()
    const original = {
      offset: 7,
      calls: [] as number[],
      async run(input: number) {
        this.calls.push(input)
        const value = await new Promise<number>(resolve => gates.set(input, resolve))
        return this.offset + value
      },
    }
    const service = trackedAsyncService(original, track)
    const requests = Array.from({ length: 50 }, (_, index) => service.run(index))
    expect(original.calls).toEqual(Array.from({ length: 50 }, (_, index) => index))
    expect(gates.size).toBe(50)
    for (const [input, resolve] of gates) resolve(input * 2)
    expect(await Promise.all(requests)).toEqual(Array.from({ length: 50 }, (_, index) => 7 + index * 2))
    await drain()
  })
  it('drains the remaining operation after Promise.all rejects its first request', async () => {
    let rejectFirst!: (error: Error) => void, resolveSecond!: (value: number) => void
    const original = {
      run(input: number) {
        return input === 1
          ? new Promise<number>((_, reject) => { rejectFirst = reject })
          : new Promise<number>(resolve => { resolveSecond = resolve })
      },
    }
    const service = trackedAsyncService(original, track)
    const first = service.run(1), second = service.run(2), combined = Promise.all([first, second])
    rejectFirst(new Error('Owned operation failed'))
    await expect(combined).rejects.toThrow('Owned operation failed')
    let completed = false
    const waiting = drain().then(() => { completed = true })
    await Promise.resolve()
    expect(completed).toBe(false)
    resolveSecond(42)
    await waiting
    expect(completed).toBe(true)
    expect(await second).toBe(42)
  })
  it('never starts an expired queued case after its prior database operation finishes', async () => {
    let release!: () => void
    const prior = track(new Promise<void>(resolve => { release = resolve }))
    const controller = new AbortController()
    let started = false
    const queued = afterPending(async () => { started = true }, controller.signal)
    controller.abort(new Error('Original test deadline expired'))
    const rejected = expect(queued).rejects.toThrow('Original test deadline expired')
    await Promise.resolve()
    expect(started).toBe(false)
    release()
    await prior
    await rejected
    await drain()
    expect(started).toBe(false)
  })
})
