import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { contentStepMap } from '@milkdown/prose'
import { ReplaceStep } from '@milkdown/prose/transform'

import type { StreamingState } from './types'

/// A replace of `start` to `end` in the old doc by `newStart` to `newEnd`
/// of the new doc.
interface Change {
  start: number
  end: number
  newStart: number
  newEnd: number
}

/// Move a session through a remote change, from `oldDoc` to `newDoc`. It
/// returns `null` when the change conflicts with the session. The session
/// then does not know its range any more.
///
/// - A change before or after the range moves the range. An insert at an
///   edge is outside the range, so the next flush does not replace it.
/// - A change inside the range changes the size of the range. The next
///   flush writes the content of the session over it. In the review mode,
///   such a change is a conflict.
/// - A change across an edge of the range is a conflict. So is a change of
///   the structure right after the range, when the base doc does not have
///   that structure.
/// - A session with no range owns the full document, so each change is
///   inside its range. In the review mode, each change is a conflict.
///
/// A binding replaces the full document for each remote change, so the
/// mapping of the transaction has no use. The function compares the docs.
export function followRemoteChange(
  state: StreamingState,
  oldDoc: Node,
  newDoc: Node
): StreamingState | null {
  // No flush changed the doc yet, so the range has the original content.
  // An abort must then keep each change of a peer, also in the range.
  if (state.insertPos == null) {
    // The proposal of a review session replaces the full document. It does
    // not have the change, so an accept would remove it.
    if (state.mode === 'review' && !oldDoc.eq(newDoc)) return null
    return state.baseDoc === oldDoc ? { ...state, baseDoc: newDoc } : state
  }

  const from = state.insertPos
  const to = state.insertEndPos ?? from
  const change = changeOf(oldDoc, newDoc, { from, to })
  if (!change) return state

  if (from <= change.start && change.end <= to && from < to) {
    // An insert at an edge is outside.
    const atEdge =
      change.start === change.end &&
      (change.start === from || change.start === to)
    if (!atEdge) {
      // The content of a review session is a proposal for the range as it
      // was, so it does not fit a changed range.
      if (state.mode === 'review') return null
      const insertEndPos = to + change.newEnd - change.end
      return state.baseDoc === oldDoc
        ? { ...state, insertEndPos, baseDoc: newDoc, baseEndPos: insertEndPos }
        : { ...state, insertEndPos }
    }
  }

  const isOutside = change.end <= from || change.start >= to
  const changes = isOutside
    ? [change]
    : splitAroundRange(oldDoc, newDoc, from, to)
  if (!changes) return null

  const before = changes.filter(({ end }) => end <= from)
  const delta = before.reduce(
    (sum, c) => sum + (c.newEnd - c.newStart) - (c.end - c.start),
    0
  )
  const range = { insertPos: from + delta, insertEndPos: to + delta }
  const baseEnd = state.baseEndPos ?? to
  const baseEndPos = baseEnd + delta
  if (state.baseDoc === oldDoc)
    return { ...state, ...range, baseDoc: newDoc, baseEndPos }

  // The changes of the base doc go from the last one to the first one, so
  // that a change does not move the place of the next one.
  const toBase = createBaseMap(state.baseDoc, baseEnd, oldDoc, to)
  let { baseDoc } = state
  for (const c of changes.reverse()) {
    const place = c.end <= from ? c : toBase(c)
    const next = place && replaceRange(baseDoc, place, newDoc, c)
    if (next) baseDoc = next
    // The base doc does not have the nodes that a flush split off, so it
    // also does not need their attributes, such as the alignment of a cell.
    else if (!changesOnlyAttrs(oldDoc, newDoc, c)) return null
  }
  return { ...state, ...range, baseDoc, baseEndPos }
}

/// The smallest change from `oldDoc` to `newDoc`, or `null` when they have
/// the same content.
function changeOf(
  oldDoc: Node,
  newDoc: Node,
  avoid?: { from: number; to: number }
): Change | null {
  let change: Change | null = null
  contentStepMap(oldDoc, newDoc, { avoid }).forEach(
    (start, end, newStart, newEnd) => {
      change = { start, end, newStart, newEnd }
    }
  )
  return change
}

