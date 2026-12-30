import { timerNotFound } from '@milkdown/exception'

import type { Timer, TimerType } from './timer'

import { OwnerScope } from '../context/owner'

/// @internal
export type TimerMap = Map<symbol, Timer>

/// Container is a map of timers.
export class Clock {
  /// @internal
  readonly store: TimerMap = new Map()

  /// @internal
  #scope = new OwnerScope()

  /// @internal
  #paused = false

  /// @internal
  /// The timers with a wait that started while the clock was paused. A
  /// timer stays here when it leaves the store, so that its wait still
  /// gets its timeout.
  readonly #held = new Set<Timer>()

  /// Whether the clock is paused.
  get paused() {
    return this.#paused
  }

  /// Pause the clock. The timeout of a wait that starts while the clock
  /// is paused does not count until the clock resumes. A wait that
  /// started before is not changed. A timer can still be done.
  ///
  /// Use it for a time in which code that the clock does not control
  /// runs, and can take as long as it needs.
  pause = (): void => {
    this.#paused = true
  }

  /// Resume the clock. The timeout of each wait that started while the
  /// clock was paused starts to count now.
  resume = (): void => {
    if (!this.#paused) return

    this.#paused = false
    const held = [...this.#held]
    this.#held.clear()
    held.forEach((timer) => timer.arm())
  }

  /// @internal
  /// Keep a timer whose wait started while the clock is paused. The
  /// clock arms it when it resumes.
  hold = (timer: Timer): void => {
    this.#held.add(timer)
  }

  /// Call `fn` with `owner` as the owner of each timer that is recorded
  /// in the call. Only the synchronous part of `fn` counts. The calls can
  /// nest: the owner of the inner call is the one that counts.
  own = <T>(owner: object, fn: () => T): T => this.#scope.run(owner, fn)

  /// @internal
  /// Give the timer to the current owner, if there is one.
  claim = (timer: Timer): void => {
    timer.owner = this.#scope.current
  }

  /// Remove each timer that one of the owners has and that is still in
  /// the clock.
  release = (owners: ReadonlySet<object>): void => {
    this.store.forEach((timer, id) => {
      if (timer.owner && owners.has(timer.owner)) this.store.delete(id)
    })
  }

  /// Get a timer from the clock by timer type.
  get = (timer: TimerType) => {
    const meta = this.store.get(timer.id)
    if (!meta) throw timerNotFound(timer.name)
    return meta
  }

  /// Remove a timer from the clock by timer type.
  remove = (timer: TimerType) => {
    this.store.delete(timer.id)
  }

  /// Check if the clock has a timer by timer type.
  has = (timer: TimerType) => {
    return this.store.has(timer.id)
  }
}
