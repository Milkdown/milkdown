import type { DefaultValue } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc, XmlFragment } from 'yjs'

import {
  editorViewCtx,
  getDoc,
  parserCtx,
  prosePluginsCtx,
  schemaCtx,
} from '@milkdown/core'
import { ctxNotBind, missingYjsDoc } from '@milkdown/exception'
import { keydownHandler } from '@milkdown/prose/keymap'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import {
  prosemirrorToYXmlFragment,
  redo,
  undo,
  yCursorPlugin,
  yCursorPluginKey,
  yXmlFragmentToProseMirrorRootNode,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
  yUndoPluginKey,
} from 'y-prosemirror'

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

const collabPluginKeys = [
  CollabKeymapPluginKey,
  ySyncPluginKey,
  yCursorPluginKey,
  yUndoPluginKey,
]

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
  #valueToNode(value: DefaultValue): Node | undefined {
    if (!this.#ctx) throw ctxNotBind()

    const schema = this.#ctx.get(schemaCtx)
    const parser = this.#ctx.get(parserCtx)

    const doc = getDoc(value, parser, schema)
    return doc
  }

  /// @internal
  #createPlugins(): Plugin[] {
    if (!this.#xmlFragment) throw missingYjsDoc()
    const { ySyncOpts, yUndoOpts } = this.#options
    // `ySyncPlugin` and `yCursorPlugin` return `any` in the types of
    // `y-prosemirror`. The annotation keeps the array typed as `Plugin[]`.
    const plugins: Plugin[] = [
      ySyncPlugin(this.#xmlFragment, ySyncOpts),
      yUndoPlugin(yUndoOpts),
      new Plugin({
        key: CollabKeymapPluginKey,
        props: {
          handleKeyDown: keydownHandler({
            'Mod-z': undo,
            'Mod-y': redo,
            'Mod-Shift-z': redo,
          }),
        },
      }),
    ]
    if (this.#awareness) {
      const { yCursorOpts, yCursorStateField } = this.#options
      plugins.push(
        yCursorPlugin(this.#awareness, yCursorOpts, yCursorStateField)
      )
    }

    return plugins
  }

  /// @internal
  #flushEditor(plugins: Plugin[]) {
    if (!this.#ctx) throw ctxNotBind()
    this.#ctx.set(prosePluginsCtx, plugins)

    const view = this.#ctx.get(editorViewCtx)
    const newState = view.state.reconfigure({ plugins })
    view.updateState(newState)
  }

  /// @internal
  #withoutCollabPlugins(plugins: Plugin[]): Plugin[] {
    return plugins.filter(
      (plugin) =>
        !plugin.spec.key || !collabPluginKeys.includes(plugin.spec.key)
    )
  }

  /// @internal
  /// Apply a new value at once when the service is connected.
  /// It removes the collab plugins, creates new ones and updates the view once.
  /// The old plugin views are destroyed, so the old binding is released.
  /// When the service is not connected, it does nothing.
  #reconnect() {
    if (!this.#connected) return
    if (!this.#ctx) throw ctxNotBind()

    const prosePlugins = this.#withoutCollabPlugins(
      this.#ctx.get(prosePluginsCtx)
    )
    const plugins = prosePlugins.concat(this.#createPlugins())
    this.#ctx.set(prosePluginsCtx, plugins)

    // Two reconfigures are necessary. `reconfigure` keeps the state field
    // of a plugin key that is in the old and in the new set. The new collab
    // plugins use the same keys, so one reconfigure keeps the old sync,
    // undo and cursor state. The first reconfigure drops these fields,
    // and the second one initializes them again from the new plugins.
    const view = this.#ctx.get(editorViewCtx)
    const newState = view.state
      .reconfigure({ plugins: prosePlugins })
      .reconfigure({ plugins })
    view.updateState(newState)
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
  bindDoc(doc: Doc) {
    return this.bindXmlFragment(doc.getXmlFragment('prosemirror'))
  }

  /// Bind the Yjs XmlFragment to the service.
  /// If the service is connected, it reconnects at once to the new fragment.
  /// If the fragment does not change, it does nothing.
  bindXmlFragment(xmlFragment: XmlFragment) {
    if (this.#xmlFragment === xmlFragment) return this
    this.#xmlFragment = xmlFragment
    this.#reconnect()
    return this
  }

  /// Set the options of the service.
  /// The service keeps a shallow copy of the options.
  /// If the service is connected, it reconnects at once with the new options.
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
  mergeOptions(options: Partial<CollabServiceOptions>) {
    this.#options = { ...this.#options, ...options }
    this.#reconnect()
    return this
  }

  /// Set the awareness of the service.
  /// If the service is connected, it reconnects at once with the new awareness.
  /// If the awareness does not change, it does nothing.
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
  applyTemplate(
    template: DefaultValue,
    condition?: (yDocNode: Node, templateNode: Node) => boolean
  ) {
    if (!this.#ctx) throw ctxNotBind()
    if (!this.#xmlFragment) throw missingYjsDoc()
    const conditionFn = condition || isEmptyDoc

    const node = this.#valueToNode(template)
    const schema = this.#ctx.get(schemaCtx)
    const yDocNode = yXmlFragmentToProseMirrorRootNode(
      this.#xmlFragment,
      schema
    )

    if (node && conditionFn(yDocNode, node)) {
      const fragment = this.#xmlFragment
      // `prosemirrorToYXmlFragment` expects an empty fragment,
      // so remove the old content first in the same transaction.
      const fill = () => {
        fragment.delete(0, fragment.length)
        prosemirrorToYXmlFragment(node, fragment)
      }
      if (fragment.doc) fragment.doc.transact(fill)
      else fill()
    }

    return this
  }

  /// Connect the service.
  /// If the service is already connected, it does nothing.
  /// It always returns the service, so you can chain calls.
  connect(): this {
    if (!this.#ctx) throw ctxNotBind()
    if (this.#connected) return this

    const prosePlugins = this.#ctx.get(prosePluginsCtx)
    const collabPlugins = this.#createPlugins()
    const plugins = prosePlugins.concat(collabPlugins)

    this.#flushEditor(plugins)
    this.#connected = true

    return this
  }

  /// Disconnect the service.
  disconnect() {
    if (!this.#ctx) throw ctxNotBind()
    if (!this.#connected) return this

    const plugins = this.#withoutCollabPlugins(this.#ctx.get(prosePluginsCtx))

    this.#flushEditor(plugins)
    this.#connected = false

    return this
  }
}
