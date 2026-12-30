import { describe, expect, it, vi } from 'vitest'

import { Clock } from './clock'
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

    await expect(timer.start()).rejects.toMatchObject({
      code: 'timerTimeout',
      subject: 'timer',
    })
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
    await expect(secondStarted).rejects.toMatchObject({
      code: 'timerTimeout',
      subject: 'timer',
    })
    expect(first.status).toBe('resolved')
    expect(second.status).toBe('rejected')
  })

  it('stays rejected when done is called after the timeout', async () => {
    const timerType = new TimerType('timer', 10)
    const timer = timerType.create(new Map())

    await expect(timer.start()).rejects.toThrow('Timer "timer" was not done in')
    timer.done()

    expect(timer.status).toBe('rejected')
    await expect(timer.start()).rejects.toThrow('Timer "timer" was not done in')
  })

  describe('with a clock that is paused', () => {
    it('does not count the timeout of a wait until the clock resumes', async () => {
      vi.useFakeTimers()
      try {
        const clock = new Clock()
        const timer = new TimerType('held', 10).create(clock.store, clock)
        const failed = vi.fn()

        clock.pause()
        expect(clock.paused).toBe(true)
        timer.start().catch(failed)
        await vi.advanceTimersByTimeAsync(1000)
        expect(failed).not.toHaveBeenCalled()
        expect(timer.status).toBe('pending')

        clock.resume()
        expect(clock.paused).toBe(false)
        await vi.advanceTimersByTimeAsync(9)
        expect(failed).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(failed).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'timerTimeout', subject: 'held' })
        )
        expect(timer.status).toBe('rejected')
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps the timeout of a wait when the timer leaves the clock', async () => {
      vi.useFakeTimers()
      try {
        const clock = new Clock()
        const type = new TimerType('held', 10)
        const timer = type.create(clock.store, clock)
        const failed = vi.fn()

        clock.pause()
        timer.start().catch(failed)
        clock.remove(type)
        clock.resume()

        await vi.advanceTimersByTimeAsync(10)
        expect(failed).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'timerTimeout', subject: 'held' })
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it('counts a wait that asks for it while the clock is paused', async () => {
      vi.useFakeTimers()
      try {
        const clock = new Clock()
        const timer = new TimerType('held', 10).create(clock.store, clock)
        const failed = vi.fn()

        clock.pause()
        // The first wait is held. The second one starts the timeout.
        timer.start().catch(failed)
        void timer.start(true)
        await vi.advanceTimersByTimeAsync(10)
        expect(failed).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'timerTimeout', subject: 'held' })
        )

        clock.resume()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('can be done while the clock is paused', async () => {
      vi.useFakeTimers()
      try {
        const clock = new Clock()
        const timer = new TimerType('held', 10).create(clock.store, clock)

        clock.pause()
        const waiting = timer.start()
        timer.done()
        await expect(waiting).resolves.toBeUndefined()

        clock.resume()
        expect(vi.getTimerCount()).toBe(0)
        expect(timer.status).toBe('resolved')
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not change a wait that started before the pause', async () => {
      vi.useFakeTimers()
      try {
        const clock = new Clock()
        const timer = new TimerType('early', 10).create(clock.store, clock)
        const failed = vi.fn()

        timer.start().catch(failed)
        clock.pause()
        await vi.advanceTimersByTimeAsync(10)
        expect(failed).toHaveBeenCalledTimes(1)

        // To resume does not start a second timeout.
        clock.resume()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('is not held back by a clock that it was not given', async () => {
      const clock = new Clock()
      const timer = new TimerType('free', 10).create(clock.store)

      clock.pause()
      await expect(timer.start()).rejects.toMatchObject({
        code: 'timerTimeout',
        subject: 'free',
      })
    })
  })
})
