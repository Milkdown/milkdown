import type {
  CtxEventType,
  CtxObserver,
  Meta,
  TimerStatus,
} from '@milkdown/ctx'

/// One thing that a plugin did with the ctx. See `CtxEventType` for the
/// types.
export interface InspectEvent {
  /// The time of the event, in milliseconds from the start of the create.
  at: number
  /// The id of the plugin. See `Inspection`.
  plugin: number
  /// What the plugin did.
  type: CtxEventType
  /// The name of the slice or of the timer.
  name: string
}

/// A plugin of the editor in an inspection.
export interface InspectedPlugin {
  /// The id of the plugin in this editor. It stays the same for as long as
  /// the editor uses the plugin.
  id: number
  /// The metadata of the plugin, when it has metadata.
  meta?: Meta
  /// The names of the slices that the plugin injected and that are still
  /// in the ctx.
  injected: string[]
  /// The names of the slices that the plugin read or wrote.
  consumed: string[]
  /// The names of the timers that the plugin recorded and that are still
  /// in the ctx.
  recorded: string[]
  /// The names of the timers that the plugin waited for.
  waits: string[]
}

/// A slice of the editor in an inspection.
export interface InspectedSlice {
  /// The name of the slice.
  name: string
  /// The id of the plugin that injected the slice.
  injectedBy: number
}

/// A timer of the editor in an inspection.
export interface InspectedTimer {
  /// The name of the timer.
  name: string
  /// The id of the plugin that recorded the timer.
  recordedBy: number
  /// The status of the timer. It is `pending` until a plugin ends the
  /// timer, or until a wait for it has no more time.
  status: TimerStatus
  /// When the timer was done, in milliseconds from the start of the
  /// create. It is `null` for a timer that is not done. It is also `null`
  /// for a timer that was done without the ctx of a plugin: no event has
  /// the time.
  doneAt: number | null
  /// The waits for the timer. `to` is `null` for a wait that did not end.
  waits: { plugin: number; from: number; to: number | null }[]
}

/// What the plugins of an editor did with the ctx, from
/// `editor.inspect()`. It has no value of a slice and no reference to the
/// editor, so it can go through `JSON.stringify`. The metadata of a plugin
/// is a shallow copy: what a plugin puts in `additional` is not copied.
///
/// The plugins have the order in which the editor loads them: first the
/// plugins of the editor itself, then the plugins that were used.
export interface Inspection {
  /// When the clock of the editor resumed, in milliseconds from the start
  /// of the create. The clock is paused while the configs run, and the
  /// time of a wait counts from this time. It is `null` while the configs
  /// run.
  clockResumedAt: number | null
  /// The plugins of the editor.
  plugins: InspectedPlugin[]
  /// The slices that are in the ctx.
  slices: InspectedSlice[]
  /// The timers that are in the ctx.
  timers: InspectedTimer[]
  /// All the events, in the order of time. A slice or a timer that is no
  /// longer in the ctx is only here.
  events: InspectEvent[]
}

/// @internal
/// The slices and the timers that are in the ctx of an editor now.
export interface LiveCtx {
  /// The names of the slices.
  slices: ReadonlySet<string>
  /// The status of each timer, by the name of the timer.
  timers: ReadonlyMap<string, TimerStatus>
}

/// @internal
/// It keeps what the plugins of one editor do with the ctx. Each plugin
/// has a ctx that tells the recorder.
export class Recorder {
  #events: InspectEvent[] = []
  #start = 0
  #clockResumedAt: number | null = null
  /// The slices that each plugin used. To read a slice is told one time
  /// for each plugin, because a plugin reads the same slices again in
  /// each transaction.
  #used = new Map<number, Set<string>>()
  readonly #listeners = new Set<(event: InspectEvent) => void>()

  readonly #now = () => performance.now() - this.#start

  /// Forget the events and start the time again. The editor calls it when
  /// a create starts.
  start = (): void => {
    this.#events = []
    this.#used = new Map()
    this.#clockResumedAt = null
    this.#start = performance.now()
  }

  /// Keep the time at which the clock of the editor resumed.
  resume = (): void => {
    this.#clockResumedAt ??= this.#now()
  }

