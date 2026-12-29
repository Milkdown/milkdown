import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'
import type { Transform } from '@milkdown/prose/transform'

import { editorHistoryCtx, parserCtx } from '@milkdown/core'
import { joinTouching } from '@milkdown/prose'
import { Transform as DocTransform } from '@milkdown/prose/transform'
import { $command } from '@milkdown/utils'

import type {
  DiffAction,
  DiffConfig,
  DiffRange,
  DiffState,
  DiffUnit,
} from './types'

import { withMeta } from './__internal__/with-meta'
import {
  computeReview,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  intersects,
  mapRejectedRanges,
} from './diff-plugin'
import { canApplyRange, undoesReject } from './units'

/// Whether an accept can apply `range`: its replace does not undo a
/// reject, changes `doc`, and puts the content of newDoc in its place as
/// it is, in the same types of parent nodes as in newDoc. A filler block
/// that the replace adds after it counts. See `undoesReject` and
/// `canApplyRange`.
const fits = (doc: Node, diffState: DiffState, range: DiffRange) =>
  !undoesReject(range, diffState.rejectedRanges) &&
  canApplyRange(doc, diffState.newDoc, range, { filler: true })

/// Apply the pending (non-rejected) changes that can apply, in `tr`. Each
/// unit applies as one replace, and the units that touch apply as one
/// replace too. See `getPendingUnits` and `joinTouching`.
///
/// A pass goes from the last range to the first, so a replace does not
/// move the ranges before it. It applies each range that `fits` and skips
/// the others. A skipped range can apply after its neighbours did, such
/// as the delete of a filler paragraph after an insert next to it. So
/// the passes repeat while a pass applies a range. The skipped ranges
/// are mapped through the replaces of the pass. At the start of each
/// pass, the rejected ranges are mapped through all replaces so far, as
/// the plugin maps them, so the check of each pass sees them at their
/// place in `tr.doc`.
///
/// Return the number of ranges that are left.
export function applyPendingChanges(
  tr: Transform,
  diffState: DiffState
): number {
  let ranges = joinTouching(getPendingUnits(diffState))
  // A pass that applies no range ends the loop, so each pass but the last
  // makes the ranges fewer.
  while (ranges.length > 0) {
    const start = tr.steps.length
    const current: DiffState = {
      ...diffState,
      rejectedRanges: mapRejectedRanges(diffState.rejectedRanges, tr.mapping),
    }
    const skipped: DiffRange[] = []
    for (let i = ranges.length - 1; i >= 0; i--) {
      const range = ranges[i]!
      if (!fits(tr.doc, current, range)) {
        skipped.unshift(range)
        continue
      }
      tr.replace(
        range.fromA,
        range.toA,
        diffState.newDoc.slice(range.fromB, range.toB)
      )
    }
    if (skipped.length === ranges.length) break
    const mapping = tr.mapping.slice(start)
    ranges = skipped.map((range) => {
      const fromA = mapping.map(range.fromA, 1)
      const toA = Math.max(fromA, mapping.map(range.toA, -1))
      return { ...range, fromA, toA }
    })
  }
  return ranges.length
}

