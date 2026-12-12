import type { CtxRunner, MilkdownPlugin, Telemetry } from '@milkdown/ctx'

import { Clock, Container, Ctx } from '@milkdown/ctx'

import type { Config } from '../internal-plugin'

import {
  commands,
  config,
  editorState,
  editorView,
  init,
  keymap,
  parser,
  pasteRule,
  schema,
  serializer,
} from '../internal-plugin'
import { noEditorView } from '../internal-plugin/editor-view'

/// The status of the editor.
export enum EditorStatus {
  /// The editor is not initialized.
  Idle = 'Idle',
  /// The editor is creating.
  OnCreate = 'OnCreate',
  /// The editor has been created and ready to use.
  Created = 'Created',
  /// The editor is destroying.
  OnDestroy = 'OnDestroy',
  /// The editor has been destroyed.
  Destroyed = 'Destroyed',
}

/// Type for the callback called when editor status changed.
export type OnStatusChange = (status: EditorStatus) => void

type EditorPluginStore = Map<
  MilkdownPlugin,
  {
    ctx: Ctx | undefined
    handler: CtxRunner | undefined
    cleanup: ReturnType<CtxRunner>
  }
>

/// The milkdown editor class.
export class Editor {
  /// Create a new editor instance.
  static make() {
    return new Editor()
  }

  /// @internal
  #enableInspector = false
  /// @internal
  #enableView = true
  /// @internal
  #status = EditorStatus.Idle
  /// @internal
  #configureList: Config[] = []
  /// @internal
  #onStatusChange: OnStatusChange = () => undefined

  /// @internal
  readonly #container = new Container()
  /// @internal
  readonly #clock = new Clock()

  /// @internal
  readonly #usrPluginStore: EditorPluginStore = new Map()

  /// @internal
  readonly #sysPluginStore: EditorPluginStore = new Map()

  /// @internal
  /// The teardown that is running, if there is one. It never rejects.
  #tearingDown: Promise<void> | undefined

  /// @internal
  /// The create that starts when the teardown ends: the last one that
  /// was asked for. A destroy that is asked for in that time clears it,
  /// and no create starts.
  #waitingCreate: object | undefined

  /// @internal
  readonly #ctx = new Ctx(this.#container, this.#clock)

