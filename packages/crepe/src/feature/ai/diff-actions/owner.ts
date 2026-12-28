import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'

import { diffPluginKey } from '@milkdown/kit/plugin/diff'
import { PluginKey } from '@milkdown/kit/prose/state'
import { $ctx } from '@milkdown/kit/utils'

import { withMeta } from '../../../utils'

/// The state of the diff actions plugin counts the starts of a diff
/// review, so that the panel sees a new review that takes the place of
/// an active one. `state.reconfigure` keeps this count, because the
/// plugin keeps its key. A new state, such as one from
/// `replaceAll(markdown, true)`, starts it again at 0.
export const diffActionsPanelKey = new PluginKey<number>(
  'CREPE_AI_DIFF_ACTIONS_PANEL'
)

/// The owner of the active diff review, and what the panel recorded when
/// the review started.
export interface DiffOwnerRecord {
  /// Who started the review: the streaming hand-off of `runAICmd`
  /// (`ai`), the `commit` of the active agent session (`agent`), or other
  /// code (`null`), such as a manual `startDiffReviewCmd` call.
  readonly owner: 'ai' | 'agent' | null
  /// The count of starts of the diff actions plugin for this review.
  readonly start: number
  /// The document when the review started. A live document that is not
  /// the same means that the user accepted a change, or that a remote change
  /// came in, which makes Retry
  /// unsafe.
  readonly doc: Node
}

/// Holds the owner of the active diff review of the editor, or `null`.
/// The panel and the Mod-Enter key read this one value. It lives in the
/// context, not in a plugin view, so that it lives as long as the review:
/// ProseMirror makes each plugin view again when the plugins change, for
/// example when a collab service calls `state.reconfigure`. The panel
/// sets it when a review starts, also when a new review takes the place
/// of an active one, and clears it when the review ends.
export const aiDiffOwnerCtx = $ctx<DiffOwnerRecord | null, 'aiDiffOwner'>(
  null,
  'aiDiffOwner'
)

withMeta(aiDiffOwnerCtx, {
  displayName: 'Ctx<aiDiffOwner>',
  group: 'AI',
})

/// The count of starts of a diff review in `state`.
export function diffStarts(state: EditorState): number {
  return diffActionsPanelKey.getState(state) ?? 0
}

/// The record of the active diff review of `state`, or `null` when no
/// review is active or the record is of an earlier review.
export function currentDiffOwner(
  ctx: Ctx,
  state: EditorState
): DiffOwnerRecord | null {
  if (!diffPluginKey.getState(state)?.active) return null
  if (!ctx.isInjected(aiDiffOwnerCtx.key)) return null
  const record = ctx.get(aiDiffOwnerCtx.key)
  return record && record.start === diffStarts(state) ? record : null
}
