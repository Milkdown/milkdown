import type { CtxRunner, MilkdownPlugin } from '@milkdown/ctx'

import { Clock, Container, Ctx } from '@milkdown/ctx'
import { lifecycleWaitTimeout } from '@milkdown/exception'

import type { Config } from '../boot'
import type { EditorDescription } from './description'
import type { InspectEvent, Inspection } from './recorder'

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
  noEditorView,
} from '../boot'
import { commandsCtx, schemaCtx } from '../service'
import { describePlugin } from './description'
import { explainFailure, type Origin } from './failure'
import { Recorder } from './recorder'

/// How long a create, a destroy or a remove waits for the create or the
/// destroy that is running, in milliseconds. One that waits longer
/// rejects. That is a way out for a plugin that waits for its own editor.
const lifecycleWaitLimit = 10_000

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
    /// The owner of what this preparation of the plugin added to the ctx.
    /// Each preparation has its own, so that the release of an old one
    /// does not remove what a new one added.
    owner: object | undefined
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
  /// The create that is running, if there is one. It never rejects.
  #creating: Promise<void> | undefined

  /// @internal
  /// What was asked for last, a create or a destroy. A create that had
  /// to wait gives way when it is no longer that.
  #asked: object | undefined

  /// @internal
  /// The create that was asked for last. A destroy that had to wait
  /// gives way when a create was asked for in the meantime. Another
  /// destroy does not make it give way: one of the two destroys.
  #askedCreate: object | undefined

  /// @internal
  /// A promise that rejects when a wait takes too long. `stop` is to be
  /// called when the wait has ended.
  readonly #limit = (
    waiting: 'create' | 'destroy' | 'remove',
    waitsFor: 'create' | 'destroy'
  ) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(lifecycleWaitTimeout(waiting, waitsFor, lifecycleWaitLimit))
      }, lifecycleWaitLimit)
    })
    // It is raced with what is waited for. Without a race, nobody
    // takes the rejection.
    expired.catch(() => undefined)
    return { expired, stop: () => clearTimeout(timer) }
  }

  /// @internal
  /// Run a destroy or a remove that waits for the create first. When
  /// the wait takes too long, the promise rejects, and the work still
  /// goes on: an editor that is to be destroyed must not stay because
  /// its create was slow. `work` calls `waited` when its wait has ended.
  readonly #afterCreate = async <T>(
    waiting: 'destroy' | 'remove',
    work: (waited: () => void) => Promise<T>
  ): Promise<T> => {
    const limit = this.#limit(waiting, 'create')
    let gaveUp = false
    const working = work(limit.stop)
    working.catch((error) => {
      // Nobody waits for it anymore.
      if (gaveUp) console.error(error)
    })
    try {
      return await Promise.race([working, limit.expired])
    } catch (error) {
      gaveUp = true
      throw error
    } finally {
      limit.stop()
    }
  }

  /// @internal
  readonly #ctx = new Ctx(this.#container, this.#clock)

  /// @internal
  /// The owner of the slices and the timers that a config injects.
  readonly #configOwner = {}

  /// @internal
  /// The owners that can have slices and timers in the ctx: each
  /// preparation of a plugin, and the configs.
  readonly #owners = new Set<object>()

  /// @internal
  /// The removals of plugins that are running. None of them rejects.
  readonly #removing = new Set<Promise<void>>()

  /// @internal
  /// Call `fn` with `owner` as the owner of each slice and each timer
  /// that the synchronous part of `fn` adds to the ctx.
  readonly #own = <T>(owner: object, fn: () => T): T => {
    this.#owners.add(owner)
    return this.#container.own(owner, () => this.#clock.own(owner, fn))
  }

  /// @internal
  /// Remove the slices and the timers that the owners did not remove.
  readonly #release = (owners: ReadonlySet<object>) => {
    // The owner did not remove these with its ctx, so no ctx told the
    // recorder. The recorder is told after the removal: a listener must
    // not find a slice that the event says is removed.
    const removed: [id: number, type: 'remove' | 'clear', name: string][] = []
    if (this.#enableInspector) {
      const find = (
        type: 'remove' | 'clear',
        item: { owner: object | undefined; type: { name: string } }
      ) => {
        if (!item.owner || !owners.has(item.owner)) return
        const id = this.#ownerIds.get(item.owner)
        if (id !== undefined) removed.push([id, type, item.type.name])
      }
      this.#container.sliceMap.forEach((slice) => find('remove', slice))
      this.#clock.store.forEach((timer) => find('clear', timer))
    }
    this.#container.release(owners)
    this.#clock.release(owners)
    owners.forEach((owner) => this.#owners.delete(owner))
    removed.forEach((event) => this.#recorder.record(...event))
  }

  /// @internal
  readonly #recorder = new Recorder()

  /// @internal
  /// The id of each plugin in this editor, for the inspector.
  readonly #ids = new WeakMap<MilkdownPlugin, number>()

  /// @internal
  #nextId = 0

  /// @internal
  /// The id of the plugin of each owner, for the inspector.
  readonly #ownerIds = new WeakMap<object, number>()

  /// @internal
  readonly #idOf = (plugin: MilkdownPlugin): number => {
    const known = this.#ids.get(plugin)
    if (known !== undefined) return known

    const id = this.#nextId++
    this.#ids.set(plugin, id)
    return id
  }

  /// @internal
  /// Resume the clock after the configs, and keep the time for the
  /// inspector.
  readonly #resumeClock = () => {
    this.#clock.resume()
    if (this.#enableInspector) this.#recorder.resume()
  }

  /// @internal
  /// The plugins that failed with each error, in a create or in a use.
  /// A timer rejects each plugin that waits for it with the same error.
  readonly #failures = new Map<unknown, MilkdownPlugin[]>()

  /// @internal
  readonly #blame = (reason: unknown, plugin: MilkdownPlugin) => {
    const plugins = this.#failures.get(reason)
    if (plugins) plugins.push(plugin)
    else this.#failures.set(reason, [plugin])
  }

  /// @internal
  /// Find where a slice or a timer comes from. See `Origin`.
  readonly #origin = (kind: 'slice' | 'timer', name: string): Origin => {
    const item =
      kind === 'timer'
        ? [...this.#clock.store.values()].find((x) => x.type.name === name)
        : this.#container.has(name)
          ? this.#container.get(name)
          : undefined
    if (!item) return null

    const { owner } = item
    if (!owner) return undefined
    if (owner === this.#configOwner) return 'config'

    const records = [...this.#sysPluginStore, ...this.#usrPluginStore]
    return records.find(([, record]) => record.owner === owner)?.[0]
  }

  /// @internal
  /// Add the plugins to an error of a plugin. It must run before the
  /// teardown, which removes the slices and the timers.
  readonly #explain = (reason: unknown): unknown =>
    explainFailure(reason, this.#failures.get(reason) ?? [], this.#origin)

  /// @internal
  readonly #loadInternal = (onConfigError: (reason: unknown) => void) => {
    const configPlugin = config(async (ctx) => {
      // Every config runs to its end, also when another one fails. A config
      // that is still running must not write to the ctx of a later create.
      let failed: { reason: unknown } | undefined
      await Promise.all(
        this.#configureList.map(async (fn) => {
          try {
            await this.#own(this.#configOwner, () => fn(ctx))
          } catch (reason) {
            failed ??= { reason }
            // The create must know this error now. The other configs can
            // end after a plugin that waits for this one timed out.
            onConfigError(reason)
          }
        })
      )
      // The configs are done. The plugins that wait for a timer have their
      // usual time from now on.
      this.#resumeClock()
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
    ]
    this.#prepare(internalPlugins, this.#sysPluginStore)
    // The clock is paused while the configs run, and it resumes when they
    // end. A wait of a config must thus count at once. If not, a config
    // that waits for a timer that is never done would never end.
    this.#ownerIds.set(this.#configOwner, this.#idOf(configPlugin))
    this.#prepare([configPlugin], this.#sysPluginStore, true)
  }

  /// @internal
  readonly #prepare = (
    plugins: MilkdownPlugin[],
    store: EditorPluginStore,
    waitsNow = false
  ) => {
    plugins.forEach((plugin) => {
      const id = this.#idOf(plugin)
      const ctx = this.#ctx.produce(
        this.#enableInspector ? plugin.meta : undefined,
        waitsNow,
        this.#enableInspector ? this.#recorder.observe(id) : undefined
      )
      const owner = {}
      this.#ownerIds.set(owner, id)
      let handler: CtxRunner
      try {
        handler = this.#own(owner, () => plugin(ctx))
      } catch (error) {
        // The setup can inject a slice and then throw. No record gets
        // this owner, so nothing would release it before the teardown.
        this.#release(new Set([owner]))
        this.#blame(error, plugin)
        throw error
      }
      store.set(plugin, { ctx, handler, cleanup: undefined, owner })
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
            owner: undefined,
          })

        if (typeof cleanup === 'function') return cleanup()

        return cleanup
      })
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
  }

  /// @internal
  /// Clean up the plugins and forget them. What a plugin left in the ctx
  /// goes away too, also when a cleanup fails.
  readonly #remove = async (plugins: MilkdownPlugin[]) => {
    // Read before the cleanup, which forgets the records. A plugin that
    // is used again while its cleanup runs gets a new owner, and that
    // one is not released here.
    const owners = new Set<object>()
    plugins.forEach((plugin) => {
      const owner = this.#usrPluginStore.get(plugin)?.owner
      if (owner) owners.add(owner)
    })
    const removal = this.#cleanup(plugins, true).finally(() => {
      // In a teardown, the cleanup of another plugin can still read
      // these slices. The teardown releases each owner at its end.
      if (!this.#tearingDown) this.#release(owners)
    })
    // A teardown waits for it, so that it does not release what the
    // cleanup still reads.
    const settled = removal.then(
      () => undefined,
      () => undefined
    )
    this.#removing.add(settled)
    try {
      await removal
    } finally {
      this.#removing.delete(settled)
    }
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
      const { handler } = loader
      if (!handler) return

      let cleanup: Awaited<ReturnType<CtxRunner>>
      try {
        cleanup = await handler()
      } catch (error) {
        this.#blame(error, key)
        throw error
      }

      store.set(key, { ...loader, cleanup })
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
  ///
  /// Call it before the create. The inspector must see the plugins from
  /// their start, so a call while the editor is being created, or after
  /// that, does nothing and gives a warning.
  readonly enableInspector = (enable = true) => {
    if (
      this.#status === EditorStatus.OnCreate ||
      this.#status === EditorStatus.Created
    ) {
      console.warn(
        '[Milkdown]: The inspector cannot be changed after the create of the editor started. Call `editor.enableInspector()` before `editor.create()`.'
      )
      return this
    }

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
  /// A plugin that the editor already prepared or loaded is not used again:
  /// it keeps its state and its cleanup.
  readonly use = (plugins: MilkdownPlugin | readonly MilkdownPlugin[]) => {
    // A record with a handler is prepared, is loading or is loaded. A new
    // record in its place would lose the cleanup of the plugin.
    const _plugins = [...new Set([plugins].flat())].filter(
      (plugin) => !this.#usrPluginStore.get(plugin)?.handler
    )
    _plugins.forEach((plugin) => {
      // The ids have the order in which the plugins are used.
      this.#idOf(plugin)
      this.#usrPluginStore.set(plugin, {
        ctx: undefined,
        handler: undefined,
        cleanup: undefined,
        owner: undefined,
      })
    })

    if (this.#status === EditorStatus.Created) {
      try {
        this.#prepare(_plugins, this.#usrPluginStore)
      } catch (error) {
        throw this.#explain(error)
      } finally {
        this.#failures.clear()
      }
    }

    return this
  }

  /// Remove a plugin or a list of plugins from the editor.
  /// If the editor is being created, the remove starts when that ends.
  /// When it waits for more than 10 seconds, the returned promise
  /// rejects. The plugins are still removed when the create ends.
  readonly remove = async (
    plugins: MilkdownPlugin | readonly MilkdownPlugin[]
  ): Promise<Editor> => {
    if (this.#status !== EditorStatus.OnCreate) {
      await this.#remove([plugins].flat())
      return this
    }

    console.warn(
      '[Milkdown]: You are trying to remove plugins when the editor is creating, this is not recommended, please check your code.'
    )
    return this.#afterCreate('remove', async (waited) => {
      while (this.#creating) await this.#creating
      waited()
      await this.#remove([plugins].flat())
      return this
    })
  }

  /// Create the editor with current config and plugins.
  /// If the editor is already created, it will be recreated.
  /// If the editor is being destroyed, the create starts when that ends.
  /// When a create has to wait and a destroy or another create is asked
  /// for in that time, the last one that was asked for is the one that
  /// counts: this one comes back and does not create the editor.
  /// A create that waits for more than 10 seconds rejects, and does not
  /// create the editor. A plugin must not await the create, the destroy
  /// or the remove of its own editor while it loads or cleans up: it
  /// would wait for itself, and this limit is the only way out.
  /// When a plugin fails, the plugins that did load are cleaned up, the
  /// status becomes `Destroyed`, and the returned promise rejects with the
  /// error. The editor can be created again.
  /// For an error of the editor itself, such as a timer that is not done
  /// in time or a slice that is not found, the error says which plugins
  /// failed and, when the editor knows it, which plugin the timer or the
  /// slice comes from. The error of the plugin is the `cause`.
  readonly create = async (): Promise<Editor> => {
    const request = {}
    this.#asked = request
    this.#askedCreate = request

    if (this.#status === EditorStatus.OnCreate) return this

    if (this.#status === EditorStatus.Created) await this.#teardown()

    // A teardown that is still running reads the records of the plugins
    // and writes the status when it ends. A create that starts before
    // that loses its records and its status to it.
    if (this.#tearingDown) {
      const limit = this.#limit('create', 'destroy')
      try {
        while (this.#tearingDown)
          await Promise.race([this.#tearingDown, limit.expired])
      } finally {
        limit.stop()
      }
    }

    if (this.#asked !== request) return this

    // It is there before the create starts: a status callback can ask
    // for a destroy.
    let end = () => {}
    const creating = new Promise<void>((resolve) => {
      end = resolve
    })
    this.#creating = creating

    // The first failure in time order is the one to report. A plugin that
    // waits for a failed plugin times out later.
    let failed: { reason: unknown } | undefined
    const fail = (reason: unknown) => {
      failed ??= { reason }
    }
    const track = (loading: Promise<void>) => loading.catch(fail)

    try {
      this.#setStatus(EditorStatus.OnCreate)

      try {
        // A config is code of the user and can take as long as it needs,
        // for example to load the document. The waits of the plugins start
        // now, and their timeouts must not count that time. The clock
        // resumes when the configs are done.
        this.#clock.pause()
        if (this.#enableInspector) this.#recorder.start()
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
      } finally {
        // When a plugin fails while it is prepared, the configs do not run.
        this.#resumeClock()
      }

      if (failed) {
        // The teardown removes the slices and the timers that the error
        // is explained with.
        const error = this.#explain(failed.reason)
        try {
          await this.#teardown()
        } catch {
          // The error of the create is the one to report.
        }
        throw error
      }

      this.#setStatus(EditorStatus.Created)
      return this
    } finally {
      // The ones that wait go on when the editor is created, or when a
      // create that failed is cleaned up. A create that waited for that
      // cleanup has started by now: its promise is not the one to clear.
      if (this.#creating === creating) this.#creating = undefined
      this.#failures.clear()
      end()
    }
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
    let failed: { reason: unknown } | undefined
    let statusFailed: { reason: unknown } | undefined
    // The cleanups run also when the status callback throws. Without
    // them, the view and the slices would stay, and the next create
    // would find them in its way.
    try {
      this.#setStatus(EditorStatus.OnDestroy)
    } catch (reason) {
      statusFailed = { reason }
    }
    try {
      await this.#cleanup([...this.#usrPluginStore.keys()], clearPlugins)
    } catch (reason) {
      failed = { reason }
    }
    // A removal that started before the teardown can still run its
    // cleanups. They can read the ctx, so they end first. Their errors
    // are for the ones that asked for the removals.
    await Promise.all(this.#removing)
    // Also when the cleanup of a user plugin fails. The view and the
    // slices of the internal plugins must not outlive the editor. They go
    // last, since the cleanup of a user plugin can read them.
    try {
      await this.#cleanupInternal()
    } catch (reason) {
      failed = { reason }
    }
    // Each cleanup has run by now, and a cleanup can read a slice of
    // another plugin. What the plugins and the configs did not remove goes
    // away here, also after a create that failed.
    this.#release(new Set(this.#owners))
    // Also when an internal cleanup fails, which the one of the view does
    // when a node view throws in its `destroy`.
    try {
      this.#setStatus(EditorStatus.Destroyed)
    } catch (reason) {
      statusFailed ??= { reason }
    }
    // The error of a cleanup is the one to report, not one of the status
    // callback.
    failed ??= statusFailed
    if (failed) throw failed.reason
  }

  /// Destroy the editor.
  /// If you want to clear all plugins, set `clearPlugins` to `true`.
  /// If the editor is being created, the destroy starts when that ends.
  /// When a create is asked for in that time, the destroy comes back and
  /// the editor stays.
  /// When it waits for more than 10 seconds, the returned promise
  /// rejects. The editor is still destroyed when the create ends.
  /// When the cleanup of a plugin fails, the editor is still destroyed, and
  /// the returned promise rejects with that error.
  readonly destroy = async (clearPlugins = false): Promise<Editor> => {
    this.#asked = {}
    const askedCreate = this.#askedCreate

    const destroy = async () => {
      if (
        this.#status === EditorStatus.Destroyed ||
        this.#status === EditorStatus.OnDestroy
      )
        return this

      if (clearPlugins) this.#configureList = []

      await this.#teardown(clearPlugins)

      return this
    }

    // A destroy that is asked for while a create that failed is cleaned
    // up does not wait: it comes back at once, like in any teardown.
    if (this.#status !== EditorStatus.OnCreate) return destroy()

    return this.#afterCreate('destroy', async (waited) => {
      while (this.#creating) {
        await this.#creating
        // A create was asked for after this destroy. It can be running
        // by now, and it is not one to wait for.
        if (this.#askedCreate !== askedCreate) return this
      }
      waited()
      return destroy()
    })
  }

  /// Call an action with the ctx of the editor.
  /// This method should be used after the editor is created.
  readonly action = <T>(action: (ctx: Ctx) => T) => action(this.#ctx)

  /// Get what the editor has: the node types and the mark types of its
  /// schema, its commands and its plugins. See `EditorDescription`.
  ///
  /// Call it after the editor is created: the schema and the commands
  /// are not there before. It does not need the inspector.
  ///
  /// ```typescript
  /// const editor = await Editor.make().use(commonmark).create()
  /// const { nodes, commands } = editor.describe()
  /// // nodes: ['doc', 'paragraph', 'heading', ...]
  /// // commands: ['WrapInHeading', 'ToggleStrong', ...]
  /// ```
  readonly describe = (): EditorDescription => {
    const schema = this.#ctx.get(schemaCtx)
    const plugins = [
      ...this.#sysPluginStore.keys(),
      ...this.#usrPluginStore.keys(),
    ]

    return {
      nodes: Object.keys(schema.nodes),
      marks: Object.keys(schema.marks),
      commands: this.#ctx.get(commandsCtx).names(),
      plugins: plugins.flatMap(({ meta }) =>
        meta ? [describePlugin(meta)] : []
      ),
    }
  }

  /// Get what the plugins of the editor did with the ctx: which plugin
  /// injected or read each slice, which plugin recorded or waited for each
  /// timer, and when. A wait that did not end is there too, so the
  /// inspection of an editor whose create does not end shows which plugin
  /// waits for which timer.
  ///
  /// Enable the inspector with `editor.enableInspector()` before the
  /// create. Without it, the inspection is empty.
  ///
  /// The inspection has no value of a slice. Read one with
  /// `editor.inspectSlice`.
  readonly inspect = (): Inspection => {
    if (!this.#enableInspector) {
      console.warn(
        '[Milkdown]: You are trying to collect inspection when inspector is disabled, please enable inspector by `editor.enableInspector()` first.'
      )
      return {
        clockResumedAt: null,
        plugins: [],
        slices: [],
        timers: [],
        events: [],
      }
    }
    const plugins = [
      ...this.#sysPluginStore.keys(),
      ...this.#usrPluginStore.keys(),
    ]
    const slices = [...this.#container.sliceMap.values()]
    const timers = [...this.#clock.store.values()]
    return this.#recorder.read(
      plugins.map((plugin) => ({ id: this.#idOf(plugin), meta: plugin.meta })),
      {
        slices: new Set(slices.map((slice) => slice.type.name)),
        timers: new Map(timers.map((timer) => [timer.type.name, timer.status])),
      }
    )
  }

  /// Read the value that a slice has now, by the name of the slice. It
  /// gives `undefined` when the slice is not in the ctx, or when it has no
  /// value yet. It does not throw.
  ///
  /// The value is the one that the editor uses, not a copy. Do not keep
  /// it: it keeps the editor in memory.
  readonly inspectSlice = (name: string): unknown => {
    if (!this.#container.has(name)) return undefined

    const slice = this.#container.get(name)
    return slice.hasValue ? slice.get() : undefined
  }

  /// Call a function for each new event of the inspector. See
  /// `InspectEvent`. It gives a function that stops this.
  ///
  /// Enable the inspector with `editor.enableInspector()` before the
  /// create. Without it, there are no events.
  readonly onInspect = (
    listener: (event: InspectEvent) => void
  ): (() => void) => this.#recorder.listen(listener)
}
