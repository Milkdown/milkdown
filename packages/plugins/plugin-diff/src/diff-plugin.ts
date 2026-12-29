import type { ComputeDocDiffOptions } from '@milkdown/prose'
import type { Change } from '@milkdown/prose/changeset'
import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'
import type { Mapping } from '@milkdown/prose/transform'

import { computeDocDiff } from '@milkdown/prose'
import { keydownHandler } from '@milkdown/prose/keymap'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type {
  DiffAction,
  DiffConfig,
  DiffRange,
  DiffState,
  DiffUnit,
  RejectedRange,
} from './types'

import { rebaseTarget } from './__internal__/rebase'
import {
  settleTrailingPlaceholder,
  trailingEmptyBlockStart,
} from './__internal__/trailing-placeholder'
import { expandToWholeWords } from './__internal__/whole-words'
import { withMeta } from './__internal__/with-meta'
import { diffConfig } from './diff-config'
import { groupDiffUnits } from './units'

/// The plugin key for accessing diff state.
export const diffPluginKey = new PluginKey<DiffState | null>('MILKDOWN_DIFF')

function reviewing(state: EditorState) {
  return !!diffPluginKey.getState(state)?.active
}

function computeChanges(
  doc: Node,
  newDoc: Node,
  options?: ComputeDocDiffOptions
) {
  const changes = computeDocDiff(doc, newDoc, options)
  return settleTrailingPlaceholder(
    doc,
    expandToWholeWords(doc, newDoc, changes)
  )
}

function recomputeChanges(
  doc: Node,
  state: DiffState,
  options?: ComputeDocDiffOptions
): DiffState {
  const changes = computeChanges(doc, state.newDoc, options)
  return { ...state, changes }
}

/// The changes and the units of a new review from `doc` to `newDoc`, as
/// the plugin computes them when a review starts, or `null` when the
/// diff finds no change. It is not part of the public API.
export function computeReview(
  doc: Node,
  newDoc: Node,
  ignoreAttrs: DiffConfig['ignoreAttrs']
): Pick<DiffState, 'changes' | 'units'> | null {
  const changes = computeChanges(doc, newDoc, { ignoreAttrs })
  if (changes.length === 0) return null
  return { changes, units: groupDiffUnits(doc, newDoc, changes) }
}

/// Group the pending changes of `state` into units. See `getPendingUnits`.
function withUnits(doc: Node, state: DiffState): DiffState {
  const pending = getPendingChanges(state)
  const units = groupDiffUnits(doc, state.newDoc, pending, state.rejectedRanges)
  return { ...state, units }
}

/// Check if a change is rejected. A rejected range keeps its range of
/// newDoc, and its range of the current doc when the reject had one. The
/// plugin maps the range of the current doc through each change of the
/// doc.
///
/// - A change with content in newDoc is rejected when its range of
///   newDoc overlaps the range of newDoc of a rejected range, and its
///   range of the current doc is inside the range of the current doc of
///   that rejected range. A rejected insert has an empty range of the
///   current doc. An accept next to it can move that point, so it
///   rejects each insert that overlaps it in newDoc. Thus a rejected
///   change stays rejected, apart from repeated content (see below).
/// - Known limit: when the next diff joins a pending deletion to a
///   rejected change, the joined change is larger in the current doc. It
///   is another change, and it stays pending. Its accept would undo the
///   reject, so each accept command returns `false` for it. It can only
///   be rejected. See `undoesReject`.
/// - Known limit: content that a reject kept can also come back as new
///   changes that replace it, such as the replace of `raq` with `zeq` in
///   a list item. Their accepts return `false`, and the user must
///   reject them.
/// - Known limit: when newDoc has the same content more than once, the
///   diff after an accept can match an accepted copy to the place of a
///   rejected copy. The rejected copy then shows as a new change, which
///   is pending.
/// - A deletion has an empty range in newDoc, so its deleted range of
///   the current doc tells if it is rejected. It is rejected when this
///   range shares content with the non-empty range of the current doc of
///   a rejected range. So a deletion of content that a reject kept stays
///   rejected, also when the next diff puts it at another position of
///   newDoc or splits it in two. Two deletions that only touch share no
///   content, so a reject of one keeps the other pending. An empty range
///   of the current doc, such as that of a rejected insert, keeps no
///   content, so it rejects no deletion.
/// - Known limit: a deletion that overlaps a rejected range is rejected
///   as a whole, also the part that is outside the range.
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
    if (change.fromB < change.toB) {
      if (change.fromB >= r.toB || change.toB <= r.fromB) return false
      if (!hasA) return true
      // A rejected insert keeps an empty range of the current doc. An
      // accept next to it can move that point, so a pure insert that
      // overlaps it in newDoc is rejected wherever it is.
      if (r.fromA === r.toA) return change.fromA === change.toA
      return r.fromA! <= change.fromA! && change.toA! <= r.toA!
    }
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

