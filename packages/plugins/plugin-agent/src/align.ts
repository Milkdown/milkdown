import type { Node } from '@milkdown/prose/model'

import type { BlockRefEntry } from './types'

/// The options of `alignBlockRefs`.
export interface AlignBlockRefsOptions {
  /// Returns a new ref each time you call it. The ref is for a new block.
  allocate: () => string
  /// Returns the signature of a block. Two blocks with the same
  /// signature have equal content.
  signature: (node: Node) => string
}

interface Match {
  readonly oldIndex: number
  readonly newIndex: number
}

/// Align the block references of a list of old blocks to a list of new
/// blocks. Returns one entry for each new block. `oldEntries` must have
/// one entry for each old block.
///
/// The function does not use the positions of a transaction, because a
/// remote change of y-prosemirror replaces the full document in one
/// step. The steps:
///
/// 1. Remove the common prefix and the common suffix of blocks that are
///    the same node object. Then remove the common prefix and suffix of
///    blocks with the same signature. These blocks keep their entry.
/// 2. In the remaining part, match the blocks that are the same node
///    object. Then match the blocks with a signature that occurs exactly
///    once in the remaining old blocks and exactly once in the remaining
///    new blocks. A matched block keeps its entry.
/// 3. The longest list of matches that keeps the order of the blocks
///    divides the other blocks into gaps. In each gap, the old blocks
///    and the new blocks make pairs in order. A new block in a pair
///    keeps the ref of its old block, and its rev increases by 1.
/// 4. Each new block without a pair gets a new ref from `allocate` with
///    rev 0. Each old block without a pair loses its ref.
///
/// Thus a block keeps its rev only when its content has the same
/// signature as the content of the old block with that ref. When a
/// block splits, the first part usually keeps the ref. When blocks
/// merge, the result usually keeps the ref of the first block. The
/// exception is a part that has the same signature as an old block:
/// that part keeps the ref and the rev of that old block. For example,
/// when an empty block merges into the block after it, the result has
/// the content of the second block and keeps the ref of the second
/// block. When a block splits at its start, the second part has all
/// of the content and keeps the ref.
///
/// Known limit: a pair can be wrong, for example when one transaction
/// changes a block and inserts a block before it in the same gap. A
/// block in a wrong pair always has a new rev. Step 1 can also give the
/// ref of one block to an equal block, for example when a full replace
/// with new node objects deletes one of two equal blocks. These blocks
/// have the same signature.
export function alignBlockRefs(
  oldChildren: readonly Node[],
  oldEntries: readonly BlockRefEntry[],
  newChildren: readonly Node[],
  options: AlignBlockRefsOptions
): BlockRefEntry[] {
  if (oldChildren.length !== oldEntries.length)
    throw new RangeError(
      `Expected ${oldChildren.length} block entries, got ${oldEntries.length}`
    )

  const { allocate, signature } = options
  // Each index gets an entry below.
  const result: BlockRefEntry[] = []
  let start = 0
  let oldEnd = oldChildren.length
  let newEnd = newChildren.length

  const strip = (same: (a: Node, b: Node) => boolean) => {
    while (
      start < oldEnd &&
      start < newEnd &&
      same(oldChildren[start]!, newChildren[start]!)
    ) {
      result[start] = oldEntries[start]!
      start++
    }
    while (
      oldEnd > start &&
      newEnd > start &&
      same(oldChildren[oldEnd - 1]!, newChildren[newEnd - 1]!)
    ) {
      oldEnd--
      newEnd--
      result[newEnd] = oldEntries[oldEnd]!
    }
  }
  strip((a, b) => a === b)
  strip((a, b) => signature(a) === signature(b))

  const matches = matchMiddle(
    oldChildren,
    newChildren,
    start,
    oldEnd,
    newEnd,
    signature
  )
  const oldMatched = new Set<number>()
  const newMatched = new Set<number>()
  for (const { oldIndex, newIndex } of matches) {
    oldMatched.add(oldIndex)
    newMatched.add(newIndex)
    result[newIndex] = oldEntries[oldIndex]!
  }

  // The anchors bound the gaps. The first and the last anchor are the
  // ends of the middle part.
  const anchors: Match[] = [
    { oldIndex: start - 1, newIndex: start - 1 },
    ...ordered(matches),
    { oldIndex: oldEnd, newIndex: newEnd },
  ]
  for (let i = 1; i < anchors.length; i++) {
    const from = anchors[i - 1]!
    const to = anchors[i]!
    const olds: number[] = []
    for (let o = from.oldIndex + 1; o < to.oldIndex; o++)
      if (!oldMatched.has(o)) olds.push(o)

    let k = 0
    for (let n = from.newIndex + 1; n < to.newIndex; n++) {
      if (newMatched.has(n)) continue
      const o = olds[k++]
      if (o === undefined) {
        result[n] = { ref: allocate(), rev: 0 }
        continue
      }
      const entry = oldEntries[o]!
      result[n] = { ref: entry.ref, rev: entry.rev + 1 }
    }
  }

  return result
}

/// Match the blocks in the middle part: first the same node objects,
/// then the signatures that occur exactly once on each side.
function matchMiddle(
  oldChildren: readonly Node[],
  newChildren: readonly Node[],
  start: number,
  oldEnd: number,
  newEnd: number,
  signature: (node: Node) => string
): Match[] {
  const matches: Match[] = []
  const oldMatched = new Set<number>()
  const newMatched = new Set<number>()

  const byNode = new Map<Node, number[]>()
  for (let o = start; o < oldEnd; o++) {
    const node = oldChildren[o]!
    const list = byNode.get(node)
    if (list) list.push(o)
    else byNode.set(node, [o])
  }
  for (let n = start; n < newEnd; n++) {
    const o = byNode.get(newChildren[n]!)?.shift()
    if (o === undefined) continue
    matches.push({ oldIndex: o, newIndex: n })
    oldMatched.add(o)
    newMatched.add(n)
  }

  const group = (
    children: readonly Node[],
    end: number,
    matched: Set<number>
  ) => {
    const map = new Map<string, number[]>()
    for (let i = start; i < end; i++) {
      if (matched.has(i)) continue
      const key = signature(children[i]!)
      const list = map.get(key)
      if (list) list.push(i)
      else map.set(key, [i])
    }
    return map
  }
  const oldBySignature = group(oldChildren, oldEnd, oldMatched)
  const newBySignature = group(newChildren, newEnd, newMatched)
  for (const [key, news] of newBySignature) {
    const olds = oldBySignature.get(key)
    if (news.length !== 1 || olds?.length !== 1) continue
    matches.push({ oldIndex: olds[0]!, newIndex: news[0]! })
  }

  return matches
}

/// Return the longest list of matches in which the old index and the new
/// index both increase.
function ordered(matches: readonly Match[]): Match[] {
  const sorted = [...matches].sort((a, b) => a.newIndex - b.newIndex)
  // `tails[k]` is the index in `sorted` of the last match of the best
  // list with length k + 1.
  const tails: number[] = []
  const previous: number[] = []
  sorted.forEach((match, i) => {
    let low = 0
    let high = tails.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (sorted[tails[mid]!]!.oldIndex < match.oldIndex) low = mid + 1
      else high = mid
    }
    previous[i] = low > 0 ? tails[low - 1]! : -1
    tails[low] = i
  })

  const list: Match[] = []
  let i = tails.length > 0 ? tails[tails.length - 1]! : -1
  while (i >= 0) {
    list.push(sorted[i]!)
    i = previous[i]!
  }
  return list.reverse()
}
