import type { ComputeDocDiffOptions } from '@milkdown/prose'
import type { Node } from '@milkdown/prose/model'
import type { Mapping } from '@milkdown/prose/transform'

import { computeDocDiff } from '@milkdown/prose'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type { DiffAction, DiffState, RejectedRange } from './types'

import { settleTrailingPlaceholder } from './__internal__/trailing-placeholder'
import { withMeta } from './__internal__/with-meta'
import { diffConfig } from './diff-config'

/// The plugin key for accessing diff state.
export const diffPluginKey = new PluginKey<DiffState | null>('MILKDOWN_DIFF')

function computeChanges(
  doc: Node,
  newDoc: Node,
  options?: ComputeDocDiffOptions
) {
  return settleTrailingPlaceholder(doc, computeDocDiff(doc, newDoc, options))
}

function recomputeChanges(
  doc: Node,
  state: DiffState,
  options?: ComputeDocDiffOptions
): DiffState {
  const changes = computeChanges(doc, state.newDoc, options)
  return { ...state, changes }
}

/// Check if a change is rejected. A rejected range keeps its range of
/// newDoc, and its range of the current doc when the reject had one. The
/// plugin maps the range of the current doc through each change of the
/// doc.
///
/// - A change with content in newDoc is rejected when its range of
///   newDoc overlaps the range of newDoc of a rejected range.
/// - A deletion has an empty range in newDoc, so its deleted range of
///   the current doc tells if it is rejected. It is rejected when this
///   range shares content with the non-empty range of the current doc of
///   a rejected range. So a deletion of content that a reject kept stays
///   rejected, also when the next diff puts it at another position of
///   newDoc or splits it in two. Two deletions that only touch share no
///   content, so a reject of one keeps the other pending. An empty range
///   of the current doc, such as that of a rejected insert, keeps no
///   content, so it rejects no deletion.
/// - Known limits: a deletion that overlaps a rejected range is rejected
///   as a whole, also the part that is outside the range. And when the
///   next diff joins a pending deletion to a rejected change with content
///   in newDoc, the joined change overlaps the rejected range of newDoc,
///   so the deletion is rejected with it.
/// - A rejected range with no range of the current doc rejects a
///   deletion only when the deletion is strictly inside it in newDoc, or
///   when both are empty and at the same position.
export function isChangeRejected(
  change: { fromA?: number; toA?: number; fromB: number; toB: number },
  rejectedRanges: ReadonlyArray<RejectedRange>
): boolean {
  return rejectedRanges.some((r) => {
    const hasA =
      r.fromA != null &&
      r.toA != null &&
      change.fromA != null &&
      change.toA != null
    if (change.fromB < change.toB)
      return change.fromB < r.toB && change.toB > r.fromB
    if (!hasA) {
      const pos = change.fromB
      if (r.fromB < r.toB) return r.fromB < pos && pos < r.toB
      return r.fromB === pos
    }
    return r.fromA! < r.toA! && change.fromA! < r.toA! && change.toA! > r.fromA!
  })
}

/// Get only the pending (non-rejected) changes.
export function getPendingChanges(state: DiffState) {
  return state.changes.filter((c) => !isChangeRejected(c, state.rejectedRanges))
}

/// Map the ranges of the current doc of the rejected ranges through a
/// change of the doc.
function mapRejectedRanges(
  ranges: readonly RejectedRange[],
  mapping: Mapping
): RejectedRange[] {
  return ranges.map((r) => {
    if (r.fromA == null || r.toA == null) return r
    const fromA = mapping.map(r.fromA, 1)
    const toA = Math.max(fromA, mapping.map(r.toA, -1))
    return { ...r, fromA, toA }
  })
}

const sameRange = (a: RejectedRange, b: RejectedRange) =>
  a.fromA === b.fromA &&
  a.toA === b.toA &&
  a.fromB === b.fromB &&
  a.toB === b.toB

/// Add the rejected range for a reject of `range`. The range keeps its
/// range of the current doc when it has one, so a deletion in it, also
/// one at its edge in newDoc, is rejected too. See `isChangeRejected`. A
/// range that is already rejected is not added again.
function reject(
  state: DiffState,
  range: { fromA?: number; toA?: number; fromB: number; toB: number }
): DiffState {
  const { fromA, toA, fromB, toB } = range
  const rejected: RejectedRange =
    fromA == null || toA == null ? { fromB, toB } : { fromA, toA, fromB, toB }
  if (state.rejectedRanges.some((r) => sameRange(r, rejected))) return state
  return { ...state, rejectedRanges: [...state.rejectedRanges, rejected] }
}

/// The ProseMirror plugin that manages diff state.
export const diffPlugin = $prose((ctx) => {
  const config = ctx.get(diffConfig.key)

  // A review with no change has nothing to accept or reject, and it
  // would only lock the editor. Do not start it.
  const startReview = (doc: Node, newDoc: Node): DiffState | null => {
    const changes = computeChanges(doc, newDoc, {
      ignoreAttrs: config.ignoreAttrs,
    })
    if (changes.length === 0) return null
    return { newDoc, changes, rejectedRanges: [], active: true }
  }

  return new Plugin<DiffState | null>({
    key: diffPluginKey,
    state: {
      init: () => null,
      apply(tr, value, _oldEditorState, newEditorState) {
        const action = tr.getMeta(diffPluginKey) as DiffAction | undefined

        if (!value) {
          if (action?.type === 'start')
            return startReview(newEditorState.doc, action.newDoc)
          return null
        }

        // If document changed (from accept), recompute diff
        // The accepted change naturally disappears from the new diff
        let state = value
        if (tr.docChanged && state.active) {
          state = recomputeChanges(newEditorState.doc, state, {
            ignoreAttrs: config.ignoreAttrs,
          })
          state = {
            ...state,
            rejectedRanges: mapRejectedRanges(state.rejectedRanges, tr.mapping),
          }
        }

        if (!action) return state

        let result: DiffState
        switch (action.type) {
          case 'start':
            return startReview(newEditorState.doc, action.newDoc)

          case 'accept':
          case 'acceptRange':
            // The document change is handled above via tr.docChanged
            result = state
            break

          case 'reject':
            result = reject(state, action)
            break

          case 'rejectRange':
            result = reject(state, action.range)
            break

          case 'acceptAll':
          case 'clear':
            return null

          default:
            return state
        }

        // Auto-deactivate when all changes have been resolved
        if (result.active && getPendingChanges(result).length === 0) return null
        return result
      },
    },
    filterTransaction(tr, editorState) {
      const diffState = diffPluginKey.getState(editorState)
      if (!diffState?.active) return true

      if (tr.getMeta(diffPluginKey)) return true

      if (tr.docChanged) return false

      return true
    },
  })
})

withMeta(diffPlugin, {
  displayName: 'Prose<diff>',
  group: 'Diff',
})
