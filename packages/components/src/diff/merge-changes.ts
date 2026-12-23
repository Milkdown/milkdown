import type { DiffRange } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'

import {
  getCustomBlockAncestor,
  getCustomBlockAt,
  getTopLevelBlockRange,
} from './doc-utils'

/// Half-open interval overlap: do [a1, a2) and [b1, b2) share any position?
function overlaps(a1: number, a2: number, b1: number, b2: number): boolean {
  return a1 < b2 && a2 > b1
}

/// Does a range [from, to) in `doc` touch a custom block?
///
/// A non-empty range uses the full boundary check, so a position at the edge of
/// a custom block counts as touching. An empty range counts only when the
/// anchor sits inside a custom block ancestor chain. A point between two
/// top-level nodes touches neither neighbour, so it starts no custom-block
/// merge.
function touchesCustomBlockRange(
  doc: Node,
  from: number,
  to: number,
  customBlockTypes: Set<string>
): boolean {
  if (from === to) {
    return getCustomBlockAncestor(doc, from, customBlockTypes) != null
  }
  return (
    getCustomBlockAt(doc, from, customBlockTypes) != null ||
    getCustomBlockAt(doc, to, customBlockTypes, true) != null
  )
}

export interface MergedChange {
  fromA: number
  toA: number
  fromB: number
  toB: number
  /// Whether the merge came from a custom block node, such as a table
  /// or an image-block.
  isCustomBlock: boolean
}

export interface ChangeSegment {
  fromA: number
  toA: number
  fromB: number
  toB: number
  isBlock: boolean
}

/// Split a cross-boundary change into an inline segment and a block
/// segment. The split happens when fromA sits inside a top-level
/// textblock, for example a paragraph or a heading at doc level. The
/// inline segment covers the text, and the block segment covers the
/// remaining blocks.
///
/// Return null when the change needs no split. A change that stays
/// inside one boundary needs none. A fromA inside a nested textblock,
/// such as a list item paragraph, also needs none, because splitting it
/// would produce invalid DOM.
export function splitCrossBoundaryChange(
  doc: Node,
  newDoc: Node,
  change: MergedChange
): ChangeSegment[] | null {
  const $fromA = doc.resolve(change.fromA)

  // A split needs fromA inside a textblock and a depth-1 ancestor that
  // is also a textblock. Inside a list item or a blockquote the inline
  // segment would span block content, which puts a block element inside
  // a `<span>`.
  if (!$fromA.parent.isTextblock || $fromA.depth < 1) return null
  if (!$fromA.node(1).isTextblock) return null

  const blockEndA = $fromA.after(1)

  // The split point in newDoc is the first top-level block boundary at
  // or after fromB. An inline split needs fromB inside a top-level
  // textblock too. Otherwise the inline segment would hold block DOM,
  // such as a list or a blockquote, inside a `<span>`.
  const $fromB = newDoc.resolve(change.fromB)
  let splitB: number
  if ($fromB.depth >= 1 && $fromB.node(1).isTextblock) {
    splitB = $fromB.after(1)
    if (splitB > change.toB) splitB = change.toB
  } else {
    splitB = change.fromB
  }

  // A change that stays inside one block on both sides needs no split.
  if (blockEndA >= change.toA && splitB >= change.toB) return null

  const segments: ChangeSegment[] = []

  if (blockEndA > change.fromA || splitB > change.fromB) {
    segments.push({
      fromA: change.fromA,
      toA: Math.min(blockEndA, change.toA),
      fromB: change.fromB,
      toB: splitB,
      isBlock: false,
    })
  }

  // `Math.max` keeps fromA <= toA. A deletion that stays inside the
  // current textblock leaves no remainder on the old-doc side, while the
  // insertion continues into the following blocks.
  if (change.toA > blockEndA || change.toB > splitB) {
    segments.push({
      fromA: blockEndA,
      toA: Math.max(blockEndA, change.toA),
      fromB: splitB,
      toB: change.toB,
      isBlock: true,
    })
  }

  return segments.length > 1 ? segments : null
}

/// Check if a change touches a custom block node in either document.
function changeTouchesCustomBlock(
  change: DiffRange,
  doc: Node,
  newDoc: Node,
  customBlockTypes: Set<string>
): boolean {
  return (
    touchesCustomBlockRange(doc, change.fromA, change.toA, customBlockTypes) ||
    touchesCustomBlockRange(newDoc, change.fromB, change.toB, customBlockTypes)
  )
}

/// Whether two ranges share content in one of the docs, or one is
/// inside the other in both docs. An empty range inside a range counts.
function rangesMeet(a: DiffRange, b: DiffRange): boolean {
  const inside = (x: DiffRange, y: DiffRange) =>
    y.fromA <= x.fromA && x.toA <= y.toA && y.fromB <= x.fromB && x.toB <= y.toB
  return (
    overlaps(a.fromA, a.toA, b.fromA, b.toA) ||
    overlaps(a.fromB, a.toB, b.fromB, b.toB) ||
    inside(a, b) ||
    inside(b, a)
  )
}

/// Whether no end of `range` is inside a custom block, in either doc.
/// Such a range holds each custom block that it touches as a whole.
function holdsWholeCustomBlocks(
  range: DiffRange,
  doc: Node,
  newDoc: Node,
  customBlockTypes: Set<string>
): boolean {
  return (
    getCustomBlockAncestor(doc, range.fromA, customBlockTypes) == null &&
    getCustomBlockAncestor(doc, range.toA, customBlockTypes) == null &&
    getCustomBlockAncestor(newDoc, range.fromB, customBlockTypes) == null &&
    getCustomBlockAncestor(newDoc, range.toB, customBlockTypes) == null
  )
}

