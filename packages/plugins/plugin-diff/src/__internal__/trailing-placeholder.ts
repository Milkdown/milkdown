import type { Node } from '@milkdown/prose/model'

import { Change } from '@milkdown/prose/changeset'

/// Whether `node`, a top-level block of `doc`, is a placeholder: an
/// empty textblock of the default block type of `doc` with default
/// attributes, the same as `defaultType.create()`, usually an empty
/// paragraph. A review does not show the delete of such blocks at the
/// end of the doc. A leaf node or a block with other attributes, such as
/// an empty heading or an empty code block, can hold content in its type
/// or attributes, so it is not a placeholder.
export function isPlaceholderBlock(doc: Node, node: Node): boolean {
  const defaultType = doc.type.contentMatch.defaultType
  return (
    !!defaultType &&
    node.type === defaultType &&
    node.isTextblock &&
    node.content.size === 0 &&
    node.hasMarkup(defaultType)
  )
}

/// Return the top-level position where the run of trailing empty
/// default blocks (usually paragraphs) begins. Return
/// `doc.content.size` when the doc does not end with such a block.
export function trailingEmptyBlockStart(doc: Node): number {
  let start = doc.content.size
  for (let i = doc.childCount - 1; i >= 0; i--) {
    const child = doc.child(i)
    if (!isPlaceholderBlock(doc, child)) break
    start -= child.nodeSize
  }
  return start
}

function isPureInsert(change: Change): boolean {
  return change.fromA === change.toA && change.fromB < change.toB
}

function isPureDeletion(change: Change): boolean {
  return change.fromA < change.toA && change.fromB === change.toB
}

function withRangeA(change: Change, fromA: number, toA: number): Change {
  return Change.fromJSON({
    fromA,
    toA,
    fromB: change.fromB,
    toB: change.toB,
    deleted: toA > fromA ? [{ length: toA - fromA, data: null }] : [],
    inserted: change.inserted.map((s) => ({ length: s.length, data: s.data })),
  })
}

/// Treat the trailing empty paragraphs of the current doc as an editor
/// placeholder when the diff removes them.
///
/// An editor can keep an empty paragraph at the doc end, for example
/// with the trailing plugin. The new doc does not have it, so the diff
/// removes it and appends new content after it. Accepting such a change
/// moves the placeholder away from the end, and the review never ends.
///
/// When the diff removes the trailing empty paragraphs, this function
/// drops that removal and anchors the inserts at the doc end before the
/// placeholder. When the diff matches them to content of the new doc,
/// they are content, and the changes stay as they are.
export function settleTrailingPlaceholder(
  doc: Node,
  changes: readonly Change[]
): readonly Change[] {
  const end = doc.content.size
  const trailingStart = trailingEmptyBlockStart(doc)
  if (trailingStart === end) return changes

  const removal = changes.find(
    (change) => isPureDeletion(change) && change.toA === end
  )
  if (!removal) return changes

  // The empty paragraphs before the removal are matched to the new
  // doc, so only the removed ones are the placeholder.
  const placeholderStart = Math.max(trailingStart, removal.fromA)

  return changes.flatMap((change) => {
    if (change === removal) {
      return change.fromA < placeholderStart
        ? [withRangeA(change, change.fromA, placeholderStart)]
        : []
    }
    if (isPureInsert(change) && change.fromA >= placeholderStart)
      return [withRangeA(change, placeholderStart, placeholderStart)]
    return [change]
  })
}