/// Split a change that covers the range into a change before it and a
/// change after it. This needs the top-level blocks of the range in both
/// docs with the same content. It returns `null` when the new doc does not
/// have them, or has them more than one time.
///
/// One update of a peer can have both changes: a change of the peer, and a
/// change that a plugin appended to it, such as a new alignment of the
/// cells in a table.
function splitAroundRange(
  oldDoc: Node,
  newDoc: Node,
  from: number,
  to: number
): Change[] | null {
  const $from = oldDoc.resolve(from)
  const $to = oldDoc.resolve(to)
  const first = $from.index(0)
  const end = $to.depth === 0 ? $to.index(0) : $to.index(0) + 1
  const count = end - first
  if (count <= 0) return null

  const isAt = (index: number) => {
    for (let i = 0; i < count; i++)
      if (!newDoc.child(index + i).eq(oldDoc.child(first + i))) return false
    return true
  }
  let found = -1
  for (let index = 0; index + count <= newDoc.childCount; index++) {
    if (!isAt(index)) continue
    if (found >= 0) return null
    found = index
  }
  if (found < 0) return null

  const oldStart = $from.posAtIndex(first, 0)
  const newStart = newDoc.resolve(0).posAtIndex(found, 0)
  const size = $from.posAtIndex(end, 0) - oldStart
  const part = (doc: Node, a: number, b?: number) =>
    doc.copy(doc.content.cut(a, b))

  const changes: Change[] = []
  const before = changeOf(part(oldDoc, 0, oldStart), part(newDoc, 0, newStart))
  if (before) changes.push(before)
  const after = changeOf(
    part(oldDoc, oldStart + size),
    part(newDoc, newStart + size)
  )
  if (after)
    changes.push({
      start: after.start + oldStart + size,
      end: after.end + oldStart + size,
      newStart: after.newStart + newStart + size,
      newEnd: after.newEnd + newStart + size,
    })
  return changes
}

/// Whether the change keeps each node type and all text.
function changesOnlyAttrs(oldDoc: Node, newDoc: Node, change: Change) {
  const { start, end, newStart, newEnd } = change
  const partsOf = (doc: Node, from: number, to: number) => {
    const parts: string[] = []
    doc.nodesBetween(from, to, (node, pos) => {
      parts.push(`${pos - from} ${node.type.name} ${node.nodeSize}`)
      if (node.isText)
        parts.push(node.text!.slice(Math.max(from - pos, 0), to - pos))
    })
    return parts
  }
  if (end - start !== newEnd - newStart) return false
  const before = partsOf(oldDoc, start, end)
  const after = partsOf(newDoc, newStart, newEnd)
  return (
    before.length === after.length &&
    before.every((part, i) => part === after[i])
  )
}

/// Make a function that finds the place in the base doc of a change after
/// the range, which ends at `to` in `doc`.
///
/// Most positions have the same distance to the end of both docs. When the
/// session joined blocks of a different depth, the text right after the
/// range closes other nodes. This text has the same distance to the end of
/// the range in both docs.
function createBaseMap(baseDoc: Node, baseEnd: number, doc: Node, to: number) {
  const offset = baseDoc.content.size - doc.content.size
  const tail = doc.content.findDiffEnd(baseDoc.content)
  const $to = doc.resolve(to)
  const rest = $to.parent.isTextblock
    ? $to.parent.content.cut($to.parentOffset)
    : null

  return ({ start, end }: Change): { start: number; end: number } | null => {
    if (!tail || start >= tail.a)
      return start + offset < baseEnd
        ? null
        : { start: start + offset, end: end + offset }
    if (!rest || end > to + rest.size) return null

    const $baseEnd = baseDoc.resolve(baseEnd)
    if (!$baseEnd.parent.content.cut($baseEnd.parentOffset).eq(rest))
      return null
    return { start: start - to + baseEnd, end: end - to + baseEnd }
  }
}

/// Change the doc of `tr` back to the base doc of the session, with the
/// smallest replace. The content outside the range does not change.
export function restoreBaseDoc(tr: Transaction, baseDoc: Node): Transaction {
  contentStepMap(tr.doc, baseDoc).forEach((start, end, _, newEnd) => {
    tr.step(new ReplaceStep(start, end, baseDoc.slice(start, newEnd)))
  })
  return tr
}

/// Replace a range of `doc` with the new range of `change` in `source`. It
/// returns `null` when the content does not fit there.
function replaceRange(
  doc: Node,
  { start, end }: { start: number; end: number },
  source: Node,
  change: Change
): Node | null {
  try {
    return doc.replace(start, end, source.slice(change.newStart, change.newEnd))
  } catch {
    return null
  }
}
