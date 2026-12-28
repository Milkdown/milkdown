import type {
  Command,
  EditorState,
  Plugin,
  Transaction,
} from '@milkdown/prose/state'

import { createSlice } from '@milkdown/ctx'

/// An undo step that holds several changes. See `EditorHistory.startGroup`.
export interface HistoryGroup {
  /// Prepare a transaction of the group. Dispatch the result.
  add: (tr: Transaction) => Transaction
  /// End the group, so that the next change starts a new undo step. When
  /// it returns a transaction, dispatch it. That transaction does not
  /// change the document. Call it also when the editor did not apply the
  /// changes of the group. You can then drop the transaction.
  end: (state: EditorState) => Transaction | null
}

/// The undo history that is in effect for an editor.
///
/// `@milkdown/plugin-history` gives the history of `prosemirror-history`.
/// Another plugin, such as a collaboration binding, can take its place in
/// `editorHistoryCtx` and put it back later.
export interface EditorHistory {
  /// Undo the last change. It returns `false` when there is nothing to
  /// undo.
  undo: Command
  /// Redo the last undone change. It returns `false` when there is nothing
  /// to redo.
  redo: Command
  /// End the current undo step, so that the change of `tr` starts a new
  /// one. It returns the transaction to dispatch. With a transaction that
  /// changes nothing, the next change starts a new step. It has no effect
  /// while a group is open.
  closeGroup: (tr: Transaction) => Transaction
  /// Start an undo step that holds several changes, also when time passes
  /// between them. The changes must touch the same place of the document:
  /// `prosemirror-history` starts a new step for a change at another place,
  /// and for a change that only adds or removes marks.
  /// Only one group is open at a time. The group before a new group takes
  /// no more changes.
  startGroup: () => HistoryGroup
  /// The ProseMirror plugins that keep this history. A history that takes
  /// the place of this one removes them from the editor state, and puts
  /// them back when it goes.
  plugins?: readonly Plugin[]
}

/// A slice that holds the undo history that is in effect for the editor. It
/// is `null` when no plugin gives a history.
///
/// Read it each time that you need it, because the history can change while
/// the editor runs. Use it to undo and redo, and not the functions of
/// `prosemirror-history` or of a collaboration binding.
///
/// ```typescript
/// const history = ctx.get(editorHistoryCtx)
/// const view = ctx.get(editorViewCtx)
/// history?.undo(view.state, view.dispatch, view)
/// ```
export const editorHistoryCtx = createSlice<EditorHistory | null>(
  null,
  'editorHistory'
)
