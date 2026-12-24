import type { Node } from '@milkdown/prose/model'

import type { DiffRange, DiffState } from '../types'

import { getPendingChanges, isChangeRejected } from '../diff-plugin'

// A merged block can contain several changes. Coordinates alone can still
// be in bounds after synchronization but refer to unrelated text.
export function isPendingRange(
  doc: Node,
  state: DiffState,
  range: DiffRange,
  action: 'accept' | 'reject'
) {
  const { newDoc, fromA, toA, fromB, toB } = range
  if (newDoc && newDoc !== state.newDoc) return false
  if (
    state.rebased &&
    !newDoc &&
    !state.changes.some((change) => change === range)
  )
    return false
  if (action === 'accept' && isChangeRejected(range, state.rejectedRanges))
    return false
  if (
    fromA < 0 ||
    fromB < 0 ||
    toA > doc.content.size ||
    toB > state.newDoc.content.size
  )
    return false
  return getPendingChanges(state).some(
    (c) => fromA <= c.fromA && toA >= c.toA && fromB <= c.fromB && toB >= c.toB
  )
}
