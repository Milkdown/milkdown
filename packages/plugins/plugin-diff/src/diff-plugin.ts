import type { ComputeDocDiffOptions } from '@milkdown/prose'
import type { Node } from '@milkdown/prose/model'
import type { Mappable } from '@milkdown/prose/transform'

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

/// Check if a change overlaps with any rejected range, in the new document
/// or in the current one. A change that only deletes content is empty in the
/// new document, so only the current one can show the overlap.
export function isChangeRejected(
  change: RejectedRange,
  rejectedRanges: readonly RejectedRange[]
): boolean {
  return rejectedRanges.some(
    (r) =>
      (change.fromB < r.toB && change.toB > r.fromB) ||
      (change.fromA != null &&
        change.toA != null &&
        r.fromA != null &&
        r.toA != null &&
        Math.max(change.fromA, r.fromA) < Math.min(change.toA, r.toA))
  )
}

/// Move the rejected ranges to their place after an accepted change.
function mapRejectedRanges(
  rejectedRanges: readonly RejectedRange[],
  mapping: Mappable
): RejectedRange[] {
  return rejectedRanges.map((range) =>
    range.fromA == null || range.toA == null
      ? range
      : {
          ...range,
          fromA: mapping.map(range.fromA, 1),
          toA: mapping.map(range.toA, -1),
        }
  )
}

/// Get only the pending (non-rejected) changes.
export function getPendingChanges(state: DiffState) {
  return state.changes.filter((c) => !isChangeRejected(c, state.rejectedRanges))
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
          state.rejectedRanges = mapRejectedRanges(
            state.rejectedRanges,
            tr.mapping
          )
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
            result = {
              ...state,
              rejectedRanges: [
                ...state.rejectedRanges,
                {
                  fromA: action.fromA,
                  toA: action.toA,
                  fromB: action.fromB,
                  toB: action.toB,
                },
              ],
            }
            break

          case 'rejectRange':
            result = {
              ...state,
              rejectedRanges: [...state.rejectedRanges, { ...action.range }],
            }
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
