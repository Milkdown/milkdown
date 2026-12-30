import type { Ctx } from '@milkdown/ctx'
import type {
  Command,
  EditorState,
  Plugin,
  Transaction,
} from '@milkdown/prose/state'

import { createLazySlice, createSlice } from '@milkdown/ctx'

// Why this is a protocol: `plugin-history` and `plugin-collab` each give a
// history, and many plugins call the one in effect. `plugin-streaming` and
// `plugin-diff` each lock it. None of them knows another. With no history
// plugin, the slice is `null` and nothing changes.
//
// `HistoryLocks` is an implementation, which rule 2 does not allow. It is
// here because the plugins that lock do not know each other, so one
// object must count their locks. It is not exported from the package.

/// An undo step that holds several changes. See `EditorHistory.startGroup`.
export interface HistoryGroup {
  /// Prepare a transaction of the group. Dispatch the result.
  add: (tr: Transaction) => Transaction
  /// End the group, so that the next change starts a new undo step. When
  /// it returns a transaction, dispatch it, also when the editor did not
  /// apply the changes of the group: it can end the step of a group before
  /// this one. That transaction does not change the document.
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

/// @internal
/// The locks of the undo history of one editor. All locks share one guard in
/// `editorHistoryCtx`, so two locks at the same time do not wrap each other.
export class HistoryLocks {
  readonly #active = new Set<(state: EditorState) => boolean>()
  /// The history of each guard, and the guard of each history. A history
  /// always gets the same guard, so a plugin can compare the value of
  /// `editorHistoryCtx` to know whether the history changed.
  readonly #guarded = new WeakMap<EditorHistory, EditorHistory>()
  readonly #guards = new WeakMap<EditorHistory, EditorHistory>()

  /// Add or remove a lock, then set or remove the guard.
  set(
    ctx: Ctx,
    isLocked: (state: EditorState) => boolean,
    active: boolean
  ): void {
    if (active) this.#active.add(isLocked)
    else this.#active.delete(isLocked)

    const history = ctx.get(editorHistoryCtx)
    if (!history) return
    const original = this.#guarded.get(history)
    if (this.#active.size > 0 && !original)
      ctx.set(editorHistoryCtx, this.#guard(history))
    else if (this.#active.size === 0 && original)
      ctx.set(editorHistoryCtx, original)
  }

  #guard(history: EditorHistory): EditorHistory {
    const known = this.#guards.get(history)
    if (known) return known
    // A plugin that keeps the guard can put it back when no lock is active,
    // so each command looks at the state.
    const guardOf =
      (command: Command): Command =>
      (state, dispatch, view) =>
        [...this.#active].some((isLocked) => isLocked(state)) ||
        command(state, dispatch, view)
    const guard = {
      ...history,
      undo: guardOf(history.undo),
      redo: guardOf(history.redo),
    }
    this.#guarded.set(guard, history)
    this.#guards.set(history, guard)
    return guard
  }
}

/// @internal
export const historyLocksCtx = createLazySlice<HistoryLocks, 'historyLocks'>(
  'historyLocks'
)

/// A lock of the undo history. See `createHistoryLock`.
export interface HistoryLock {
  /// Set or remove the lock for the state. Call it when a plugin view is
  /// made, and in its `update`. ProseMirror makes each view again when the
  /// plugins change.
  update: (state: EditorState) => void
  /// Remove the lock. Call it in `destroy` of a plugin view.
  destroy: () => void
}

/// Make a lock of the undo history, for a plugin that rejects changes of the
/// user for some time. While `isLocked` is `true` for the state, undo and
/// redo do nothing and return `true`.
///
/// A `filterTransaction` cannot do this for a collaboration binding. The
/// undo of a binding changes the shared document first, so a plugin that
/// then rejects the transaction gives an editor that is not the same as the
/// shared document.
export function createHistoryLock(
  ctx: Ctx,
  isLocked: (state: EditorState) => boolean
): HistoryLock {
  return {
    update: (state) =>
      ctx.get(historyLocksCtx).set(ctx, isLocked, isLocked(state)),
    destroy: () => {
      if (ctx.isInjected(historyLocksCtx) && ctx.isInjected(editorHistoryCtx))
        ctx.get(historyLocksCtx).set(ctx, isLocked, false)
    },
  }
}
