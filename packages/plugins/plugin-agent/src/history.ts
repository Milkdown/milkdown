import { closeHistory } from '@milkdown/prose/history'

import type { AgentHistory } from './types'

/// The history adapter for `prosemirror-history`, which
/// `@milkdown/plugin-history` uses. Set it in `agentConfig`:
///
/// ```ts
/// ctx.update(agentConfig.key, (prev) => ({
///   ...prev,
///   history: proseHistoryAdapter,
/// }))
/// ```
///
/// `beginWrite` closes the history on the transaction of the change, and
/// `endWrite` returns a transaction that only closes the history. Thus
/// each change of the agent is one undo step. It does not
/// join a change of the user that comes right before or after it.
/// Without this adapter, the history puts two changes in one step when
/// they come less than 500 ms apart and touch the same place.
///
/// This adapter cannot put several changes of the agent in one undo
/// step. The history of ProseMirror has no public way to add a change to
/// an earlier group when time passed or when the change is at another
/// place.
export const proseHistoryAdapter: AgentHistory = {
  beginWrite: (tr) => closeHistory(tr),
  endWrite: (state) => closeHistory(state.tr),
}