/// Get the pending changes, grouped into the units that a review accepts
/// or rejects as one. The plugin groups the pending changes after each
/// change of the doc and after each reject, and keeps the units in the
/// state. A state with no `units` has a unit for each pending change.
///
/// A range can apply when `tr.replace` changes the doc and puts the
/// content of newDoc in its place as it is, in the same types of parent
/// nodes as in newDoc. The rule:
///
/// 1. Pending changes that touch, with no unchanged content between
///    them, make a run. When each change of the run can apply on its
///    own, and adds no filler block, each change is a unit. Else the
///    whole run is one unit.
/// 2. A unit that still cannot apply joins the unit before it or the
///    unit after it, until it can apply. It does not join across a
///    rejected change.
///
/// The rule does not name a node. The units differ from the pending
/// changes only where the replace of a change on its own does not give
/// the content of newDoc. A rejected change is never applied, so it does
/// not decide what goes together.
///
/// The accept and reject commands act on a whole unit. A reject rejects
/// the changes of the unit at that time, and no other change. A user
/// interface that shows a chunk for each unit, or for a group of whole
/// units, matches them.
export function getPendingUnits(state: DiffState): DiffUnit[] {
  const units =
    state.units ??
    state.changes.map((change) => {
      const { fromA, toA, fromB, toB } = change
      return { fromA, toA, fromB, toB, changes: [change] }
    })
  const pending = units.filter((unit) =>
    unit.changes.every((c) => !isChangeRejected(c, state.rejectedRanges))
  )
  if (state.version == null) return pending
  return pending.map((unit) => ({ ...unit, version: state.version }))
}

/// The rejected range for a change, with its ranges of both docs.
function rejectedRangeOf(change: Change): RejectedRange {
  const { fromA, toA, fromB, toB } = change
  return { fromA, toA, fromB, toB }
}

/// Whether `a` and `b` share content in one of the docs, or `b` is
/// inside `a` in both docs. A deletion has an empty range of the new
/// doc, and an insert has an empty range of the current doc, so the
/// last test finds them.
export function intersects(a: DiffRange, b: DiffRange): boolean {
  return (
    (a.fromA < b.toA && b.fromA < a.toA) ||
    (a.fromB < b.toB && b.fromB < a.toB) ||
    (a.fromA <= b.fromA &&
      b.toA <= a.toA &&
      a.fromB <= b.fromB &&
      b.toB <= a.toB)
  )
}

