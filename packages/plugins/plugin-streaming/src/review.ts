import type { Ctx } from '@milkdown/ctx'
import type { DiffAction } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { diffPluginKey } from '@milkdown/plugin-diff'

import type { StreamingState } from './types'

import { performFlush } from './flush'

/// The document with the content of a review session in its range. It is
/// `null` when the session has no content yet, or when the content does not
/// parse. The document of the editor does not change.
export function reviewTarget(
  ctx: Ctx,
  state: EditorState,
  session: StreamingState
): Node | null {
  if (!session.buffer) return null
  const { tr, newDoc } = performFlush(ctx, state.tr, session)
  return newDoc && tr.doc
}

/// Make `target` the target of the diff review. An active review gets the
/// new target. The review ends when the target has no change.
export function startReview(tr: Transaction, target: Node): Transaction {
  return tr.setMeta(diffPluginKey, {
    type: 'start',
    newDoc: target,
  } satisfies DiffAction)
}
