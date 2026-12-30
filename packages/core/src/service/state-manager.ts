import type { Node } from '@milkdown/prose/model'
import type { EditorState, PluginKey, Selection } from '@milkdown/prose/state'

import { createLazySlice } from '@milkdown/ctx'

import { EditorStateReady } from '../boot/timers'

/// The owner of the ProseMirror state of one editor. Only the manager
/// makes the list of the plugins of the state. Other code says what it
/// needs: it changes `prosePluginsCtx` or `suppressedProsePluginsCtx`, and
/// asks the manager to build the state again.
///
/// The list of the plugins has this order:
///
/// 1. The plugin that keeps the markdown source, with `preserveSourceCtx`.
/// 2. The plugin of the view that makes the container of the editor.
/// 3. The plugins in `prosePluginsCtx`, without the ones in
///    `suppressedProsePluginsCtx`.
/// 4. The plugins of the editor for the input rules, the keymap and the
///    default props.
///
/// `editorStateOptionsCtx` gets this list and can change it.
export interface EditorStateManager {
  /// The current state. With a view, it is the state of the view.
  get: () => EditorState
  /// Make a state for a document, with the plugins and the state options
  /// of the editor. It does not put the state in the editor.
  create: (doc: Node, options?: { selection?: Selection }) => EditorState
  /// Put a state in the place of the current one. With a view, the view
  /// gets the state.
  replace: (state: EditorState) => void
  /// Build the list of the plugins again and apply it to the current
  /// state. The document and the selection stay. The state field of a
  /// plugin stays when its key is in the old and in the new list. The
  /// state fields of the keys in `reset` start again.
  reconfigure: (options?: { reset?: readonly PluginKey[] }) => void
}

/// A slice which contains the state manager of the editor.
export const editorStateManagerCtx = createLazySlice<
  EditorStateManager,
  'editorStateManager'
>('editorStateManager', EditorStateReady)
