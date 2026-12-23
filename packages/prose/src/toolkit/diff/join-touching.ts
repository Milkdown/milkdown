/// A range of the old doc, `fromA` to `toA`, and the range of the new
/// doc, `fromB` to `toB`, that takes its place. A change of
/// `computeDocDiff` is such a range.
export interface ChangeRange {
  fromA: number
  toA: number
  fromB: number
  toB: number
}

/// Join the ranges that touch into one range. Two ranges touch when the
/// second one starts where the first one ends, in both docs: `toA` of
/// the first is `fromA` of the second, and `toB` of the first is
/// `fromB` of the second.
///
/// The ranges must be in the order of the doc and must not overlap, as
/// `computeDocDiff` gives them. The result is in the same order. It has
/// new objects with only the four positions, and the input does not
/// change.
///
/// Ranges that touch have no unchanged content between them, in both
/// docs. Thus one replace of the joined range puts each node at the
/// place that it has in the new doc. Use it when the ranges apply one
/// by one, from the last to the first. A replace then sees the content
/// before it as it is in the old doc. A node that the schema allows
/// only after some siblings, or with no sibling before it, such as a
/// node that must be the first child of the doc, can then be at a place
/// that does not allow it, because the blocks before it go only with an
/// earlier range. `tr.replace` fits the node to that place and can
/// change its type.
export function joinTouching(ranges: readonly ChangeRange[]): ChangeRange[] {
  const joined: ChangeRange[] = []
  for (const { fromA, toA, fromB, toB } of ranges) {
    const last = joined[joined.length - 1]
    if (last && last.toA === fromA && last.toB === fromB) {
      last.toA = toA
      last.toB = toB
    } else {
      joined.push({ fromA, toA, fromB, toB })
    }
  }
  return joined
}
