import type { Container, SliceType } from '../context'
import type { Meta } from '../plugin/meta'
import type { Clock, TimerStatus, TimerType } from '../timer'

export interface Telemetry {
  metadata: Meta
  injectedSlices: { name: string; value: unknown }[]
  consumedSlices: { name: string; value: unknown }[]
  recordedTimers: { name: string; duration: number; status: TimerStatus }[]
  waitTimers: { name: string; duration: number; status: TimerStatus }[]
}

/// The inspector object that is used to inspect the runtime environment of a
/// ctx.
export class Inspector {
  /// @internal
  readonly #meta: Meta

  /// @internal
  readonly #container: Container

  /// @internal
  readonly #clock: Clock

  /// @internal
  readonly #injectedSlices: Set<SliceType | string> = new Set()

  /// @internal
  readonly #consumedSlices: Set<SliceType | string> = new Set()

  /// @internal
  readonly #recordedTimers: Map<
    TimerType,
    { duration: number; start: number }
  > = new Map()

  /// @internal
  readonly #waitTimers: Map<TimerType, { duration: number }> = new Map()

  /// Create an inspector with container, clock and metadata.
  constructor(container: Container, clock: Clock, meta: Meta) {
    this.#container = container
    this.#clock = clock
    this.#meta = meta
  }

  /// Read the runtime telemetry as an object of the ctx.
  read = (): Telemetry => {
    return {
      metadata: this.#meta,
      injectedSlices: this.#readSlices(this.#injectedSlices),
      consumedSlices: this.#readSlices(this.#consumedSlices),
      recordedTimers: this.#readTimers(this.#recordedTimers),
      waitTimers: this.#readTimers(this.#waitTimers),
    }
  }

  /// @internal
  readonly onRecord = (timerType: TimerType) => {
    this.#recordedTimers.set(timerType, { start: Date.now(), duration: 0 })
  }

  /// @internal
  readonly onClear = (timerType: TimerType) => {
    this.#recordedTimers.delete(timerType)
  }

  /// @internal
  readonly onDone = (timerType: TimerType) => {
    const timer = this.#recordedTimers.get(timerType)
    if (!timer) return
    timer.duration = Date.now() - timer.start
  }

  /// @internal
  readonly onWait = (timerType: TimerType, promise: Promise<void>) => {
    const start = Date.now()
    promise
      .finally(() => {
        this.#waitTimers.set(timerType, { duration: Date.now() - start })
      })
      .catch(console.error)
  }

  /// @internal
  readonly onInject = (sliceType: SliceType | string) => {
    this.#injectedSlices.add(sliceType)
  }

  /// @internal
  readonly onRemove = (sliceType: SliceType | string) => {
    this.#injectedSlices.delete(sliceType)
  }

  /// @internal
  readonly onUse = (sliceType: SliceType | string) => {
    this.#consumedSlices.add(sliceType)
  }

  /// @internal
  /// A slice that is no longer in the container is not in the result.
  /// The plugin that injected it, or the editor, can remove a slice that
  /// this ctx used, and an inspection must not throw.
  #readSlices = (sliceTypes: ReadonlySet<SliceType | string>) => {
    return [...sliceTypes]
      .filter((sliceType) => this.#container.has(sliceType))
      .map((sliceType) => {
        const slice = this.#container.get(sliceType)
        return {
          name: slice.type.name,
          // A slice from `createLazySlice` can have no value yet. To read
          // it throws.
          value: slice.hasValue ? slice.get() : undefined,
        }
      })
  }

  /// @internal
  /// A timer that is no longer in the clock is not in the result, as in
  /// `#readSlices`.
  #readTimers = (timers: ReadonlyMap<TimerType, { duration: number }>) => {
    return [...timers]
      .filter(([timer]) => this.#clock.has(timer))
      .map(([timer, { duration }]) => ({
        name: timer.name,
        duration,
        status: this.#clock.get(timer).status,
      }))
  }
}
