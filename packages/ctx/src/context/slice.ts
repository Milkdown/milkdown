import { ctxCallOutOfScope, sliceNotReady } from '@milkdown/exception'

import type { TimerType } from '../timer'
import type { SliceMap } from './container'

/// Slice is a value of slice type.
export class Slice<T = any, N extends string = string> {
  /// The type of the slice.
  readonly type: SliceType<T, N>

  /// @internal
  /// The owner of the slice. See `Container.own`.
  owner: object | undefined

  /// @internal
  #watchers: Array<(value: T) => unknown> = []

  /// @internal
  #value: T

  /// @internal
  #hasValue: boolean

  /// @internal
  #emit = () => {
    this.#watchers.forEach((watcher) => watcher(this.#value))
  }

  /// @internal
  #read = (): T => {
    if (!this.#hasValue)
      throw sliceNotReady(this.type.name, this.type.ready?.name)
    return this.#value
  }

  /// @internal
  constructor(
    container: SliceMap,
    value: T,
    type: SliceType<T, N>,
    hasValue = true
  ) {
    this.type = type
    this.#value = value
    this.#hasValue = hasValue
    container.set(type.id, this)
  }

  /// Whether the slice has a value. It is `false` only for a slice of a
  /// type from `createLazySlice` that no plugin gave a value yet.
  get hasValue() {
    return this.#hasValue
  }

  /// Add a watcher for changes in the slice.
  /// Returns a function to remove the watcher.
  on(watcher: (value: T) => unknown) {
    this.#watchers.push(watcher)
    return () => {
      this.#watchers = this.#watchers.filter((w) => w !== watcher)
    }
  }

  /// Add a one-time watcher for changes in the slice.
  /// The watcher will be removed after it is called.
  /// Returns a function to remove the watcher.
  once(watcher: (value: T) => unknown) {
    const off = this.on((value) => {
      watcher(value)
      off()
    })
    return off
  }

  /// Remove a watcher.
  off(watcher: (value: T) => unknown) {
    this.#watchers = this.#watchers.filter((w) => w !== watcher)
  }

  /// Remove all watchers.
  offAll() {
    this.#watchers = []
  }

  /// Set the value of the slice.
  set = (value: T) => {
    this.#value = value
    this.#hasValue = true
    this.#emit()
  }

  /// Get the value of the slice.
  /// It throws for a slice from `createLazySlice` that has no value yet.
  get = () => this.#read()

  /// Update the value of the slice with a callback.
  /// It throws for a slice from `createLazySlice` that has no value yet.
  update = (updater: (prev: T) => T) => {
    this.#value = updater(this.#read())
    this.#emit()
  }
}

/// Slice type can be used to create slices in different containers.
export class SliceType<T = any, N extends string = string> {
  /// The unique id of the slice type.
  readonly id: symbol
  /// The name of the slice type.
  readonly name: N
  /// @internal
  readonly _typeInfo: () => T
  /// @internal
  readonly _defaultValue: T
  /// Whether a slice of this type starts without a value. See
  /// `createLazySlice`.
  readonly lazy: boolean
  /// The timer to wait for before a slice of this type has a value, when
  /// the type is lazy and its creator named one.
  readonly ready?: TimerType

  /// Create a slice type with a default value and a name.
  /// The name should be unique in the container.
  constructor(value: T, name: N, lazy?: { ready?: TimerType }) {
    this.id = Symbol(`Context-${name}`)
    this.name = name
    this._defaultValue = value
    this.lazy = lazy != null
    this.ready = lazy?.ready
    this._typeInfo = (): T => {
      throw ctxCallOutOfScope()
    }
  }

  /// Create a slice with a container.
  /// You can also pass a value to override the default value.
  /// Without a value, a slice of a lazy type has no value.
  create(container: SliceMap, value?: T): Slice<T, N> {
    if (value !== undefined) return new Slice(container, value, this)

    return new Slice(container, this._defaultValue, this, !this.lazy)
  }
}

/// Create a slice type with a default value and a name.
/// This is equivalent to `new SliceType(value, name)`.
export const createSlice = <T = any, N extends string = string>(
  value: T,
  name: N
) => new SliceType(value, name)

/// Create a slice type that has no default value. A slice of this type
/// has no value until a plugin sets one, and to read it before that
/// throws. Use it for a value that only exists when the editor runs, such
/// as the editor view, so that no placeholder stands in for it.
///
/// `ready` is the timer that is done when the value is there. The error
/// names it.
///
/// ```typescript
/// const viewCtx = createLazySlice<EditorView, 'view'>('view', ViewReady)
///
/// ctx.inject(viewCtx) // no value
/// ctx.get(viewCtx) // throws: wait for "ViewReady"
/// ctx.set(viewCtx, view)
/// ctx.get(viewCtx) // the view
/// ```
export const createLazySlice = <T = any, N extends string = string>(
  name: N,
  ready?: TimerType
) => new SliceType<T, N>(undefined as T, name, { ready })
