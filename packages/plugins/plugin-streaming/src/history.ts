import type { EditorHistory, HistoryGroup } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Transaction } from '@milkdown/prose/state'

import { editorHistoryCtx, editorViewCtx } from '@milkdown/core'
import { $ctx } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { streamingPluginKey } from './plugin-key'

interface StreamingUndoStep {
  /// The history that the group is of.
  history: EditorHistory
  group: HistoryGroup
}

/// @internal
/// The undo step of the direct stream that runs.
export const streamingHistoryGroup = $ctx<
  StreamingUndoStep | null,
  'streamingHistoryGroup'
>(null, 'streamingHistoryGroup')

withMeta(streamingHistoryGroup, {
  displayName: 'Ctx<streamingHistoryGroup>',
  group: 'Streaming',
})

/// Add a transaction of a direct stream to its undo step. The first
/// transaction starts the step.
export function addToUndoStep(ctx: Ctx, tr: Transaction): Transaction {
  if (!ctx.isInjected(streamingHistoryGroup.key)) return tr
  const history = ctx.get(editorHistoryCtx)
  let step = ctx.get(streamingHistoryGroup.key)
  // A collaboration service that connects or disconnects changes the
  // history. The rest of the stream is then one step of the new one.
  if (step?.history !== history) {
    step?.group.end(ctx.get(editorViewCtx).state)
    step = history && { history, group: history.startGroup() }
    ctx.set(streamingHistoryGroup.key, step)
  }
  return step?.group.add(tr) ?? tr
}

/// End the undo step of the stream when no stream runs. Call it after the
/// update of the last change is complete: a collaboration binding writes
/// that change to the shared document in the update, and it must still be in
/// the step.
export function endUndoStep(ctx: Ctx): void {
  if (!ctx.isInjected(streamingHistoryGroup.key)) return
  const step = ctx.get(streamingHistoryGroup.key)
  if (!step) return
  const view = ctx.get(editorViewCtx)
  if (streamingPluginKey.getState(view.state)?.active) return
  ctx.set(streamingHistoryGroup.key, null)
  const tr = step.group.end(view.state)
  if (tr) view.dispatch(tr)
}
