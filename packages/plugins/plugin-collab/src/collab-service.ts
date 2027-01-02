import type { DefaultValue, EditorHistory } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc, UndoManager, XmlFragment } from 'yjs'

import {
  editorStateManagerCtx,
  editorViewCtx,
  getDoc,
  editorHistoryCtx,
  historyOrigin,
  leadingProsePluginsCtx,
  parserCtx,
  prosePluginsCtx,
  remoteOrigin,
  schemaCtx,
  suppressedProsePluginsCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import {
  yCursorPlugin,
  yCursorPluginKey,
  yXmlFragmentToProseMirrorRootNode,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
  yUndoPluginKey,
} from 'y-prosemirror'

import { guardAwareness } from './awareness-guard'
import { collabSchemaMismatch, ctxNotBind, missingYjsDoc } from './error'
import { fillFragment, unknownNamesIn } from './shared-doc'
import { createYjsHistory } from './yjs-history'

// The option types below come from the types of `y-prosemirror`.
// Do not copy the fields here. Then new options of the library are
// available without a change in this file.
// The exported types are interfaces, so the API docs and the
// declaration files show their names and not the inlined fields.
type SyncPluginOpts = NonNullable<Parameters<typeof ySyncPlugin>[1]>
type SyncColorDef = NonNullable<SyncPluginOpts['colors']>[number]
type CursorPluginOpts = NonNullable<Parameters<typeof yCursorPlugin>[1]>
type UndoPluginOpts = NonNullable<Parameters<typeof yUndoPlugin>[0]>

/// @internal
/// A color pair for the `colors` and `colorMapping` sync options.
export interface ColorDef extends SyncColorDef {}

/// @internal
/// The options of `ySyncPlugin` in `y-prosemirror`.
export interface YSyncOpts extends SyncPluginOpts {}

/// @internal
/// The options of `yCursorPlugin` in `y-prosemirror`.
export interface yCursorOpts extends CursorPluginOpts {}

/// @internal
/// The options of `yUndoPlugin` in `y-prosemirror`.
export interface yUndoOpts extends UndoPluginOpts {}

/// Options for the collab service.
export interface CollabServiceOptions {
  /// The field name of the yCursor plugin.
  yCursorStateField?: string

  /// Options for the ySync plugin.
  ySyncOpts?: YSyncOpts

  /// Options for the yCursor plugin.
  yCursorOpts?: yCursorOpts

  /// Options for the yUndo plugin.
  yUndoOpts?: yUndoOpts
}

/// @internal
export const CollabKeymapPluginKey = new PluginKey('MILKDOWN_COLLAB_KEYMAP')

/// @internal
export const CollabOriginPluginKey = new PluginKey('MILKDOWN_COLLAB_ORIGIN')

const historyInputs: Partial<Record<string, 'undo' | 'redo'>> = {
  historyUndo: 'undo',
  historyRedo: 'redo',
}

const collabPluginKeys = [
  CollabOriginPluginKey,
  CollabKeymapPluginKey,
  ySyncPluginKey,
  yCursorPluginKey,
  yUndoPluginKey,
]

/// The origin of a transaction that `y-prosemirror` made from the shared
/// document, or `null` for each other transaction.
///
/// `isUndoRedoOperation` is `true` for each undo manager. Two editors on one
/// page can share a document, so an undo is local only while the manager of
/// this editor runs it.
function originOf(tr: Transaction, state: EditorState): string | null {
  const sync = tr.getMeta(ySyncPluginKey)
  if (!sync) return null
  if (sync.isChangeOrigin) {
    const manager = yUndoPluginKey.getState(state)?.undoManager
    const isLocal = !!manager && (manager.undoing || manager.redoing)
    return sync.isUndoRedoOperation && isLocal ? historyOrigin : remoteOrigin
  }
  // The binding does not set `isChangeOrigin` when it stops to show a
  // snapshot and puts the shared document back in the editor.
  if (tr.docChanged && sync.snapshot === null) return remoteOrigin
  return null
}

/// Make the plugin that names the origin of each transaction that comes
/// from Yjs. A change of the shared document gets `remoteOrigin`. An undo
/// or a redo of a local undo manager gets `historyOrigin`. A transaction
/// that already has an origin keeps it.
///
/// The plugin does not filter. ProseMirror calls `filterTransaction` of
/// each plugin, in the plugin order, before it applies a transaction. So
/// the plugin must be the first one: then all other plugins see the origin.
function createOriginPlugin(): Plugin {
  return new Plugin({
    key: CollabOriginPluginKey,
    filterTransaction: (tr, state) => {
      const origin = originOf(tr, state)
      if (origin && tr.getMeta(transactionOriginMeta) == null)
        tr.setMeta(transactionOriginMeta, origin)
      return true
    },
  })
}

/// Give the binding a check of the cursor that works in a shadow root.
///
/// For each change of a peer while the editor has the focus,
/// `y-prosemirror` checks if the cursor of the user is in the visible
/// part of the page. Version 1.3 calls `createRange` of the root of the
/// view for this. A shadow root does not have this method, so the check
/// throws, and the editor does not get the change. The next change of
/// the user then writes the old document of the editor to the shared
/// document, and the change of the peer is gone for all peers.
///
/// The check of this function is the same as the one of the library,
/// but it makes the range with the document of the editor. An editor in
/// the document keeps the check of the library.
///
/// The root of the view is read at each check, not one time. While the
/// host of a shadow root is not in the page, ProseMirror gives the
/// document as the root. An editor can connect in that state and come
/// into the page later.
function checkSelectionInShadowRoot(
  binding: { _isDomSelectionInView?: () => boolean },
  view: EditorView
): void {
  // The binding lives longer than a view, so it can have the check of
  // an older view. The check of the library is on its prototype.
  const library = (
    Object.getPrototypeOf(binding) as { _isDomSelectionInView: () => boolean }
  )._isDomSelectionInView

  binding._isDomSelectionInView = () => {
    if (view.root.nodeType === view.root.DOCUMENT_NODE)
      return library.call(binding)

    const { ownerDocument } = view.dom
    // ProseMirror gives each root a `getSelection`. In a browser whose
    // shadow root has no selection of its own, it is the selection of
    // the document, which can name the host of the shadow root. The
    // result is then less exact, and only tells if the editor scrolls.
    const root = view.root as { getSelection?: () => Selection | null }
    const selection = root.getSelection?.() ?? ownerDocument.getSelection()
    if (!selection?.anchorNode || !selection.focusNode) return false
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection

    const range = ownerDocument.createRange()
    range.setStart(anchorNode, anchorOffset)
    range.setEnd(focusNode, focusOffset)
    // A collapsed range at the start of a line has no rectangle. The
    // rectangle of its node is near enough.
    if (range.getClientRects().length === 0 && range.collapsed)
      range.selectNodeContents(range.startContainer)

    const rect = range.getBoundingClientRect()
    const window = ownerDocument.defaultView
    const { clientWidth, clientHeight } = ownerDocument.documentElement
    return (
      rect.bottom >= 0 &&
      rect.right >= 0 &&
      rect.left <= (window?.innerWidth || clientWidth || 0) &&
      rect.top <= (window?.innerHeight || clientHeight || 0)
    )
  }
}

/// Make the sync plugin. Its view marks the binding as destroyed when it is.
///
/// `y-prosemirror` sends each awareness change to the editor in a timer. The
/// timer drops the change when `isDestroyed` of the binding is `true`, but
/// `y-prosemirror` 1.3 never sets that property. Without the mark, an
/// awareness change right before the editor is destroyed, such as when the
/// provider disconnects, dispatches a transaction to a destroyed editor.
///
/// ProseMirror also destroys the view and makes it again when only another
/// plugin changes. The binding then goes on, so a new view clears the mark.
function createSyncPlugin(
  xmlFragment: XmlFragment,
  options: YSyncOpts | undefined
): Plugin {
  const plugin: Plugin = ySyncPlugin(xmlFragment, options)
  const createView = plugin.spec.view
  if (!createView) return plugin

  plugin.spec.view = (view) => {
    const pluginView = createView(view)
    const binding = ySyncPluginKey.getState(view.state)?.binding
    if (binding) {
      binding.isDestroyed = false
      checkSelectionInShadowRoot(binding, view)
    }
    return {
      ...pluginView,
      destroy: () => {
        pluginView.destroy?.()
        if (binding) binding.isDestroyed = true
      },
    }
  }
  return plugin
}

/// Return true when the document has no text and no leaf or atom node.
/// Empty blocks, such as an empty paragraph, do not count as content.
function isEmptyDoc(doc: Node): boolean {
  let empty = true
  doc.descendants((node) => {
    if (!empty) return false
    // A text node is a leaf, and ProseMirror never keeps an empty text node.
    if (node.isLeaf || node.isAtom) empty = false
    return empty
  })
  return empty
}

/// The collab service is used to manage the collaboration plugins.
/// It is used to provide the collaboration plugins to the editor.
export class CollabService {
  /// @internal
  #options: CollabServiceOptions = {}
  /// @internal
  #xmlFragment: XmlFragment | null = null
  /// @internal
  #awareness: Awareness | null = null
  /// @internal
  #ctx: Ctx | null = null
  /// @internal
  #connected = false
  /// @internal
  /// The fragment and the `yUndoOpts` object of the running collab plugins.
  /// A reconnect uses them to decide if it keeps the undo manager.
  #pluginSource: {
    xmlFragment: XmlFragment
    yUndoOpts: yUndoOpts | undefined
  } | null = null
  /// @internal
  /// The history that the collab history took the place of, and its
  /// ProseMirror plugins, which are not in the state while it is connected.
  #replacedHistory: {
    history: EditorHistory | null
    plugins: readonly Plugin[]
  } | null = null
  /// @internal
  /// The undo manager that the reconnect in progress keeps.
  /// The undo plugin view does not destroy this manager.
  #keptUndoManager: UndoManager | null = null

  /// @internal
  #valueToNode(value: DefaultValue): Node | undefined {
    if (!this.#ctx) throw ctxNotBind()

    const schema = this.#ctx.get(schemaCtx)
    const parser = this.#ctx.get(parserCtx)

    const doc = getDoc(value, parser, schema)
    return doc
  }

  /// @internal
  /// Throw when the fragment has a node or a mark that the schema does not
  /// have. `y-prosemirror` deletes such content from the shared document
  /// when it reads the fragment, so check before that.
  #checkSchema(xmlFragment: XmlFragment) {
    if (!this.#ctx) throw ctxNotBind()
    const names = unknownNamesIn(xmlFragment, this.#ctx.get(schemaCtx))
    if (names.length > 0) throw collabSchemaMismatch(names)
  }

  /// @internal
  /// Make the undo plugin. Its view does not destroy the undo manager
  /// that a reconnect keeps. It removes only the listeners that the view
  /// added to that manager. In all other cases, the view destroys the
  /// manager as in `y-prosemirror`.
  #createUndoPlugin(undoManager: UndoManager | null): Plugin {
    const { yUndoOpts } = this.#options
    const plugin = yUndoPlugin(
      undoManager ? { ...yUndoOpts, undoManager } : yUndoOpts
    )
    const createView = plugin.spec.view
    if (!createView) return plugin

    plugin.spec.view = (view) => {
      const manager = yUndoPluginKey.getState(view.state)?.undoManager
      if (!manager) return createView(view)

      // Record the listeners that the upstream view adds to the manager.
      // A temporary own `on` property records each pair and calls the `on`
      // method that was in place before. The `finally` block removes the
      // property.
      const listeners: Parameters<UndoManager['off']>[] = []
      const ownOn = Object.getOwnPropertyDescriptor(manager, 'on')
      // A manager that does not accept the property gets the upstream view.
      if (!Object.isExtensible(manager) || ownOn?.configurable === false)
        return createView(view)
      const classOn = manager.on.bind(manager)
      const recordOn: UndoManager['on'] = (name, listener) => {
        listeners.push([name, listener])
        classOn(name, listener)
        return listener
      }
      // `defineProperty` also replaces an own `on` that has only a getter.
      Object.defineProperty(manager, 'on', {
        value: recordOn,
        configurable: true,
        writable: true,
      })
      let pluginView: ReturnType<typeof createView>
      try {
        pluginView = createView(view)
      } finally {
        if (ownOn) Object.defineProperty(manager, 'on', ownOn)
        else delete (manager as { on?: unknown }).on
      }

      return {
        ...pluginView,
        destroy: () => {
          // A reconnect destroys the old view in `view.updateState`.
          // For a kept manager, remove only the listeners of this view.
          // The manager keeps its stacks and its `afterTransaction` listener,
          // and the old binding is not kept in the meta of new stack items.
          if (manager === this.#keptUndoManager) {
            listeners.forEach(([name, listener]) => manager.off(name, listener))
            return
          }
          pluginView.destroy?.()
        },
      }
    }
    return plugin
  }

  /// @internal
  /// The fragment and the `yUndoOpts` object that new plugins will use.
  #requestedSource() {
    if (!this.#xmlFragment) throw missingYjsDoc()
    return {
      xmlFragment: this.#xmlFragment,
      yUndoOpts: this.#options.yUndoOpts,
    }
  }

  /// @internal
  #createPlugins(undoManager: UndoManager | null): Plugin[] {
    if (!this.#xmlFragment) throw missingYjsDoc()
    const { ySyncOpts } = this.#options
    // `yCursorPlugin` returns `any` in the types of `y-prosemirror`. The
    // annotation keeps the array typed as `Plugin[]`.
    const plugins: Plugin[] = [
      createSyncPlugin(this.#xmlFragment, ySyncOpts),
      this.#createUndoPlugin(undoManager),
      new Plugin({
        key: CollabKeymapPluginKey,
        props: {
          handleDOMEvents: {
            // The undo of a menu of the browser. Else the browser changes
            // the DOM, and the editor takes that as typed text.
            beforeinput: (view, event) => {
              const name = historyInputs[event.inputType]
              if (!name || !view.editable) return false
              event.preventDefault()
              this.#ctx
                ?.get(editorHistoryCtx)
                ?.[name](view.state, view.dispatch, view)
              return true
            },
          },
        },
      }),
    ]
    if (this.#awareness) {
      const { yCursorOpts, yCursorStateField } = this.#options
      plugins.push(
        yCursorPlugin(
          this.#awareness,
          {
            ...yCursorOpts,
            awarenessStateFilter: guardAwareness(
              () => this.#xmlFragment?.doc,
              yCursorOpts?.awarenessStateFilter
            ),
          },
          yCursorStateField
        )
      )
    }

    return plugins
  }

  /// @internal
  /// Put the collab plugins in the plugins that the editor has from its
  /// plugins, in the place of the collab plugins that are there. The
  /// origin plugin goes before all of them, also before the ones of the
  /// leading registry, and the rest goes after them.
  /// With `null`, only take the collab plugins out.
  #setCollabPlugins(collabPlugins: Plugin[] | null) {
    const ctx = this.#ctx!
    const notCollab = (plugin: Plugin) =>
      !plugin.spec.key || !collabPluginKeys.includes(plugin.spec.key)
    ctx.update(leadingProsePluginsCtx, (plugins) => {
      const rest = plugins.filter(notCollab)
      return collabPlugins ? [createOriginPlugin(), ...rest] : rest
    })
    ctx.update(prosePluginsCtx, (plugins) => {
      const rest = plugins.filter(notCollab)
      return collabPlugins ? [...rest, ...collabPlugins] : rest
    })
  }

  /// @internal
  /// Release the listeners of the binding and of the undo manager from the
  /// shared document. An undo manager of the user stays.
  #releaseBinding() {
    const { state } = this.#ctx!.get(editorViewCtx)
    ySyncPluginKey.getState(state)?.binding?.destroy()
    const undoManager = yUndoPluginKey.getState(state)?.undoManager
    if (undoManager !== this.#options.yUndoOpts?.undoManager)
      undoManager?.destroy()
  }

  /// @internal
  /// Put the Yjs history in the place of the history of the editor. The
  /// plugins of the old history go out of the state: the old history cannot
  /// undo a change after a remote change replaced the document, but it would
  /// still take the undo key. They keep their position in the plugins of
  /// the editor, so they come back at the same place.
  #takeHistory() {
    const ctx = this.#ctx!
    const history = ctx.get(editorHistoryCtx)
    const plugins = history?.plugins ?? []
    this.#replacedHistory = { history, plugins }
    ctx.update(suppressedProsePluginsCtx, (suppressed) => [
      ...suppressed,
      ...plugins,
    ])
    ctx.set(
      editorHistoryCtx,
      createYjsHistory(() => ctx.get(editorViewCtx).state)
    )
  }

  /// @internal
  /// Put the old history back, with its plugins.
  #giveBackHistory() {
    if (!this.#replacedHistory) return
    const { history, plugins } = this.#replacedHistory
    this.#replacedHistory = null
    this.#ctx!.set(editorHistoryCtx, history)
    // One entry for each plugin, the one that `#takeHistory` added. An
    // entry of other code for the same plugin stays.
    this.#ctx!.update(suppressedProsePluginsCtx, (suppressed) => {
      const rest = [...suppressed]
      plugins.forEach((plugin) => {
        const index = rest.lastIndexOf(plugin)
        if (index >= 0) rest.splice(index, 1)
      })
      return rest
    })
  }

  /// @internal
  /// Return the live undo manager if a reconnect must keep it, else null.
  /// Keep it when the fragment and the `yUndoOpts` object do not change.
  /// A reconnect does not destroy a user undo manager that is still in the options.
  #undoManagerToKeep(undoManager: UndoManager | undefined) {
    if (!undoManager || !this.#pluginSource) return null
    const { yUndoOpts } = this.#options
    if (yUndoOpts?.undoManager === undoManager) return undoManager
    const { xmlFragment, yUndoOpts: oldYUndoOpts } = this.#pluginSource
    if (xmlFragment === this.#xmlFragment && oldYUndoOpts === yUndoOpts)
      return undoManager
    return null
  }

  /// @internal
  /// Apply a new value at once when the service is connected.
  /// It removes the collab plugins, creates new ones and updates the view once.
  /// The old plugin views are destroyed, so the old binding is released.
  /// The undo manager and its history stay when the fragment and the
  /// `yUndoOpts` object do not change.
  /// When the service is not connected, it does nothing.
  #reconnect() {
    if (!this.#connected) return
    if (!this.#ctx) throw ctxNotBind()

    const view = this.#ctx.get(editorViewCtx)
    const keptUndoManager = this.#undoManagerToKeep(
      yUndoPluginKey.getState(view.state)?.undoManager
    )

    const pluginSource = this.#requestedSource()
    this.#setCollabPlugins(this.#createPlugins(keptUndoManager))

    // The new collab plugins use the same keys as the old ones, and the
    // state field of a key stays by default. So the sync, undo and cursor
    // state must start again from the new plugins.
    //
    // The view destroys the old plugin views at once.
    // The mark stops the old undo plugin view from destroying a kept manager.
    // That view removes only its own `stack-item-added` and
    // `stack-item-popped` listeners from the kept manager.
    this.#keptUndoManager = keptUndoManager
    try {
      this.#ctx
        .get(editorStateManagerCtx)
        .reconfigure({ reset: collabPluginKeys })
    } finally {
      this.#keptUndoManager = null
    }
    // Record the source only after the view has the new plugins.
    // If the update throws, the next reconnect compares with the old source.
    this.#pluginSource = pluginSource
  }

  /// Bind the context to the service.
  bindCtx(ctx: Ctx) {
    this.#ctx = ctx
    return this
  }

  /// Bind the document to the service.
  /// The service uses the `prosemirror` fragment of the document.
  /// If the service is connected, it reconnects at once to the new fragment.
  /// If the fragment does not change, it does nothing.
  /// It throws a `collabSchemaMismatch` error and stays connected to the old fragment when the editor does not have the schema of the new one.
  /// The awareness must belong to the same document, so set the awareness of the new document too.
  /// A user `undoManager` in `yUndoOpts` stays. It tracks only its own scope,
  /// so give a new one for the new fragment.
  bindDoc(doc: Doc) {
    return this.bindXmlFragment(doc.getXmlFragment('prosemirror'))
  }

  /// Bind the Yjs XmlFragment to the service.
  /// If the service is connected, it reconnects at once to the new fragment.
  /// If the fragment does not change, it does nothing.
  /// It throws a `collabSchemaMismatch` error and stays connected to the old fragment when the editor does not have the schema of the new one.
  /// The awareness must belong to the same document, so set the awareness of the new document too.
  /// A user `undoManager` in `yUndoOpts` stays. It tracks only its own scope,
  /// so give a new one for the new fragment.
  bindXmlFragment(xmlFragment: XmlFragment) {
    if (this.#xmlFragment === xmlFragment) return this
    if (this.#connected) this.#checkSchema(xmlFragment)
    this.#xmlFragment = xmlFragment
    this.#reconnect()
    return this
  }

  /// Set the options of the service.
  /// The service keeps a shallow copy of the options.
  /// If the service is connected, it reconnects at once with the new options.
  /// The undo history stays when the fragment and the `yUndoOpts` object do not change.
  /// A new `yUndoOpts` object makes a new undo manager, unless it gives the same `undoManager`.
  /// The same `yUndoOpts` object means the same reference.
  /// Changes inside it do not apply until you give a new object.
  setOptions(options: CollabServiceOptions) {
    this.#options = { ...options }
    this.#reconnect()
    return this
  }

  /// Merge some options to the service.
  /// The options will be merged to the existing options.
  /// The options should be partial of the `CollabServiceOptions`.
  /// The service keeps a new shallow copy. It does not change the given objects.
  /// If the service is connected, it reconnects at once with the new options.
  /// The undo history stays when the fragment and the `yUndoOpts` object do not change.
  /// A new `yUndoOpts` object makes a new undo manager, unless it gives the same `undoManager`.
  /// The same `yUndoOpts` object means the same reference.
  /// Changes inside it do not apply until you give a new object.
  mergeOptions(options: Partial<CollabServiceOptions>) {
    this.#options = { ...this.#options, ...options }
    this.#reconnect()
    return this
  }

  /// The awareness that the service uses now, or `null`.
  get awareness(): Awareness | null {
    return this.#awareness
  }

  /// Set the awareness of the service.
  /// If the service is connected, it reconnects at once with the new awareness.
  /// If the awareness does not change, it does nothing.
  /// The reconnect keeps the undo history when the fragment and the `yUndoOpts` object do not change.
  setAwareness(awareness: Awareness) {
    if (this.#awareness === awareness) return this
    this.#awareness = awareness
    this.#reconnect()
    return this
  }

  /// Apply the template to the bound fragment.
  /// The template replaces the content of the bound fragment only.
  /// Other shared types of the document do not change.
  /// When the fragment is in a document, the change is one Yjs transaction.
  /// The transaction has no origin, so the default collab undo manager does not track it.
  /// If you do not give a condition, the template applies only when the fragment is empty.
  /// The fragment is empty when it has no text and no leaf or atom node, such as an image.
  /// A block with no content is empty, even when it has attributes.
  /// Examples are an empty paragraph and an empty table.
  /// If such a block is content in your schema, give a condition.
  /// When the fragment is not in a document, the condition always gets an empty node.
  /// It throws a `collabSchemaMismatch` error when the editor does not have the schema of the content of the fragment.
  applyTemplate(
    template: DefaultValue,
    condition?: (yDocNode: Node, templateNode: Node) => boolean
  ) {
    if (!this.#ctx) throw ctxNotBind()
    if (!this.#xmlFragment) throw missingYjsDoc()
    const conditionFn = condition || isEmptyDoc

    this.#checkSchema(this.#xmlFragment)
    const node = this.#valueToNode(template)
    const schema = this.#ctx.get(schemaCtx)
    const yDocNode = yXmlFragmentToProseMirrorRootNode(
      this.#xmlFragment,
      schema
    )

    if (node && conditionFn(yDocNode, node)) {
      fillFragment(node, this.#xmlFragment)
    }

    return this
  }

  /// Connect the service.
  /// If the service is already connected, it does nothing.
  /// It always returns the service, so you can chain calls.
  /// While the service is connected, the undo manager of Yjs is the history in `editorHistoryCtx`, and the editor does not have the plugins of the history before it.
  /// It throws a `collabSchemaMismatch` error and does not connect when the
  /// shared document has a node or a mark that the schema of the editor does
  /// not have. A connect would delete this content for all peers.
  /// It throws and does not connect when the editor has no view: the
  /// binding to the shared document is a plugin view.
  connect(): this {
    if (!this.#ctx) throw ctxNotBind()
    if (this.#connected) return this
    // It throws when there is no view. Without this, the state would get
    // the collab plugins and nothing would sync.
    this.#ctx.get(editorViewCtx)

    const pluginSource = this.#requestedSource()
    this.#checkSchema(pluginSource.xmlFragment)

    const manager = this.#ctx.get(editorStateManagerCtx)
    this.#takeHistory()
    this.#setCollabPlugins(this.#createPlugins(null))
    try {
      manager.reconfigure()
    } catch (error) {
      // For example, a listener of the host threw when it got the content
      // of the shared document. ProseMirror then did not make all plugin
      // views, and does not know the one that failed. So release the
      // binding here, and go back to no connection.
      this.#releaseBinding()
      this.#giveBackHistory()
      this.#setCollabPlugins(null)
      manager.reconfigure()
      throw error
    }
    this.#pluginSource = pluginSource
    this.#connected = true

    return this
  }

  /// Disconnect the service.
  /// The history that was there before the connect comes back, with no undo steps.
  disconnect() {
    if (!this.#ctx) throw ctxNotBind()
    if (!this.#connected) return this

    // When the state cannot be built again, the binding is still there.
    // The service then stays connected, with all as it was before the
    // call, so that a second call can disconnect.
    const ctx = this.#ctx
    const before = {
      replacedHistory: this.#replacedHistory,
      history: ctx.get(editorHistoryCtx),
      suppressed: ctx.get(suppressedProsePluginsCtx),
      leading: ctx.get(leadingProsePluginsCtx),
      plugins: ctx.get(prosePluginsCtx),
    }
    this.#giveBackHistory()
    this.#setCollabPlugins(null)
    try {
      ctx.get(editorStateManagerCtx).reconfigure()
    } catch (error) {
      // The view can have the new state already: a plugin view of the
      // host can throw after that. The disconnect is then done.
      const { state } = ctx.get(editorViewCtx)
      if (!ySyncPluginKey.getState(state)) {
        this.#connected = false
        throw error
      }
      this.#replacedHistory = before.replacedHistory
      ctx.set(editorHistoryCtx, before.history)
      ctx.set(suppressedProsePluginsCtx, before.suppressed)
      ctx.set(leadingProsePluginsCtx, before.leading)
      ctx.set(prosePluginsCtx, before.plugins)
      throw error
    }
    this.#connected = false

    return this
  }
}
