// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { Clock } from './clock'
import { TimerType } from './timer'

describe('timer without a DOM', () => {
  it('resolves and times out with no DOM globals', async () => {
    expect(typeof document).toBe('undefined')
    expect('addEventListener' in globalThis).toBe(false)

    const clock = new Clock()
    const ready = new TimerType('ready', 10)
    const late = new TimerType('late', 10)
    const readyTimer = ready.create(clock.store)
    const lateTimer = late.create(clock.store)

    setTimeout(() => readyTimer.done(), 0)

    await expect(clock.get(ready).start()).resolves.toBeUndefined()
    await expect(lateTimer.start()).rejects.toThrow(
      'Timer "late" was not done in'
    )
  })
})
