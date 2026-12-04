import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { editorStateCtx, editorViewCtx } from '@milkdown/core'

/// @internal
/// Get the current editor state. It is the state of the view when the
/// editor has one, since a host can call `view.updateState` and skip
/// `editorStateCtx`. An editor created with `enableView(false)` has no
/// view, so the state comes from `editorStateCtx`.
export function getState(ctx: Ctx): EditorState {
  if (ctx.isInjected(editorViewCtx)) return ctx.get(editorViewCtx).state

  return ctx.get(editorStateCtx)
}