/// Map the ranges of the current doc of the rejected ranges through a
/// change of the doc.
export function mapRejectedRanges(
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

/// Add the rejected ranges for a reject of `range`.
///
/// - The range keeps its range of the current doc when it has one, so a
///   deletion in it, also one at its edge in newDoc, is rejected too. See
///   `isChangeRejected`.
/// - Each change of a unit that the range rejects gets its own rejected
///   range, so the reject covers the whole unit at this time and no
///   other change. A reject of a change rejects its unit. A reject of a
///   range rejects each unit with a change that the range intersects.
/// - A range that is already rejected is not added again.
function reject(
  state: DiffState,
  range: { fromA?: number; toA?: number; fromB: number; toB: number },
  { exact }: { exact: boolean }
): DiffState {
  const { fromA, toA, fromB, toB } = range
  const added: RejectedRange[] = [
    fromA == null || toA == null ? { fromB, toB } : { fromA, toA, fromB, toB },
  ]
  for (const unit of getPendingUnits(state)) {
    const hit = unit.changes.some((c) =>
      exact || fromA == null || toA == null
        ? c.fromA === fromA &&
          c.toA === toA &&
          c.fromB === fromB &&
          c.toB === toB
        : intersects({ fromA, toA, fromB, toB }, c)
    )
    if (hit) added.push(...unit.changes.map(rejectedRangeOf))
  }
  const rejectedRanges = [...state.rejectedRanges]
  for (const r of added)
    if (!rejectedRanges.some((other) => sameRange(other, r)))
      rejectedRanges.push(r)
  return { ...state, rejectedRanges }
}

/// The ProseMirror plugin that manages diff state.
export const diffPlugin = $prose((ctx) =>
  createDiffPlugin(ctx.get(diffConfig.key))
)

export function createDiffPlugin(config: DiffConfig) {
  let version = 0
  const interruptions = new WeakMap<
    EditorState,
    'conflict' | 'rejected-changes'
  >()
  // A review with no change has nothing to accept or reject, and it
  // would only lock the editor. Do not start it.
  const startReview = (doc: Node, newDoc: Node): DiffState | null => {
    const review = computeReview(doc, newDoc, config.ignoreAttrs)
    if (!review) return null
    return {
      version: ++version,
      newDoc,
      ...review,
      rejectedRanges: [],
      active: true,
    }
  }

  return new Plugin<DiffState | null>({
    key: diffPluginKey,
    props: config.isRemoteTransaction
      ? {
          // The collab keymap runs after this plugin. Once Yjs has changed,
          // filtering its synchronization transaction would be too late.
          handleKeyDown: keydownHandler({
            'Mod-z': reviewing,
            'Mod-y': reviewing,
            'Mod-Shift-z': reviewing,
          }),
        }
      : {},
    view: () => ({
      update(view, prev) {
        if (!diffPluginKey.getState(prev)) return
        const reason = interruptions.get(view.state)
        if (reason) config.onReviewInvalidated?.(reason)
      },
    }),
    state: {
      init: () => null,
      apply(tr, value, oldEditorState, newEditorState) {
        const action = tr.getMeta(diffPluginKey) as DiffAction | undefined

        if (!value) {
          if (action?.type === 'start')
            return startReview(newEditorState.doc, action.newDoc)
          if (tr.getMeta('appendedTransaction')) {
            const reason = interruptions.get(oldEditorState)
            if (reason) interruptions.set(newEditorState, reason)
          }
          return null
        }

        if (tr.docChanged && !action) {
          if (oldEditorState.doc.eq(newEditorState.doc)) return value
          // Rejected ranges refer to the old target. A fresh review
          // must never offer a rejected change again.
          if (value.rejectedRanges.length) {
            interruptions.set(newEditorState, 'rejected-changes')
            return null
          }
          // Markdown can already omit the editor's trailing placeholders.
          // Removing just those blocks then leaves the target unchanged.
          const incoming = newEditorState.doc
          if (
            incoming.content.size < oldEditorState.doc.content.size &&
            incoming.content.size ===
              trailingEmptyBlockStart(oldEditorState.doc) &&
            trailingEmptyBlockStart(value.newDoc) ===
              value.newDoc.content.size &&
            oldEditorState.doc.cut(0, incoming.content.size).eq(incoming)
          )
            return startReview(incoming, value.newDoc)

          const target = rebaseTarget(
            oldEditorState.doc,
            newEditorState.doc,
            value.newDoc,
            config.ignoreAttrs
          )
          if (!target) {
            interruptions.set(newEditorState, 'conflict')
            return null
          }
          return startReview(newEditorState.doc, target)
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

        const doc = newEditorState.doc
        if (!action)
          return tr.docChanged && state.active ? withUnits(doc, state) : state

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
            result = reject(state, action, { exact: true })
            break

          case 'rejectRange':
            result = reject(state, action.range, { exact: false })
            break

          case 'acceptAll':
            // The document change is handled above via tr.docChanged.
            if (action.partial) {
              result = state
              break
            }
            return null

          case 'clear':
            return null

          default:
            return state
        }

        if (result !== value) result = withUnits(doc, result)

        // Auto-deactivate when all changes have been resolved
        if (result.active && getPendingChanges(result).length === 0) return null
        // Only a doc change moves the ranges of the pending units. A
        // reject keeps them, so a unit read before it can still apply.
        return tr.docChanged ? { ...result, version: ++version } : result
      },
    },
    filterTransaction(tr, editorState) {
      const diffState = diffPluginKey.getState(editorState)
      if (!diffState?.active) return true

      if (tr.getMeta(diffPluginKey)) return true

      if (!tr.docChanged) return true

      return config.isRemoteTransaction?.(tr) ?? false
    },
  })
}

withMeta(diffPlugin, {
  displayName: 'Prose<diff>',
  group: 'Diff',
})
