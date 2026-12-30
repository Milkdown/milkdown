import { sliceAlreadyInjected } from '@milkdown/exception'

import type { Container, Slice, SliceType } from '../context'
import type { Clock, TimerType } from '../timer'
import type { Meta } from './meta'
import type { CtxObserver } from './observer'

/// The ctx object that can be accessed in plugin and action.
export class Ctx {
  /// @internal
  readonly #container: Container
  /// @internal
  readonly #clock: Clock
  /// @internal
  readonly #meta?: Meta
  /// @internal
  readonly #observer?: CtxObserver
  /// @internal
  /// Whether the timeout of a wait of this ctx starts at once, also when
  /// the clock is paused. See `Clock.pause`.
  readonly #waitsNow: boolean

  /// Create a ctx object with container and clock.
  constructor(
    container: Container,
    clock: Clock,
    meta?: Meta,
    /// @internal
    waitsNow = false,
    /// @internal
    observer?: CtxObserver
  ) {
    this.#container = container
    this.#clock = clock
    this.#meta = meta
    this.#waitsNow = waitsNow
    this.#observer = observer
  }

  /// Get metadata of the ctx.
  get meta() {
    return this.#meta
  }

  /// Produce a new ctx with metadata. The new ctx will link to the same
  /// container and clock with the current ctx. If the metadata is empty and
  /// there is no observer, it will return the current ctx.
  ///
  /// With an observer, the new ctx calls it for each slice and each timer
  /// that is used through the new ctx. See `CtxObserver`.
  readonly produce = (
    meta?: Meta,
    /// @internal
    /// The new ctx is for the code that the clock is paused for. The
    /// timeout of a wait of that code starts at once: the clock cannot
    /// resume before that code ends. A ctx that is made from such a
    /// ctx is for that code too, unless this parameter says otherwise.
    waitsNow = this.#waitsNow,
    observer?: CtxObserver
  ) => {
    const hasMeta = meta && Object.keys(meta).length > 0
    if (hasMeta || observer || waitsNow !== this.#waitsNow)
      return new Ctx(
        this.#container,
        this.#clock,
        hasMeta ? { ...meta } : undefined,
        waitsNow,
        observer
      )

    return this
  }

  /// Add a slice into the ctx.
  /// It throws when the ctx already has a slice of this type: a second
  /// slice would take the place of the first one, and the watchers of the
  /// first one would be lost.
  readonly inject = <T>(sliceType: SliceType<T>, value?: T) => {
    if (this.#container.has(sliceType))
      throw sliceAlreadyInjected(sliceType.name)

    const slice = sliceType.create(this.#container.sliceMap)
    this.#container.claim(slice)
    // A slice with a default value keeps it when the value is `null`. A
    // lazy slice has no default value, so `null` is a value for it.
    if (sliceType.lazy ? value !== undefined : value != null)
      slice.set(value as T)

    this.#observer?.('inject', sliceType.name)

    return this
  }

  /// Remove a slice from the ctx.
  readonly remove = <T, N extends string = string>(
    sliceType: SliceType<T, N> | N
  ) => {
    this.#container.remove(sliceType)
    this.#observer?.(
      'remove',
      typeof sliceType === 'string' ? sliceType : sliceType.name
    )
    return this
  }

  /// Add a timer into the ctx.
  readonly record = (timerType: TimerType) => {
    this.#clock.claim(timerType.create(this.#clock.store, this.#clock))
    this.#observer?.('record', timerType.name)
    return this
  }

  /// Remove a timer from the ctx.
  readonly clearTimer = (timerType: TimerType) => {
    this.#clock.remove(timerType)
    this.#observer?.('clear', timerType.name)
    return this
  }

  /// Check if the ctx has a slice.
  readonly isInjected = <T, N extends string = string>(
    sliceType: SliceType<T, N> | N
  ) => this.#container.has(sliceType)

  /// Check if the ctx has a timer.
  readonly isRecorded = (timerType: TimerType) => this.#clock.has(timerType)

  /// Get a slice from the ctx.
  readonly use = <T, N extends string = string>(
    sliceType: SliceType<T, N> | N
  ): Slice<T, N> => {
    this.#observer?.(
      'use',
      typeof sliceType === 'string' ? sliceType : sliceType.name
    )
    return this.#container.get(sliceType)
  }

  /// Get a slice value from the ctx.
  readonly get = <T, N extends string>(sliceType: SliceType<T, N> | N) =>
    this.use(sliceType).get()

  /// Get a slice value from the ctx.
  readonly set = <T, N extends string>(
    sliceType: SliceType<T, N> | N,
    value: T
  ) => this.use(sliceType).set(value)

  /// Update a slice value from the ctx by a callback.
  readonly update = <T, N extends string>(
    sliceType: SliceType<T, N> | N,
    updater: (prev: T) => T
  ) => this.use(sliceType).update(updater)

  /// Get a timer from the ctx.
  readonly timer = (timer: TimerType) => this.#clock.get(timer)

  /// Resolve a timer from the ctx.
  readonly done = (timer: TimerType) => {
    this.timer(timer).done()
    this.#observer?.('done', timer.name)
  }

  /// Start a timer from the ctx.
  readonly wait = (timer: TimerType) => {
    const promise = this.timer(timer).start(this.#waitsNow)
    const observer = this.#observer
    if (observer) {
      observer('wait', timer.name)
      // The wait is told when it starts, so that a wait that never ends
      // can be seen.
      promise.then(
        () => observer('waited', timer.name),
        () => observer('timeout', timer.name)
      )
    }
    return promise
  }

  /// Start a list of timers from the ctx, the list is stored in a slice in the
  /// ctx. This is equivalent to
  ///
  /// ```typescript
  /// Promise.all(ctx.get(slice).map(x => ctx.wait(x))).
  /// ```
  readonly waitTimers = async (slice: SliceType<TimerType[]>) => {
    await Promise.all(this.get(slice).map((x) => this.wait(x)))
  }
}
