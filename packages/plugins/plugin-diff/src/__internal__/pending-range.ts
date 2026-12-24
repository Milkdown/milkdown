import type { Node } from '@milkdown/prose/model'

import type { DiffRange, DiffState } from '../types'

import { getPendingChanges } from '../diff-plugin'

// A merged block can contain several changes. Coordinates alone can still
// be in bounds after synchronization but refer to unrelated text.
export function isPendingRange(doc: Node, state: DiffState, range: DiffRange) {
  const { newDoc, fromA, toA, fromB, toB } = range
  if (newDoc && newDoc !== state.newDoc) return false
  if (
    state.rebased &&
    !newDoc &&
    !state.changes.some((change) => change === range)
  )
    return false
  if (
    fromA < 0 ||
    fromB < 0 ||
    toA > doc.content.size ||
    toB > state.newDoc.content.size
  )
    return false
  return getPendingChanges(state).some((change) =>
    containsChange(range, change)
  )
}

export function containsChange(range: DiffRange, change: DiffRange) {
  return (
    range.fromA <= change.fromA &&
    range.toA >= change.toA &&
    range.fromB <= change.fromB &&
    range.toB >= change.toB
  )
}