/// Return the document that the editor has after a review from `doc` to
/// `newDoc`, when the user accepts each change that the review shows.
/// The function computes the changes and the units as the plugin does
/// when a review starts, with the `ignoreAttrs` of `config`, and applies
/// them as `acceptAllDiffsCmd` does after a reject: each unit as one
/// replace, from the last to the first, and a unit that cannot apply is
/// skipped. It does not change `doc` or `newDoc`. It returns `doc` when
/// the diff finds no change.
///
/// Where `newDoc` differs from `doc` only in an attr of `ignoreAttrs`,
/// or in a trailing empty paragraph that the review does not show, the
/// result has the content of `doc`. A unit that cannot apply, which
/// accept all would also skip, is not in the result either. Use the
/// result as the target of a review: accept all then gives the result,
/// and a review of the result shows the same changes as a review of
/// `newDoc` when each unit applies. In most cases the accept of each
/// chunk, and an accept after a reject, give the same document as
/// accept all, and no accept applies a change that the review does not
/// show.
///
/// Known limits, where this is not true:
///
/// - A change that splits a list, joins lists, or crosses the boundary
///   between two lists that differ only in an attr of `ignoreAttrs`,
///   such as the marker of a bullet list or the delimiter of an ordered
///   list. The diff can pair the lists in another way after each
///   accept. Then the accept of each chunk can give a list another
///   marker than accept all.
/// - An empty paragraph that becomes the last block during the review.
///   The review does not show the delete of an empty paragraph at the
///   end, so the accept of each chunk can leave an empty paragraph at
///   the end that accept all deletes. For the same reason, a second
///   call with the result as `newDoc` can give another number of empty
///   paragraphs at the end.
///
/// ```ts
/// const config = ctx.get(diffConfig.key)
/// const target = computeAcceptedDoc(view.state.doc, proposed, config)
/// commands.call(startDiffReviewFromDocCmd.key, target)
/// ```
export function computeAcceptedDoc(
  doc: Node,
  newDoc: Node,
  config: Pick<DiffConfig, 'ignoreAttrs'>
): Node {
  const review = computeReview(doc, newDoc, config.ignoreAttrs)
  if (!review) return doc
  const tr = new DocTransform(doc)
  applyPendingChanges(tr, {
    newDoc,
    ...review,
    rejectedRanges: [],
    active: true,
  })
  return tr.doc
}

/// Return the range that `acceptDiffRangeCmd` applies for `range`, or
/// `null` when the command returns `false`: the range would undo a
/// reject, or its replace does not change `doc` or does not put the
/// content of newDoc in its place as it is. A user interface can call it
/// to disable the accept button of a chunk that an accept cannot apply.
export function acceptableRange(
  diffState: DiffState,
  doc: Node,
  range: DiffRange
): DiffRange | null {
  const grown = growToUnits(range, getPendingUnits(diffState))
  return fits(doc, diffState, grown) ? grown : null
}

/// The first index in `units` for which `test` is true, or
/// `units.length`. `test` must be false, then true, in the order of
/// `units`.
function firstIndex(
  units: readonly DiffUnit[],
  test: (unit: DiffUnit) => boolean
): number {
  let lo = 0
  let hi = units.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (test(units[mid]!)) hi = mid
    else lo = mid + 1
  }
  return lo
}

/// Grow `range` to cover each unit of more than one change that it
/// intersects. The units are in the order of both docs and do not
/// overlap, so a binary search finds the units that can intersect it.
function growToUnits(range: DiffRange, units: readonly DiffUnit[]): DiffRange {
  let grown = { ...range }
  let changed = true
  while (changed) {
    changed = false
    // A unit that ends before the range in both docs, or starts after
    // it in both docs, cannot intersect it.
    const start = firstIndex(
      units,
      (unit) => unit.toA >= grown.fromA || unit.toB >= grown.fromB
    )
    const end = firstIndex(
      units,
      (unit) => unit.fromA > grown.toA && unit.fromB > grown.toB
    )
    for (const unit of units.slice(start, end)) {
      if (unit.changes.length < 2) continue
      if (!unit.changes.some((change) => intersects(grown, change))) continue
      const next = {
        fromA: Math.min(grown.fromA, unit.fromA),
        toA: Math.max(grown.toA, unit.toA),
        fromB: Math.min(grown.fromB, unit.fromB),
        toB: Math.max(grown.toB, unit.toB),
      }
      if (
        next.fromA !== grown.fromA ||
        next.toA !== grown.toA ||
        next.fromB !== grown.fromB ||
        next.toB !== grown.toB
      ) {
        grown = next
        changed = true
      }
    }
  }
  return grown
}

/// Make an accept start an undo step of its own.
function newUndoStep(ctx: Ctx, tr: Transaction): Transaction {
  return ctx.get(editorHistoryCtx)?.closeGroup(tr) ?? tr
}

/// Whether the transaction filters of all plugins let `tr` through. A
/// plugin can block the actions of a review, as the streaming plugin does
/// during a stream. The state then drops the transaction. A command must
/// return `false` for an action that the state drops.
const passesFilters = (state: EditorState, tr: Transaction) =>
  state.plugins.every(
    (plugin) => plugin.spec.filterTransaction?.call(plugin, tr, state) ?? true
  )

