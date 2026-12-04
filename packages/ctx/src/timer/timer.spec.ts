import { describe, expect, it, vi } from 'vitest'

import { TimerType } from './timer'

describe('timing/timing', () => {
  it('createTimer', async () => {
    const timerType = new TimerType('timer')
    const map = new Map()
    const timer = timerType.create(map)
    setTimeout(() => {
      timer.done()
    }, 10)

    await expect(timer.start()).resolves.toBeUndefined()

    // should still can be waited after it's resolved
    await expect(timer.start()).resolves.toBeUndefined()
  })

  it('timeout', async () => {
    const timerType = new TimerType('timer', 10)
    const map = new Map()
    const timer = timerType.create(map)

    await expect(timer.start()).rejects.toStrictEqual(
      new Error('Timing timer timeout.')
    )
  })

  it('clears its timeout once resolved', async () => {
    // A resolved timer must not leave its rejection timeout armed. A pending
    // timeout keeps the process busy and would fire after the editor is gone.
    vi.useFakeTimers()
    try {
      const timerType = new TimerType('timer', 3000)
      const timer = timerType.create(new Map())
      const started = timer.start()
      timer.done()
      await started

      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('resolves when done is called before start', async () => {
    const timerType = new TimerType('timer', 10)
    const timer = timerType.create(new Map())
    timer.done()

    expect(timer.status).toBe('resolved')
    await expect(timer.start()).resolves.toBeUndefined()
  })

  it('keeps timers of the same type in different clocks independent', async () => {
    const timerType = new TimerType('timer', 10)
    const first = timerType.create(new Map())
    const second = timerType.create(new Map())

    const secondStarted = second.start()
    first.done()

    await expect(first.start()).resolves.toBeUndefined()
    await expect(secondStarted).rejects.toStrictEqual(
      new Error('Timing timer timeout.')
    )
    expect(first.status).toBe('resolved')
    expect(second.status).toBe('rejected')
  })

  it('stays rejected when done is called after the timeout', async () => {
    const timerType = new TimerType('timer', 10)
    const timer = timerType.create(new Map())

    await expect(timer.start()).rejects.toThrow('Timing timer timeout.')
    timer.done()

    expect(timer.status).toBe('rejected')
    await expect(timer.start()).rejects.toThrow('Timing timer timeout.')
  })
})
