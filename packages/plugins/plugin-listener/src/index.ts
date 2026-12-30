import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { Node as ProseNode } from '@milkdown/prose/model'
import type { EditorState, Selection, Transaction } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import {
  EditorViewReady,
  InitReady,
  SerializerReady,
  documentSerializerCtx,
  markdownSourceKey,
  prosePluginsCtx,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/core'
import { createSlice } from '@milkdown/ctx'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { debounce } from 'lodash-es'

/// What is known about the transactions behind one report.
export interface UpdateInfo {
  /// The origins of the reported transactions, each once, in the order they
  /// first appeared. `undefined` stands for a transaction without an origin.
  /// The origin of a transaction is its `transactionOriginMeta`, such as
  /// `remoteOrigin` for a change of a peer in collaboration.
  ///
  /// A transaction that a plugin appends, with `appendTransaction`,
  /// counts for the origin of the transaction that set the chain off,
  /// unless it names an origin itself. That is the first transaction of
  /// the chain, also when other appended transactions lie in between. So
  /// an origin tells who
  /// set the change off, not who made every part of it: the plugin can
  /// have changed the document further. To know whether the editor has
  /// the markdown that you gave it, compare the markdown.
  origins: readonly (string | undefined)[]
}

/// A listener of the updated event.
export type UpdatedListener = (
  ctx: Ctx,
  doc: ProseNode,
  prevDoc: ProseNode,
  info: UpdateInfo
) => void

/// A listener of the markdownUpdated event.
export type MarkdownUpdatedListener = (
  ctx: Ctx,
  markdown: string,
  prevMarkdown: string,
  info: UpdateInfo
) => void

/// A listener of the stateUpdated event.
export type StateUpdatedListener = (
  ctx: Ctx,
  state: EditorState,
  prevState: EditorState
) => void

/// The configuration of the listener plugin.
export interface ListenerConfig {
  /// Milliseconds to wait after the last change before `updated` and
  /// `markdownUpdated` are called. `0` calls them synchronously, right
  /// after the view has updated. Default: 200.
  debounce: number
}

/// The ctx key of the [listener config](#interface-listenerconfig). The
/// plugin reads it once, when the editor is created. Set it in
/// `editor.config`:
///
/// ```typescript
/// Editor.make().config((ctx) => {
///   ctx.set(listenerConfigCtx, { debounce: 0 })
/// })
/// ```
export const listenerConfigCtx = createSlice<ListenerConfig>(
  { debounce: 200 },
  'listenerConfig'
)

/// The dictionary of subscribers of each event.
export interface Subscribers {
  beforeMount: ((ctx: Ctx) => void)[]
  mounted: ((ctx: Ctx) => void)[]
  updated: UpdatedListener[]
  markdownUpdated: MarkdownUpdatedListener[]
  blur: ((ctx: Ctx) => void)[]
  focus: ((ctx: Ctx) => void)[]
  destroy: ((ctx: Ctx) => void)[]
  selectionUpdated: ((
    ctx: Ctx,
    selection: Selection,
    prevSelection: Selection | null
  ) => void)[]
  stateUpdated: StateUpdatedListener[]
}

/// The manager of listeners. It provides methods to subscribe to events.
export class ListenerManager {
  private beforeMountedListeners: Array<(ctx: Ctx) => void> = []
  private mountedListeners: Array<(ctx: Ctx) => void> = []
  private updatedListeners: UpdatedListener[] = []
  private selectionUpdatedListeners: Array<
    (ctx: Ctx, selection: Selection, prevDoc: Selection | null) => void
  > = []
  private markdownUpdatedListeners: MarkdownUpdatedListener[] = []
  private blurListeners: Array<(ctx: Ctx) => void> = []
  private focusListeners: Array<(ctx: Ctx) => void> = []
  private destroyListeners: Array<(ctx: Ctx) => void> = []
  private stateUpdatedListeners: StateUpdatedListener[] = []

  /// @internal
  /// Delivers the pending report. The plugin sets it when the editor is
  /// created and clears it when the editor is destroyed.
  flusher: (() => void) | null = null

  /// A getter for all [subscribers](#interface-subscribers). Do not call
  /// it directly.
  get listeners(): Subscribers {
    return {
      beforeMount: this.beforeMountedListeners,
      mounted: this.mountedListeners,
      updated: this.updatedListeners,
      markdownUpdated: this.markdownUpdatedListeners,
      blur: this.blurListeners,
      focus: this.focusListeners,
      destroy: this.destroyListeners,
      selectionUpdated: this.selectionUpdatedListeners,
      stateUpdated: this.stateUpdatedListeners,
    }
  }

  /// Subscribe to the beforeMount event.
  /// This event will be triggered before the editor is mounted.
  beforeMount = (fn: (ctx: Ctx) => void) => {
    this.beforeMountedListeners.push(fn)
    return this
  }

  /// Subscribe to the mounted event.
  /// This event will be triggered after the editor is mounted.
  mounted = (fn: (ctx: Ctx) => void) => {
    this.mountedListeners.push(fn)
    return this
  }

  /// Subscribe to the updated event. The event fires after the editor
  /// state updates and **the document changes**. The second parameter is
  /// the current document. The third parameter is the previous document.
  /// The fourth parameter tells where the changes came from, see
  /// [UpdateInfo](#interface-updateinfo).
  ///
  /// Changes are collected and reported together after
  /// `listenerConfigCtx.debounce` milliseconds without a change. A remote
  /// change does not make a change of this editor wait longer. A
  /// transaction with `addToHistory` set to `false` and no origin is not
  /// reported, and neither is one that a plugin appends to it: the history
  /// leaves both out in the same way. With an origin it is reported.
  ///
  /// In collaboration, the changes of the peers have the origin
  /// `remoteOrigin`, and the undo and redo of this editor have
  /// `historyOrigin`. Each peer reports the same change. To save a
  /// document one time, save it on the server, or skip the reports that
  /// have only `remoteOrigin`.
  ///
  /// Every listener is called, also when one before it throws. The first
  /// error is thrown again after the last listener has run.
  updated = (fn: UpdatedListener) => {
    this.updatedListeners.push(fn)
    return this
  }

  /// Subscribe to the markdownUpdated event. The event fires after the
  /// editor state updates and **the document changes**. The second
  /// parameter is the current markdown. The third parameter is the
  /// previous markdown. The fourth parameter tells where the changes came
  /// from, see [UpdateInfo](#interface-updateinfo).
  ///
  /// It is reported at the same time as the updated event.
  markdownUpdated(fn: MarkdownUpdatedListener) {
    this.markdownUpdatedListeners.push(fn)
    return this
  }

  /// Call the `updated` and `markdownUpdated` listeners now, synchronously,
  /// for the changes that wait to be reported. They are then not reported
  /// a second time when the wait is over. It does nothing when no change
  /// waits, and when the editor is not created or was destroyed. It can be
  /// called from inside a listener.
  ///
  /// Call it, for example, before saving, so the host has the latest
  /// markdown.
  flush() {
    this.flusher?.()
  }

  /// Subscribe to the blur event.
  /// This event will be triggered when the editor is blurred.
  blur(fn: (ctx: Ctx) => void) {
    this.blurListeners.push(fn)
    return this
  }

  /// Subscribe to the focus event.
  /// This event will be triggered when the editor is focused.
  focus(fn: (ctx: Ctx) => void) {
    this.focusListeners.push(fn)
    return this
  }

  /// Subscribe to the destroy event.
  /// This event will be triggered before the editor is destroyed.
  destroy(fn: (ctx: Ctx) => void) {
    this.destroyListeners.push(fn)
    return this
  }

  /// Subscribe to the selectionUpdated event.
  /// This event will be triggered when the editor selection is updated.
  selectionUpdated(
    fn: (
      ctx: Ctx,
      selection: Selection,
      prevSelection: Selection | null
    ) => void
  ) {
    this.selectionUpdatedListeners.push(fn)
    return this
  }

  /// Subscribe to the stateUpdated event. The event fires synchronously,
  /// right after the editor view has taken a new state, for every change
  /// of the state: the document, the selection, and the marks that are
  /// set for the next typed character. The second parameter is the new
  /// state. The third parameter is the state before.
  ///
  /// The view already shows the new state when the listener runs. So it is
  /// the event to refresh a toolbar from: read the state there, for
  /// example with `getCommonmarkFormat`.
  ///
  /// Like the other events, it does not fire for the first state of the
  /// editor, and not when the whole state is replaced or the plugins are
  /// reconfigured, for example by `replaceAll` with `flush`. Refresh by
  /// hand after such a call.
  ///
  /// A listener can dispatch. The listeners after it are then not called
  /// with the state that is no longer current: all listeners are called
  /// again, with the newest state. The state before is then the one of
  /// the call that was cut short.
  ///
  /// Every listener is called, also when one before it throws. The first
  /// error is thrown again after the last listener has run.
  stateUpdated(fn: StateUpdatedListener) {
    this.stateUpdatedListeners.push(fn)
    return this
  }
}

/// The ctx key of the listener manager. Call `ctx.get(listenerCtx)` to
/// get the [listener manager](#class-listenermanager).
export const listenerCtx = createSlice<ListenerManager>(
  new ListenerManager(),
  'listener'
)

/// The plugin key of the listener prosemirror plugin.
export const key = new PluginKey('MILKDOWN_LISTENER')

/// The listener plugin.
export const listener: MilkdownPlugin = (ctx) => {
  ctx.inject(listenerCtx, new ListenerManager())
  ctx.inject(listenerConfigCtx, { debounce: 200 })

  return async () => {
    await ctx.wait(InitReady)
    const listener = ctx.get(listenerCtx)
    const { listeners } = listener
    const { debounce: wait } = ctx.get(listenerConfigCtx)

    listeners.beforeMount.forEach((fn) => fn(ctx))

    await ctx.wait(SerializerReady)
    // The markdown sources of an editor state. A state is only read here,
    // after it is complete: inside `init` and `apply` the state is still
    // being built and may have no markdown sources yet.
    const sourcesOf = (state: EditorState | null) =>
      state ? markdownSourceKey.getState(state) : undefined
    // Serialize a document the way `getMarkdown` does. `state` is the editor
    // state that the document belongs to.
    const serialize = (doc: ProseNode, state: EditorState | null) =>
      ctx.get(documentSerializerCtx)(doc, sourcesOf(state))

    let prevDoc: ProseNode | null = null
    // The state right before the first change that is not reported yet.
    // It has the markdown sources that `prevDoc` was written with.
    let prevState: EditorState | null = null
    // The markdown of `prevDoc`. It is serialized when a listener first
    // needs it, not when the editor state is created.
    let prevMarkdown: {
      doc: ProseNode
      sources: ReturnType<typeof sourcesOf>
      markdown: string
    } | null = null
    let prevSelection: Selection | null = null
    let latestTr: Transaction | null = null
    let latestState: EditorState | null = null

    // The origins of the transactions that wait to be reported.
    let origins: (string | undefined)[] = []

    const deliver = () => {
      if (!latestTr) return
      const { doc } = latestTr
      const before = prevDoc
      const changed = !!before && !before.eq(doc)

      // Write the markdown before anything is taken as reported. If the
      // serializer throws, the changes still wait, and a later report or
      // `flush` tries again.
      let texts: { markdown: string; prevText: string } | null = null
      if (changed && listeners.markdownUpdated.length > 0) {
        const sources = sourcesOf(prevState)
        if (prevMarkdown?.doc !== before || prevMarkdown.sources !== sources)
          prevMarkdown = {
            doc: before,
            sources,
            markdown: serialize(before, prevState),
          }
        // A listener can change the sources, with `setMarkdownSource`.
        // Keep the ones that this markdown was written with.
        const written = sourcesOf(latestState)
        const markdown = serialize(doc, latestState)
        texts = { markdown, prevText: prevMarkdown.markdown }
        prevMarkdown = { doc, sources: written, markdown }
      }

      // Take what this report is about before a listener runs: a listener
      // can dispatch, and what it dispatches belongs to the next report.
      const info: UpdateInfo = { origins }
      prevDoc = doc
      latestTr = null
      latestState = null
      origins = []

      // A listener that throws must not keep the report from the ones
      // after it: the report is taken, and nobody gets it a second time.
      const errors: unknown[] = []
      const call = (fn: () => void) => {
        try {
          fn()
        } catch (error) {
          errors.push(error)
        }
      }

      if (changed)
        listeners.updated.forEach((fn) => {
          call(() => fn(ctx, doc, before, info))
        })

      if (texts) {
        const { markdown, prevText } = texts
        listeners.markdownUpdated.forEach((fn) => {
          call(() => fn(ctx, markdown, prevText, info))
        })
      }

      if (errors.length > 0) throw errors[0]
    }

    // A listener can cause another report: it can dispatch while there is
    // no wait, or call `flush`. That report is delivered after the current
    // one, so every listener sees the reports in order. An error does not
    // stop the reports that wait: with no wait nothing else would deliver
    // them. The first error is thrown again when all of them are out.
    let reporting = false
    let again = false
    const report = () => {
      if (reporting) {
        again = true
        return
      }
      reporting = true
      const errors: unknown[] = []
      try {
        do {
          again = false
          try {
            deliver()
          } catch (error) {
            errors.push(error)
          }
        } while (again)
      } finally {
        reporting = false
      }
      if (errors.length > 0) throw errors[0]
    }

    // With no wait the report is delivered from the `update` of the plugin
    // view below. `state.apply` is too early: the state is still being
    // built there, and a listener may dispatch.
    let isWaiting = false
    const debounced = debounce(() => {
      isWaiting = false
      report()
    }, wait)
    const schedule = () => {
      if (wait <= 0) return
      isWaiting = true
      debounced()
    }
    const cancel = () => {
      isWaiting = false
      debounced.cancel()
    }

    const flush = () => {
      cancel()
      report()
    }
    listener.flusher = flush

    // The state that the `stateUpdated` listeners saw last. A plugin view
    // sets it when it is made.
    let reportedState: EditorState | null = null
    let notifying = false
    const notifyState = (view: EditorView) => {
      // Called again while a round runs: a listener dispatched, or it
      // made the view update in another way. The round sees it below.
      if (notifying) return
      notifying = true
      const errors: unknown[] = []
      try {
        while (view.state !== reportedState) {
          const { state } = view
          const before = reportedState
          reportedState = state
          if (!before) break
          for (const fn of listeners.stateUpdated) {
            try {
              fn(ctx, state, before)
            } catch (error) {
              errors.push(error)
            }
            // The listener dispatched. Stop this round, and give all
            // listeners the newest state in a new round, so no listener
            // gets an older state after a newer one. Stop it as well
            // when the listener replaced the state or destroyed the view.
            if (view.state !== state || reportedState !== state) break
          }
        }
      } finally {
        notifying = false
      }
      if (errors.length > 0) throw errors[0]
    }

    const plugin = new Plugin({
      key,
      view: (editorView) => {
        // ProseMirror also recreates the plugin views when the plugins
        // are reconfigured. The view before cleared the flusher.
        listener.flusher = flush
        // A new plugin view starts from the state that the view has.
        // ProseMirror makes new plugin views when the plugins are
        // reconfigured, for example when the whole state is replaced.
        // Like the other events, `stateUpdated` does not report that.
        reportedState = editorView.state
        // The view before also cancelled the wait. A change that waits
        // still belongs to this state, else `init` dropped it.
        if (latestTr) schedule()
        return {
          update: (view) => {
            // A listener that throws must not keep the report back.
            const errors: unknown[] = []
            try {
              notifyState(view)
            } catch (error) {
              errors.push(error)
            }
            try {
              // A listener can have destroyed the view, or replaced the
              // state with one that this plugin is not a part of. What
              // waits is then for nobody.
              const active = !view.isDestroyed && key.get(view.state) === plugin
              if (wait <= 0 && active) report()
            } catch (error) {
              errors.push(error)
            }
            if (errors.length > 0) throw errors[0]
          },
          destroy: () => {
            cancel()
            // A round that still runs must not go on for a state that
            // this plugin is no longer a part of.
            reportedState = null
            if (listener.flusher === flush) listener.flusher = null
            listeners.destroy.forEach((fn) => fn(ctx))
          },
        }
      },
      props: {
        handleDOMEvents: {
          focus: () => {
            listeners.focus.forEach((fn) => fn(ctx))
            return false
          },
          blur: () => {
            listeners.blur.forEach((fn) => fn(ctx))
            return false
          },
        },
      },
      state: {
        init: (_, instance) => {
          prevDoc = instance.doc
          prevState = instance
          prevMarkdown = null
          // What waits is about the state before, not about this one.
          latestTr = null
          latestState = null
          origins = []
        },
        apply: (tr, _value, oldState, newState) => {
          // A transaction that is not reported can still change the
          // markdown sources. Keep the newest state for the report that
          // is on its way.
          if (latestTr) latestState = newState

          const currentSelection = tr.selection
          if (
            (!prevSelection && currentSelection) ||
            (prevSelection && !currentSelection.eq(prevSelection))
          ) {
            listeners.selectionUpdated.forEach((fn) => {
              fn(ctx, currentSelection, prevSelection)
            })
            prevSelection = currentSelection
          }

          // A transaction that a plugin appended follows from another
          // one. Prosemirror names that one in the `appendedTransaction`
          // meta, and it is always the first of the chain.
          const root = tr.getMeta('appendedTransaction') as
            | Transaction
            | undefined

          const origin = (tr.getMeta(transactionOriginMeta) ??
            root?.getMeta(transactionOriginMeta)) as string | undefined
          // What stays out of the history is a silent change, unless it
          // names its origin, as the changes of a collaboration binding do.
          // As in the history, that goes for what a plugin appends to it
          // as well.
          const unrecorded =
            tr.getMeta('addToHistory') === false ||
            root?.getMeta('addToHistory') === false
          if (
            !(tr.docChanged || tr.storedMarksSet) ||
            (unrecorded && origin == null)
          )
            return

          // The state before the first change has the sources that the
          // previous markdown was written with.
          if (!latestTr) prevState = oldState
          latestTr = tr
          latestState = newState
          // A peer that types must not hold back the report of a change
          // of this editor. The remote change goes into that report.
          const waitsForLocal =
            isWaiting && origins.some((o) => o !== remoteOrigin)
          if (!origins.includes(origin)) origins.push(origin)
          if (origin !== remoteOrigin || !waitsForLocal) schedule()
        },
      },
    })
    ctx.update(prosePluginsCtx, (x) => x.concat(plugin))

    await ctx.wait(EditorViewReady)
    listeners.mounted.forEach((fn) => fn(ctx))
  }
}

listener.meta = {
  ...listener.meta,
  package: '@milkdown/plugin-listener',
  displayName: 'Listener',
}
