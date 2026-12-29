import type { Node } from '../../model'

import { StepMap } from '../../transform'

/// Options for `contentStepMap`.
export interface ContentStepMapOptions {
  /// A range of the old doc. When the place of the replace is ambiguous,
  /// the map uses a place outside this range, if there is one.
  avoid?: { from: number; to: number }
}

/// Make the step map of the smallest replace that changes the content of
/// `oldDoc` into the content of `newDoc`. The map is empty when the two
/// have the same content.
///
/// Use it for a transaction that replaces the full document, such as a
/// remote change of a collaboration binding: the mapping of such a
/// transaction moves each position to an end of the document.
///
/// Repeated content can make the place of the replace ambiguous. For
/// example, a new paragraph before a paragraph can also be an insert in
/// that paragraph, of the text of the new one and the start of a
/// paragraph. The map then uses a place outside the `avoid` range, and of
/// these the one with the lowest depth. So an insert or a delete of
/// complete blocks is at the edges of the blocks.
export function contentStepMap(
  oldDoc: Node,
  newDoc: Node,
  { avoid }: ContentStepMapOptions = {}
): StepMap {
  let start = oldDoc.content.findDiffStart(newDoc.content)
  const end = oldDoc.content.findDiffEnd(newDoc.content)
  if (start == null || end == null) return StepMap.empty

  // The two searches do not know each other. With repeated content, the
  // end can come before the start. The replace is then an insert or a
  // delete that can start at each position from `first` to `start`.
  let { a, b } = end
  const first = Math.min(a, b)
  if (first < start) {
    const oldSize = a - first
    const newSize = b - first
    const touches = (pos: number) =>
      !!avoid && pos + oldSize > avoid.from && pos < avoid.to

    let best = start
    let bestTouches = touches(start)
    let bestDepth = oldDoc.resolve(start).depth
    for (let pos = start - 1; pos >= first; pos--) {
      // No other place is better. `resolve` looks at all blocks before the
      // position, so a long search is slow.
      if (!bestTouches && bestDepth === 0) break
      const inRange = touches(pos)
      if (inRange && !bestTouches) continue
      const { depth } = oldDoc.resolve(pos)
      if (inRange === bestTouches && depth >= bestDepth) continue
      best = pos
      bestTouches = inRange
      bestDepth = depth
    }
    start = best
    a = start + oldSize
    b = start + newSize
  }
  return new StepMap([start, a - start, b - start])
}
