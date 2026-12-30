import { timerTimeout } from '@milkdown/exception'

import type { Clock, TimerMap } from './clock'

export type TimerStatus = 'pending' | 'resolved' | 'rejected'

/// Timer is a promise that can be resolved by calling done.
/// All of its state belongs to the timer instance.
export class Timer {
  /// The type of the timer.
  readonly type: TimerType

  /// @internal
  /// The owner of the timer. See `Clock.own`.
  owner: object | undefined

  /// @internal
  #promise: Promise<void> | null = null
  /// @internal
  #resolve: (() => void) | null = null
  /// @internal
  #reject: ((reason: Error) => void) | null = null
  /// @internal
  #status: TimerStatus = 'pending'
  /// @internal
  #timeoutId: ReturnType<typeof setTimeout> | null = null

  /// @internal
  /// The clock that can hold the timeout back. See `Clock.pause`.
  readonly #clock: Clock | undefined

  /// @internal
  constructor(store: TimerMap, type: TimerType, clock?: Clock) {
    this.type = type
    this.#clock = clock
    store.set(type.id, this)
  }

  /// @internal
  /// Start to count the timeout of a wait that is not counted yet. The
  /// clock calls it when it resumes.
  arm = () => {
    if (!this.#reject || this.#timeoutId !== null) return

    this.#timeoutId = setTimeout(() => {
      const reject = this.#reject
      this.#timeoutId = null
      this.#resolve = null
      this.#reject = null
      this.#status = 'rejected'
      reject?.(timerTimeout(this.type.name, this.type.timeout))
    }, this.type.timeout)
  }

  /// The status of the timer.
  /// Can be `pending`, `resolved` or `rejected`.
  get status() {
    return this.#status
  }

  /// Start the timer, which will return a promise.
  /// If the timer is already started, it will return the same promise.
  /// If the timer is not resolved in the timeout, it will reject the promise.
  /// If the clock of the timer is paused when the wait starts, the timeout
  /// starts when the clock resumes. A wait that started before the pause
  /// still counts.
  /// With `now` as `true`, the timeout starts at once, also when the clock
  /// is paused. Use it for a wait of the code that the clock is paused
  /// for: that code must end before the clock can resume.
  start = (now = false) => {
    if (this.#promise) {
      // The wait can be one that the clock holds.
      if (now) this.arm()
      return this.#promise
    }

    if (this.#status === 'resolved') {
      this.#promise = Promise.resolve()
      return this.#promise
    }

    this.#promise = new Promise<void>((resolve, reject) => {
      this.#resolve = resolve
      this.#reject = reject
    })
    if (this.#clock?.paused && !now) this.#clock.hold(this)
    else this.arm()

    return this.#promise
  }

  /// Resolve the timer.
  /// If it is called before `start`, the timer is resolved and
  /// a later `start` resolves at once.
  /// It does nothing once the timer is resolved or has timed out.
  done = () => {
    if (this.#status !== 'pending') return

    this.#status = 'resolved'
    if (this.#timeoutId !== null) {
      clearTimeout(this.#timeoutId)
      this.#timeoutId = null
    }
    this.#resolve?.()
    this.#resolve = null
    this.#reject = null
  }
}

/// Timer type can be used to create timers in different clocks.
export class TimerType {
  /// The unique id of the timer type.
  readonly id: symbol
  /// The name of the timer type.
  readonly name: string
  /// The timeout of the timer type.
  readonly timeout: number

  /// Create a timer type with a name and a timeout.
  /// The name should be unique in the clock.
  constructor(name: string, timeout = 3000) {
    this.id = Symbol(`Timer-${name}`)
    this.name = name
    this.timeout = timeout
  }

  /// Create a timer in the store of a clock.
  /// With the clock itself as the second parameter, the clock can hold
  /// the timeout of the timer back. See `Clock.pause`.
  create = (store: TimerMap, clock?: Clock): Timer => {
    return new Timer(store, this, clock)
  }
}

/// Create a timer type with a name and a timeout.
/// This is equivalent to `new TimerType(name, timeout)`.
export const createTimer = (name: string, timeout = 3000) =>
  new TimerType(name, timeout)
