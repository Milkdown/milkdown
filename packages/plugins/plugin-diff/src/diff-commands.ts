import type { Node } from '@milkdown/prose/model'
import type { Command, Transaction } from '@milkdown/prose/state'

import { parserCtx } from '@milkdown/core'
import { $command } from '@milkdown/utils'

import type { DiffAction, DiffRange, DiffState } from './types'

import { containsChange, isPendingRange } from './__internal__/pending-range'
import { withMeta } from './__internal__/with-meta'
import {
  diffPluginKey,
  getPendingChanges,
  isChangeRejected,
} from './diff-plugin'

/**
 * Apply pending (non-rejected) changes from last to first.
 * Reverse iteration is safe because changeset guarantees
 * changes are ordered and non-overlapping.
 */
function applyPendingChanges(
  tr: Transaction,
  diffState: DiffState,
  range?: DiffRange
): Transaction {
  const pending = getPendingChanges(diffState)
  for (let i = pending.length - 1; i >= 0; i--) {
    const change = pending[i]!
    if (range && !containsChange(range, change)) continue
    const newContent = diffState.newDoc.slice(change.fromB, change.toB)
    tr = tr.replace(change.fromA, change.toA, newContent)
  }
  return tr
}

/// Start a diff review with modified markdown.
export const startDiffReviewCmd = $command('StartDiffReview', (ctx) => {
  return (modifiedMarkdown?: string) => (state, dispatch) => {
    if (modifiedMarkdown == null) return false

    const parser = ctx.get(parserCtx)
    const newDoc = parser(modifiedMarkdown)
    if (!newDoc) return false

    if (dispatch) {
      const tr = state.tr.setMeta(diffPluginKey, {
        type: 'start',
        newDoc,
      } satisfies DiffAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(startDiffReviewCmd, {
  displayName: 'Command<startDiffReview>',
  group: 'Diff',
})

/// Start a diff review with a pre-parsed document node.
/// Avoids the serialize→parse round-trip of startDiffReviewCmd.
export const startDiffReviewFromDocCmd = $command(
  'StartDiffReviewFromDoc',
  () => {
    return (newDoc?: Node) => (state, dispatch) => {
      if (!newDoc) return false
      if (newDoc.type !== state.doc.type) return false

      if (dispatch) {
        const tr = state.tr.setMeta(diffPluginKey, {
          type: 'start',
          newDoc,
        } satisfies DiffAction)
        dispatch(tr)
      }
      return true
    }
  }
)

withMeta(startDiffReviewFromDocCmd, {
  displayName: 'Command<startDiffReviewFromDoc>',
  group: 'Diff',
})

/// Accept a single pending change by index.
export const acceptDiffChunkCmd = $command('AcceptDiffChunk', () => {
  return (changeIndex?: number) => (state, dispatch) => {
    if (changeIndex == null) return false

    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    const pending = getPendingChanges(diffState)
    const change = pending[changeIndex]
    if (!change) return false

    if (dispatch) {
      // The replace runs in two phases. It changes the doc, which
      // triggers a recompute in the `apply()` of the plugin. The
      // 'accept' meta then does nothing, because the accepted change
      // leaves the recomputed diff on its own.
      const newContent = diffState.newDoc.slice(change.fromB, change.toB)
      let tr = state.tr.replace(change.fromA, change.toA, newContent)

      tr = tr.setMeta(diffPluginKey, {
        type: 'accept',
        changeIndex,
      } satisfies DiffAction)

      dispatch(tr)
    }
    return true
  }
})

withMeta(acceptDiffChunkCmd, {
  displayName: 'Command<acceptDiffChunk>',
  group: 'Diff',
})

/// Reject a single pending change by index.
export const rejectDiffChunkCmd = $command('RejectDiffChunk', () => {
  return (changeIndex?: number) => (state, dispatch) => {
    if (changeIndex == null) return false

    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    const pending = getPendingChanges(diffState)
    const change = pending[changeIndex]
    if (!change) return false

    if (dispatch) {
      // Send the range directly instead of the index, because pending
      // indices shift as changes are rejected.
      const tr = state.tr.setMeta(diffPluginKey, {
        type: 'reject',
        fromA: change.fromA,
        toA: change.toA,
        fromB: change.fromB,
        toB: change.toB,
      } satisfies DiffAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(rejectDiffChunkCmd, {
  displayName: 'Command<rejectDiffChunk>',
  group: 'Diff',
})

/// @internal
export function acceptDiffRange(range?: DiffRange): Command {
  return (state, dispatch) => {
    if (!range) return false
    const diffState = diffPluginKey.getState(state)
    if (!diffState || !isPendingRange(state.doc, diffState, range)) return false

    if (dispatch) {
      // A custom block can span a rejected edit. Apply only its pending
      // changes in that case, just as Accept All does for the whole doc.
      const tr = isChangeRejected(range, diffState.rejectedRanges)
        ? applyPendingChanges(state.tr, diffState, range)
        : state.tr.replace(
            range.fromA,
            range.toA,
            diffState.newDoc.slice(range.fromB, range.toB)
          )
      dispatch(
        tr.setMeta(diffPluginKey, {
          type: 'acceptRange',
          range,
        } satisfies DiffAction)
      )
    }
    return true
  }
}

/// Accept a diff by explicit range. Used for merged custom block changes
/// (tables, image-blocks, code blocks) where multiple sub-changes are
/// grouped into a single visual change.
export const acceptDiffRangeCmd = $command(
  'AcceptDiffRange',
  () => acceptDiffRange
)

withMeta(acceptDiffRangeCmd, {
  displayName: 'Command<acceptDiffRange>',
  group: 'Diff',
})

/// Reject a diff by explicit range.
export const rejectDiffRangeCmd = $command('RejectDiffRange', () => {
  return (range?: DiffRange) => (state, dispatch) => {
    if (!range) return false

    const diffState = diffPluginKey.getState(state)
    if (!diffState || !isPendingRange(state.doc, diffState, range)) return false

    if (dispatch) {
      const tr = state.tr.setMeta(diffPluginKey, {
        type: 'rejectRange',
        range,
      } satisfies DiffAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(rejectDiffRangeCmd, {
  displayName: 'Command<rejectDiffRange>',
  group: 'Diff',
})

/// Accept all remaining pending changes.
export const acceptAllDiffsCmd = $command('AcceptAllDiffs', () => {
  return () => (state, dispatch) => {
    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    if (dispatch) {
      const tr =
        diffState.rejectedRanges.length === 0
          ? state.tr.replaceWith(
              // Fast path: with no rejection, one replace covers the
              // whole document. Several sequential replaces would drift
              // the positions.
              0,
              state.doc.content.size,
              diffState.newDoc.content
            )
          : applyPendingChanges(state.tr, diffState)

      dispatch(
        tr.setMeta(diffPluginKey, {
          type: 'acceptAll',
        } satisfies DiffAction)
      )
    }
    return true
  }
})

withMeta(acceptAllDiffsCmd, {
  displayName: 'Command<acceptAllDiffs>',
  group: 'Diff',
})

/// Clear the diff review and unlock the editor.
export const clearDiffReviewCmd = $command('ClearDiffReview', () => {
  return () => (state, dispatch) => {
    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    if (dispatch) {
      const tr = state.tr.setMeta(diffPluginKey, {
        type: 'clear',
      } satisfies DiffAction)
      dispatch(tr)
    }
    return true
  }
})

withMeta(clearDiffReviewCmd, {
  displayName: 'Command<clearDiffReview>',
  group: 'Diff',
})