  /// Keep an event of a plugin.
  record = (plugin: number, type: CtxEventType, name: string): void => {
    if (type === 'use') {
      const used = this.#used.get(plugin) ?? new Set()
      if (used.has(name)) return
      this.#used.set(plugin, used.add(name))
    }

    const event = { at: this.#now(), plugin, type, name }
    this.#events.push(event)
    this.#listeners.forEach((listener) => {
      // An error of a listener must not stop the ctx of a plugin, or the
      // removal of the slices of a plugin.
      try {
        listener({ ...event })
      } catch (error) {
        console.error(error)
      }
    })
  }

  /// Make the observer for the ctx of a plugin.
  observe =
    (plugin: number): CtxObserver =>
    (type, name) =>
      this.record(plugin, type, name)

  /// Call a function for each new event. It gives a function that stops
  /// this.
  listen = (listener: (event: InspectEvent) => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /// Make an inspection for a list of plugins, from the events.
  ///
  /// `live` has the slices and the timers that are in the ctx now. Code
  /// that has no observer can change them: the ctx of `editor.action`,
  /// or a timer that is done without a ctx. So the inspection has only
  /// the slices and the timers of `live`, and a timer has its status
  /// from `live`.
  read = (
    plugins: readonly { id: number; meta?: Meta }[],
    live: LiveCtx
  ): Inspection => {
    const byPlugin = new Map<number, InspectedPlugin>(
      plugins.map(({ id, meta }) => [
        id,
        {
          id,
          ...(meta ? { meta: { ...meta } } : {}),
          injected: [],
          consumed: [],
          recorded: [],
          waits: [],
        },
      ])
    )
    const slices = new Map<string, InspectedSlice>()
    const timers = new Map<string, InspectedTimer>()
    const add = (list: string[] | undefined, name: string) => {
      if (list && !list.includes(name)) list.push(name)
    }

    this.#events.forEach(({ at, plugin, type, name }) => {
      const record = byPlugin.get(plugin)
      const timer = timers.get(name)
      switch (type) {
        case 'inject':
          slices.set(name, { name, injectedBy: plugin })
          break
        case 'remove':
          slices.delete(name)
          break
        case 'use':
          add(record?.consumed, name)
          break
        case 'record':
          timers.set(name, {
            name,
            recordedBy: plugin,
            status: 'pending',
            doneAt: null,
            waits: [],
          })
          break
        case 'clear':
          timers.delete(name)
          break
        case 'done':
          if (timer && timer.status === 'pending') {
            timer.status = 'resolved'
            timer.doneAt = at
          }
          break
        case 'wait':
          add(record?.waits, name)
          timer?.waits.push({ plugin, from: at, to: null })
          break
        case 'waited':
        case 'timeout': {
          const wait = timer?.waits.find(
            (x) => x.plugin === plugin && x.to === null
          )
          if (wait) wait.to = at
          if (timer && timer.status === 'pending') {
            // A timer can be done without the ctx of a plugin. The end of
            // a wait then tells the status.
            timer.status = type === 'waited' ? 'resolved' : 'rejected'
            if (type === 'waited') timer.doneAt = at
          }
          break
        }
      }
    })

    slices.forEach((_, name) => {
      if (!live.slices.has(name)) slices.delete(name)
    })
    timers.forEach((timer, name) => {
      const status = live.timers.get(name)
      if (status === undefined) timers.delete(name)
      else {
        // The timer itself has the last word: an event can say `done`
        // for a timer that was rejected before.
        timer.status = status
        if (status !== 'resolved') timer.doneAt = null
      }
    })

    slices.forEach(({ name, injectedBy }) => {
      add(byPlugin.get(injectedBy)?.injected, name)
    })
    timers.forEach(({ name, recordedBy }) => {
      add(byPlugin.get(recordedBy)?.recorded, name)
    })

    return {
      clockResumedAt: this.#clockResumedAt,
      plugins: [...byPlugin.values()],
      slices: [...slices.values()],
      timers: [...timers.values()],
      events: this.#events.map((event) => ({ ...event })),
    }
  }
}