/// Dispatch `tr`, which has the action of a command. Return `false` and
/// dispatch nothing when a plugin blocks the transaction. `prepare`
/// changes the transaction only when the command dispatches it.
function send(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  tr: Transaction,
  prepare: (tr: Transaction) => Transaction = (tr) => tr
): boolean {
  if (!passesFilters(state, tr)) return false
  dispatch?.(prepare(tr))
  return true
}

/// Start a diff review with modified markdown.
export const startDiffReviewCmd = $command('StartDiffReview', (ctx) => {
  return (modifiedMarkdown?: string) => (state, dispatch) => {
    if (modifiedMarkdown == null) return false

    const parser = ctx.get(parserCtx)
    const newDoc = parser(modifiedMarkdown)
    if (!newDoc) return false

    const tr = state.tr.setMeta(diffPluginKey, {
      type: 'start',
      newDoc,
    } satisfies DiffAction)
    return send(state, dispatch, tr)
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

      const tr = state.tr.setMeta(diffPluginKey, {
        type: 'start',
        newDoc,
      } satisfies DiffAction)
      return send(state, dispatch, tr)
    }
  }
)

withMeta(startDiffReviewFromDocCmd, {
  displayName: 'Command<startDiffReviewFromDoc>',
  group: 'Diff',
})

/// Accept a single pending change by index. The index is in the list of
/// `getPendingChanges`. A reject removes a change from that list, so an
/// index that you keep can then name a different change. The version of
/// the diff state does not show this. For a delayed action, keep the unit
/// from `getPendingUnits` and use `acceptDiffRangeCmd`.
///
/// The command accepts the whole unit of the change, as one replace. See
/// `getPendingUnits`. It returns `false` and changes nothing when the
/// replace would undo a reject, does not change the doc, or does not put
/// the content of the unit in its place as it is in newDoc. Thus an
/// accept that returns `true` always changes the doc. See `undoesReject`.
export const acceptDiffChunkCmd = $command('AcceptDiffChunk', (ctx) => {
  return (changeIndex?: number) => (state, dispatch) => {
    if (changeIndex == null) return false

    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    const pending = getPendingChanges(diffState)
    const change = pending[changeIndex]
    if (!change) return false

    const unit = getPendingUnits(diffState).find((u) =>
      u.changes.includes(change)
    )
    if (!unit || !fits(state.doc, diffState, unit)) return false

    // The replace runs in two phases. It changes the doc, which
    // triggers a recompute in the `apply()` of the plugin. The
    // 'accept' meta then does nothing, because the accepted change
    // leaves the recomputed diff on its own.
    const newContent = diffState.newDoc.slice(unit.fromB, unit.toB)
    const tr = state.tr
      .replace(unit.fromA, unit.toA, newContent)
      .setMeta(diffPluginKey, {
        type: 'accept',
        changeIndex,
      } satisfies DiffAction)
    return send(state, dispatch, tr, (tr) => newUndoStep(ctx, tr))
  }
})

withMeta(acceptDiffChunkCmd, {
  displayName: 'Command<acceptDiffChunk>',
  group: 'Diff',
})

/// Reject a single pending change by index. The index is in the list of
/// `getPendingChanges`. The plugin rejects the whole unit of the change.
/// See `getPendingUnits`. As for `acceptDiffChunkCmd`, an index that you
/// keep can name a different change after a reject. For a delayed action,
/// keep the unit and use `rejectDiffRangeCmd`.
export const rejectDiffChunkCmd = $command('RejectDiffChunk', () => {
  return (changeIndex?: number) => (state, dispatch) => {
    if (changeIndex == null) return false

    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    const pending = getPendingChanges(diffState)
    const change = pending[changeIndex]
    if (!change) return false

    // Send the ranges instead of the index, because pending indices
    // shift as changes are rejected. A deletion has an empty range of
    // newDoc, so its range of the current doc tells it from another
    // deletion at the same place.
    const tr = state.tr.setMeta(diffPluginKey, {
      type: 'reject',
      fromA: change.fromA,
      toA: change.toA,
      fromB: change.fromB,
      toB: change.toB,
    } satisfies DiffAction)
    return send(state, dispatch, tr)
  }
})

