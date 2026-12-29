import type { Change } from '@milkdown/prose/changeset'
import type { Node } from '@milkdown/prose/model'

import { simplifyChanges } from '@milkdown/prose/changeset'

interface TextblockRange {
  startA: number
  endA: number
  startB: number
  endB: number
}

/// The content ranges of the textblocks that hold `change` in both docs,
/// or `null` when the change is not inside one textblock in each doc.
function textblockOf(
  doc: Node,
  newDoc: Node,
  change: Change
): TextblockRange | null {
  const $a = doc.resolve(change.fromA)
  const $b = newDoc.resolve(change.fromB)
  if (!$a.parent.isTextblock || !$b.parent.isTextblock) return null
  if (change.toA > $a.end() || change.toB > $b.end()) return null
  return {
    startA: $a.start(),
    endA: $a.end(),
    startB: $b.start(),
    endB: $b.end(),
  }
}

/// Whether the text between the changes has the same length in both docs,
/// from the start to the end of the textblock, and no changes overlap.
function isAligned(block: TextblockRange, changes: readonly Change[]): boolean {
  let { startA: posA, startB: posB } = block
  for (const { fromA, toA, fromB, toB } of changes) {
    if (fromA < posA || fromA - posA !== fromB - posB) return false
    posA = toA
    posB = toB
  }
  return block.endA >= posA && block.endA - posA === block.endB - posB
}

/// Expand the changes in the text of a block to whole words. The diff
/// compares characters, so a change can start or stop in the middle of a
/// word, which is hard to read in a review.
///
/// `simplifyChanges` also joins changes that touch, such as the delete of
/// a block and the insert of another one. The user must be able to accept
/// or reject these on their own, and `groupDiffUnits` decides which of
/// them go together. So only the changes that are inside the same
/// textblock in both docs go through it, one textblock at a time.
///
/// `simplifyChanges` can expand a change over a deletion next to it, and
/// the two then overlap. The changes of that textblock stay as the diff
/// gives them. It also reads only 30 characters around the changes, so a
/// longer word can still be split.
export function expandToWholeWords(
  doc: Node,
  newDoc: Node,
  changes: readonly Change[]
): readonly Change[] {
  const result: Change[] = []
  let i = 0
  while (i < changes.length) {
    const block = textblockOf(doc, newDoc, changes[i]!)
    if (!block) {
      result.push(changes[i++]!)
      continue
    }

    const { startA, endA, startB, endB } = block
    const inside = (change: Change) =>
      change.fromA >= startA &&
      change.toA <= endA &&
      change.fromB >= startB &&
      change.toB <= endB
    let end = i + 1
    while (end < changes.length && inside(changes[end]!)) end++

    // A change that crosses the edge of the textblock can hold a part of
    // a word. An expanded change would then overlap it.
    const prev = changes[i - 1]
    const next = changes[end]
    const crossed =
      (prev && (prev.toA > startA || prev.toB > startB)) ||
      (next && (next.fromA < endA || next.fromB < endB))
    const group = changes.slice(i, end)
    const expanded = crossed ? group : simplifyChanges(group, newDoc)
    result.push(...(isAligned(block, expanded) ? expanded : group))
    i = end
  }
  return result
}