/// The ranges to try for a change that touches a custom block, from the
/// smallest to the largest: the change itself, then the change grown to
/// the nodes around it at each depth, from the deepest to depth 1.
function* growthsOf(
  change: DiffRange,
  doc: Node,
  newDoc: Node
): Generator<DiffRange> {
  yield change
  const $fromA = doc.resolve(change.fromA)
  const $toA = doc.resolve(change.toA)
  const $fromB = newDoc.resolve(change.fromB)
  const $toB = newDoc.resolve(change.toB)
  const depth = Math.min($fromA.depth, $toA.depth, $fromB.depth, $toB.depth)
  for (let d = depth; d >= 1; d--) {
    yield {
      fromA: $fromA.before(d),
      toA: $toA.after(d),
      fromB: $fromB.before(d),
      toB: $toB.after(d),
    }
  }
}

/// Group the pending units into the chunks that the diff component
/// shows. A table, an image-block and a code block are custom blocks.
/// They render through a custom node view, which an inline decoration
/// cannot reach, so a chunk that touches one holds it as a whole.
///
/// The contract:
///
/// - `pending` holds whole units, in the order of the doc. A chunk covers
///   whole items of `pending`.
/// - A unit that touches a custom block grows to the smallest range that
///   holds each custom block that it touches as a whole, and that
///   `canApply` accepts: the unit itself, or the unit grown to the nodes
///   around it, from the deepest depth up. When no such range applies,
///   the unit grows to the top-level blocks that hold it.
/// - Chunks never overlap, in either doc. Chunks that meet join into one.
///
/// `canApply` tells if an accept can apply a range. The diff component
/// passes `acceptableRange` of `@milkdown/plugin-diff`.
export function mergeBlockChanges(
  pending: readonly DiffRange[],
  doc: Node,
  newDoc: Node,
  customBlockTypes: Set<string>,
  canApply: (range: DiffRange) => boolean = () => true
): MergedChange[] {
  const chunks: MergedChange[] = pending.map((change) => {
    const { fromA, toA, fromB, toB } = change
    if (!changeTouchesCustomBlock(change, doc, newDoc, customBlockTypes))
      return { fromA, toA, fromB, toB, isCustomBlock: false }
    for (const range of growthsOf(change, doc, newDoc)) {
      if (
        holdsWholeCustomBlocks(range, doc, newDoc, customBlockTypes) &&
        canApply(range)
      )
        return { ...range, isCustomBlock: true }
    }
    const blockA =
      expandToCustomBlockRange(doc, fromA, toA, customBlockTypes) ??
      withTopLevelBlocks(doc, fromA, toA)
    const blockB =
      expandToCustomBlockRange(newDoc, fromB, toB, customBlockTypes) ??
      withTopLevelBlocks(newDoc, fromB, toB)
    return {
      fromA: Math.min(blockA.from, fromA),
      toA: Math.max(blockA.to, toA),
      fromB: Math.min(blockB.from, fromB),
      toB: Math.max(blockB.to, toB),
      isCustomBlock: true,
    }
  })

  // Join the chunks that meet, until no two meet.
  const result: MergedChange[] = []
  for (const chunk of chunks) {
    let merged = { ...chunk }
    let joined = true
    while (joined) {
      joined = false
      for (let k = result.length - 1; k >= 0; k--) {
        const other = result[k]!
        if (!rangesMeet(merged, other)) continue
        merged = {
          fromA: Math.min(merged.fromA, other.fromA),
          toA: Math.max(merged.toA, other.toA),
          fromB: Math.min(merged.fromB, other.fromB),
          toB: Math.max(merged.toB, other.toB),
          isCustomBlock: merged.isCustomBlock || other.isCustomBlock,
        }
        result.splice(k, 1)
        joined = true
      }
    }
    result.push(merged)
  }
  return result.sort((a, b) => a.fromA - b.fromA || a.fromB - b.fromB)
}

/// Grow [from, to) to the whole top-level blocks that hold its ends. An
/// end between two top-level blocks stays where it is.
function withTopLevelBlocks(
  doc: Node,
  from: number,
  to: number
): { from: number; to: number } {
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  return {
    from: $from.depth >= 1 ? $from.before(1) : from,
    to: $to.depth >= 1 ? $to.after(1) : to,
  }
}

/// Pick the top-level block range that encloses a custom block touched by
/// [from, to). Return null when neither endpoint touches a custom block. See
/// `touchesCustomBlockRange` for the touch rules.
function expandToCustomBlockRange(
  doc: Node,
  from: number,
  to: number,
  customBlockTypes: Set<string>
): { from: number; to: number } | null {
  if (from === to) {
    if (getCustomBlockAncestor(doc, from, customBlockTypes) == null) return null
    return getTopLevelBlockRange(doc, from)
  }
  if (getCustomBlockAt(doc, from, customBlockTypes) != null) {
    return getTopLevelBlockRange(doc, from)
  }
  if (getCustomBlockAt(doc, to, customBlockTypes, true) != null) {
    return getTopLevelBlockRange(doc, to, true)
  }
  return null
}