withMeta(rejectDiffChunkCmd, {
  displayName: 'Command<rejectDiffChunk>',
  group: 'Diff',
})

/// Accept a diff by explicit range. Used for merged custom block changes
/// (tables, image-blocks, code blocks) where multiple sub-changes are
/// grouped into a single visual change.
///
/// The range grows to cover each unit of more than one change that it
/// intersects. See `getPendingUnits`. The command returns `false` and
/// changes nothing when the replace would undo a reject, does not change
/// the doc, or does not put the content of the range in its place as it
/// is in newDoc. So an accept never applies a rejected change, also when
/// the range covers one, apart from repeated content (see
/// `isChangeRejected`). See `acceptableRange` and `undoesReject`.
export const acceptDiffRangeCmd = $command('AcceptDiffRange', (ctx) => {
  return (input?: DiffRange) => (state, dispatch) => {
    if (!input) return false

    const diffState = diffPluginKey.getState(state)
    if (
      !diffState ||
      (input.version != null && input.version !== diffState.version)
    )
      return false

    const range = acceptableRange(diffState, state.doc, input)
    if (!range) return false

    const newContent = diffState.newDoc.slice(range.fromB, range.toB)
    const tr = state.tr
      .replace(range.fromA, range.toA, newContent)
      .setMeta(diffPluginKey, {
        type: 'acceptRange',
        range,
      } satisfies DiffAction)
    return send(state, dispatch, tr, (tr) => newUndoStep(ctx, tr))
  }
})

withMeta(acceptDiffRangeCmd, {
  displayName: 'Command<acceptDiffRange>',
  group: 'Diff',
})

/// Reject a diff by explicit range. The plugin rejects each change that
/// the range overlaps, each deletion in the range, and the whole unit of
/// each of these changes. See `getPendingUnits`.
export const rejectDiffRangeCmd = $command('RejectDiffRange', () => {
  return (range?: DiffRange) => (state, dispatch) => {
    if (!range) return false

    const diffState = diffPluginKey.getState(state)
    if (
      !diffState ||
      (range.version != null && range.version !== diffState.version)
    )
      return false

    const tr = state.tr.setMeta(diffPluginKey, {
      type: 'rejectRange',
      range,
    } satisfies DiffAction)
    return send(state, dispatch, tr)
  }
})

withMeta(rejectDiffRangeCmd, {
  displayName: 'Command<rejectDiffRange>',
  group: 'Diff',
})

/// Accept all remaining pending changes, in one transaction. With no
/// reject, one replace puts in the whole new doc, and the review ends.
///
/// With a rejected change, each unit applies as one replace, and the
/// units that touch apply as one replace. A replace that would undo a
/// reject, does not change the doc, or does not put its content in its
/// place as it is in newDoc is skipped. The others apply. When no
/// replace is skipped, the review ends. Else it stays open with the
/// changes that are left. The command returns `false` and changes
/// nothing when no replace can apply. The last replace can leave a
/// filler block, such as an empty paragraph.
export const acceptAllDiffsCmd = $command('AcceptAllDiffs', (ctx) => {
  return () => (state, dispatch) => {
    const diffState = diffPluginKey.getState(state)
    if (!diffState) return false

    const tr = state.tr
    let left = 0
    if (diffState.rejectedRanges.length === 0) {
      // Fast path: with no rejection, one replace covers the whole
      // document. Several sequential replaces would drift the positions.
      tr.replaceWith(0, state.doc.content.size, diffState.newDoc.content)
    } else {
      left = applyPendingChanges(tr, diffState)
      if (!tr.docChanged) return false
    }

    // With changes that are left, the plugin computes the diff again
    // and keeps the review open.
    const action: DiffAction =
      left === 0 ? { type: 'acceptAll' } : { type: 'acceptAll', partial: true }
    tr.setMeta(diffPluginKey, action)
    return send(state, dispatch, tr, (tr) => newUndoStep(ctx, tr))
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

    const tr = state.tr.setMeta(diffPluginKey, {
      type: 'clear',
    } satisfies DiffAction)
    return send(state, dispatch, tr)
  }
})

withMeta(clearDiffReviewCmd, {
  displayName: 'Command<clearDiffReview>',
  group: 'Diff',
})