  /// @internal
  readonly #loadInternal = (onConfigError: (reason: unknown) => void) => {
    const configPlugin = config(async (ctx) => {
      // Every config runs to its end, also when another one fails. A config
      // that is still running must not write to the ctx of a later create.
      let failed: { reason: unknown } | undefined
      await Promise.all(
        this.#configureList.map(async (fn) => {
          try {
            await fn(ctx)
          } catch (reason) {
            failed ??= { reason }
            // The create must know this error now. The other configs can
            // end after a plugin that waits for this one timed out.
            onConfigError(reason)
          }
        })
      )
      if (failed) throw failed.reason
    })
    const internalPlugins = [
      schema,
      parser,
      serializer,
      commands,
      keymap,
      pasteRule,
      editorState,
      this.#enableView ? editorView : noEditorView,
      init(this),
      configPlugin,
    ]
    this.#prepare(internalPlugins, this.#sysPluginStore)
  }

  /// @internal
  readonly #prepare = (plugins: MilkdownPlugin[], store: EditorPluginStore) => {
    plugins.forEach((plugin) => {
      const ctx = this.#ctx.produce(
        this.#enableInspector ? plugin.meta : undefined
      )
      const handler = plugin(ctx)
      store.set(plugin, { ctx, handler, cleanup: undefined })
    })
  }

  /// @internal
  readonly #cleanup = async (plugins: MilkdownPlugin[], remove = false) => {
    // Every cleanup runs to its end, also when another one fails. The first
    // error is thrown after that.
    const results = await Promise.allSettled(
      [plugins].flat().map(async (plugin) => {
        const loader = this.#usrPluginStore.get(plugin)
        const cleanup = loader?.cleanup
        if (remove) this.#usrPluginStore.delete(plugin)
        else
          this.#usrPluginStore.set(plugin, {
            ctx: undefined,
            handler: undefined,
            cleanup: undefined,
          })

        if (typeof cleanup === 'function') return cleanup()

        return cleanup
      })
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
  }

  /// @internal
  readonly #cleanupInternal = async () => {
    // Every cleanup runs to its end, also when another one fails. The first
    // error is thrown after that.
    const results = await Promise.allSettled(
      [...this.#sysPluginStore.entries()].map(async ([_, { cleanup }]) => {
        if (typeof cleanup === 'function') return cleanup()

        return cleanup
      })
    )
    this.#sysPluginStore.clear()
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
  }

  /// @internal
  readonly #setStatus = (status: EditorStatus) => {
    this.#status = status
    this.#onStatusChange(status)
  }

  /// @internal
  readonly #loadPluginInStore = (store: EditorPluginStore) => {
    return [...store.entries()].map(async ([key, loader]) => {
      const { ctx, handler } = loader
      if (!handler) return

      const cleanup = await handler()

      store.set(key, { ctx, handler, cleanup })
    })
  }

  /// Get the ctx of the editor.
  get ctx() {
    return this.#ctx
  }

  /// Get the status of the editor.
  get status() {
    return this.#status
  }

  /// Enable the inspector for the editor.
  /// You can also pass `false` to disable the inspector.
  readonly enableInspector = (enable = true) => {
    this.#enableInspector = enable

    return this
  }

  /// Enable or disable the editor view. It is enabled by default.
  /// You can pass `false` to create the editor without a view and
  /// without touching the DOM, for example on a server.
  ///
  /// Without a view, `editorStateCtx`, `schemaCtx`, `parserCtx` and
  /// `serializerCtx` are available, and `EditorViewReady` is still
  /// resolved. `editorViewCtx` and `rootDOMCtx` are not injected: a plugin
  /// that reads them throws, and node views and mark views are never
  /// created. Plugins that need a view are not supported without one.
  ///
  /// Commands are registered, and `commandsCtx` can `get` them. To run a
  /// command with `call`, `inline` or a chain, the editor needs a view.
  ///
  /// The flag is read when the editor is created.
  readonly enableView = (enable = true) => {
    this.#enableView = enable

    return this
  }

  /// Subscribe to the status change event for the editor.
  /// The new subscription will replace the old one.
  readonly onStatusChange = (onChange: OnStatusChange) => {
    this.#onStatusChange = onChange
    return this
  }

  /// Add a config for the editor.
  readonly config = (configure: Config) => {
    this.#configureList.push(configure)
    return this
  }

  /// Remove a config for the editor.
  readonly removeConfig = (configure: Config) => {
    this.#configureList = this.#configureList.filter((x) => x !== configure)
    return this
  }

  /// Use a plugin or a list of plugins for the editor.
  readonly use = (plugins: MilkdownPlugin | readonly MilkdownPlugin[]) => {
    const _plugins = [plugins].flat()
    _plugins.flat().forEach((plugin) => {
      this.#usrPluginStore.set(plugin, {
        ctx: undefined,
        handler: undefined,
        cleanup: undefined,
      })
    })

    if (this.#status === EditorStatus.Created)
      this.#prepare(_plugins, this.#usrPluginStore)

    return this
  }

  /// Remove a plugin or a list of plugins from the editor.
  readonly remove = async (
    plugins: MilkdownPlugin | readonly MilkdownPlugin[]
  ): Promise<Editor> => {
    if (this.#status === EditorStatus.OnCreate) {
      console.warn(
        '[Milkdown]: You are trying to remove plugins when the editor is creating, this is not recommended, please check your code.'
      )
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(this.remove(plugins))
        }, 50)
      })
    }

    await this.#cleanup([plugins].flat(), true)
    return this
  }

  /// Create the editor with current config and plugins.
  /// If the editor is already created, it will be recreated.
  /// If the editor is being destroyed, the create starts when that ends.
  /// A destroy that is asked for while the create waits takes it back.
  /// The same holds for a create that destroys a created editor first.
  /// When a plugin fails, the plugins that did load are cleaned up, the
  /// status becomes `Destroyed`, and the returned promise rejects with the
  /// error. The editor can be created again.
  readonly create = async (): Promise<Editor> => {
    if (this.#status === EditorStatus.OnCreate) return this

    // A teardown that is still running reads the records of the plugins
    // and writes the status when it ends. A create that starts before
    // that loses its records and its status to it.
    if (this.#status === EditorStatus.Created || this.#tearingDown) {
      const request = {}
      this.#waitingCreate = request
      try {
        if (this.#status === EditorStatus.Created) await this.destroy()
        while (this.#tearingDown) await this.#tearingDown
      } catch (error) {
        if (this.#waitingCreate === request) this.#waitingCreate = undefined
        throw error
      }
      // It is another one when a later create waited too, and none when
      // a destroy was asked for in the meantime.
      if (this.#waitingCreate !== request) return this
      this.#waitingCreate = undefined
      // A create that did not have to wait was the first to go on. Read
      // the status with the getter: the checks above made the type too
      // narrow.
      if (this.status === EditorStatus.OnCreate) return this
    }

    this.#setStatus(EditorStatus.OnCreate)

    // The first failure in time order is the one to report. A plugin that
    // waits for a failed plugin times out later.
    let failed: { reason: unknown } | undefined
    const fail = (reason: unknown) => {
      failed ??= { reason }
    }
    const track = (loading: Promise<void>) => loading.catch(fail)

    try {
      this.#loadInternal(fail)
      this.#prepare([...this.#usrPluginStore.keys()], this.#usrPluginStore)

      // Every plugin runs to its end, also when another one fails. Only
      // then is it known which cleanups there are.
      await Promise.all(
        [
          this.#loadPluginInStore(this.#sysPluginStore),
          this.#loadPluginInStore(this.#usrPluginStore),
        ]
          .flat()
          .map(track)
      )
    } catch (reason) {
      // A plugin can also fail when it is prepared.
      fail(reason)
    }

    if (failed) {
      try {
        await this.#teardown()
      } catch {
        // The error of the create is the one to report.
      }
      throw failed.reason
    }

    this.#setStatus(EditorStatus.Created)
    return this
  }

  /// @internal
  readonly #teardown = async (clearPlugins = false): Promise<void> => {
    // It is there before the teardown starts: a status callback can ask
    // for a create. It never rejects: the error is for the one that asked
    // for the teardown, not for the one that waits for it.
    let end = () => {}
    const ended = new Promise<void>((resolve) => {
      end = resolve
    })
    this.#tearingDown = ended
    try {
      await this.#runTeardown(clearPlugins)
    } finally {
      this.#tearingDown = undefined
      end()
    }
  }

  /// @internal
  readonly #runTeardown = async (clearPlugins: boolean) => {
    this.#setStatus(EditorStatus.OnDestroy)
    let failed: { reason: unknown } | undefined
    try {
      await this.#cleanup([...this.#usrPluginStore.keys()], clearPlugins)
    } catch (reason) {
      failed = { reason }
    }
    // Also when the cleanup of a user plugin fails. The view and the
    // slices of the internal plugins must not outlive the editor. They go
    // last, since the cleanup of a user plugin can read them.
    try {
      await this.#cleanupInternal()
    } catch (reason) {
      failed = { reason }
    }
    // Also when an internal cleanup fails, which the one of the view does
    // when a node view throws in its `destroy`. The error of a cleanup is
    // the one to report, not one of the status callback.
    try {
      this.#setStatus(EditorStatus.Destroyed)
    } catch (reason) {
      failed ??= { reason }
    }
    if (failed) throw failed.reason
  }

  /// Destroy the editor.
  /// If you want to clear all plugins, set `clearPlugins` to `true`.
  /// When the cleanup of a plugin fails, the editor is still destroyed, and
  /// the returned promise rejects with that error.
  readonly destroy = (clearPlugins = false): Promise<Editor> =>
    this.#destroy(clearPlugins, false)

  /// @internal
  readonly #destroy = async (
    clearPlugins: boolean,
    asksAgain: boolean
  ): Promise<Editor> => {
    if (
      this.#status === EditorStatus.Destroyed ||
      this.#status === EditorStatus.OnDestroy
    ) {
      // A destroy that asks again is older than a create that waits now,
      // so it does not take that create back.
      if (!asksAgain) this.#waitingCreate = undefined
      return this
    }

    if (this.#status === EditorStatus.OnCreate) {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(this.#destroy(clearPlugins, true))
        }, 50)
      })
    }

    if (clearPlugins) this.#configureList = []

    await this.#teardown(clearPlugins)

    return this
  }

  /// Call an action with the ctx of the editor.
  /// This method should be used after the editor is created.
  readonly action = <T>(action: (ctx: Ctx) => T) => action(this.#ctx)

  /// Get inspections of plugins in editor. Make sure you have enabled inspector
  /// by `editor.enableInspector()` before calling this method.
  readonly inspect = (): Telemetry[] => {
    if (!this.#enableInspector) {
      console.warn(
        '[Milkdown]: You are trying to collect inspection when inspector is disabled, please enable inspector by `editor.enableInspector()` first.'
      )
      return []
    }
    return [...this.#sysPluginStore.values(), ...this.#usrPluginStore.values()]
      .map(({ ctx }) => ctx?.inspector?.read())
      .filter((x): x is Telemetry => Boolean(x))
  }
}
