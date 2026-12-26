import type { Node } from '@milkdown/prose/model'

import { Fragment } from '@milkdown/prose/model'
import { StepMap } from '@milkdown/prose/transform'

import type { AgentPendingChange, BlockRefEntry } from './types'

/// The pending changes of a session in the review mode.
///
/// A pending change is a hunk: a contiguous range of blocks of the
/// editor, and the blocks that the agent puts in its place. A hunk names
/// the blocks of the editor by ref and rev, never by position. Thus a
/// change of another block, also a full replace of the document by a
/// collaborative binding, leaves the hunk valid. The working document is
/// the document of the editor with each hunk in its place.
///
/// The invariant: a ref names at most one block of the working
/// document. A block of a hunk has the ref of a block of the editor only
/// when that block of the editor is in `replaces` of the same hunk. All
/// other blocks of a hunk have refs from the counter of the editor that
/// no block of the editor has. `deriveHunks` makes hunks with this
/// property, and `rebaseHunks` keeps or drops a hunk as a whole, so the
/// property stays.

/// A block with its ref and rev, and no position.
export interface RefBlock extends BlockRefEntry {
  readonly node: Node
}

/// One pending change.
export interface Hunk {
  /// The ref of the block of the editor that comes right before the
  /// change, or `null` for the start of the document. A pure insert goes
  /// after this block.
  readonly after: string | null
  /// The blocks of the editor that the change replaces, contiguous and in
  /// document order, with the rev and the node that each had. Empty for
  /// an insert.
  readonly replaces: readonly RefBlock[]
  /// The blocks that the change puts in their place. A block that the
  /// agent changed has a negative rev. A block of the editor that a move
  /// of the agent put in the hunk without a change keeps its rev. Empty
  /// for a delete.
  readonly blocks: readonly RefBlock[]
}

/// Why a hunk was dropped.
type DropReason =
  | { readonly kind: 'changed' | 'deleted'; readonly ref: string }
  | { readonly kind: 'moved' | 'invalid' | 'hidden' }

/// A hunk that was dropped, and why.
export interface DroppedHunk {
  readonly hunk: Hunk
  readonly reason: DropReason
}

/// The place of a hunk in the working document: the refs of the blocks
/// of the editor right before and right after it, or `null` at an end.
export interface HunkBounds {
  readonly prev: string | null
  readonly next: string | null
}

/// The working document for the blocks of the editor and the hunks.
export interface Working {
  /// The top-level blocks of the working document.
  readonly nodes: readonly Node[]
  /// One entry for each node.
  readonly entries: readonly BlockRefEntry[]
  /// Maps a position of the document of the editor to the working
  /// document. Only the selection of the user uses it.
  readonly map: StepMap
  /// The place of each hunk.
  readonly bounds: ReadonlyMap<Hunk, HunkBounds>
}

const toRefBlock = ({ ref, rev, node }: RefBlock): RefBlock => ({
  ref,
  rev,
  node,
})

/// Find the hunks that turn the blocks of the editor (`base`) into the
/// blocks of the working document (`working`).
///
/// A working block keeps a block of the editor when it has the same ref,
/// comes after the blocks that were kept before it, and has the same
/// rev or the same signature. Thus a block that the agent changed back
/// to the content of the editor is not a change. Each gap between two
/// kept blocks is one hunk.
///
/// A block that the agent moved has the ref of a block of the editor in
/// another gap. Then the function does not keep the blocks between the
/// two gaps, so that the two gaps become one hunk. Thus a move is one
/// change: it stays or it is dropped as a whole, and the hunk keeps the
/// invariant at the top of this file.
export function deriveHunks(
  base: readonly RefBlock[],
  working: readonly RefBlock[],
  signature: (node: Node) => string
): Hunk[] {
  const baseIndex = new Map(base.map((block, i) => [block.ref, i]))
  // The index in `base` of each kept working block, or -1.
  const keptAt = working.map(() => -1)
  let next = 0
  working.forEach((block, k) => {
    const i = baseIndex.get(block.ref)
    if (
      i !== undefined &&
      i >= next &&
      (base[i]!.rev === block.rev ||
        signature(base[i]!.node) === signature(block.node))
    ) {
      keptAt[k] = i
      next = i + 1
    }
  })

  // Each pass keeps fewer blocks, so the loop ends.
  let changed = true
  while (changed) {
    changed = false
    // The range of `base` of the gap of each working block.
    const after: number[] = []
    let last = -1
    for (let k = 0; k < working.length; k++) {
      after[k] = last + 1
      if (keptAt[k]! >= 0) last = keptAt[k]!
    }
    let first = base.length
    for (let k = working.length - 1; k >= 0; k--) {
      if (keptAt[k]! >= 0) {
        first = keptAt[k]!
        continue
      }
      const i = baseIndex.get(working[k]!.ref)
      const start = after[k]!
      if (i === undefined || (i >= start && i < first)) continue
      // Do not keep the blocks between the gap and `i`, both ends not
      // included. The block at `i` is not kept, because its ref is on
      // the pending block.
      const [low, high] = i < start ? [i, start] : [first - 1, i]
      for (let j = 0; j < working.length; j++) {
        const at = keptAt[j]!
        if (at > low && at < high) {
          keptAt[j] = -1
          changed = true
        }
      }
    }
  }

  const hunks: Hunk[] = []
  let from = 0
  let anchor: string | null = null
  let blocks: RefBlock[] = []
  const close = (end: number) => {
    const replaces = base.slice(from, end).map(toRefBlock)
    if (replaces.length > 0 || blocks.length > 0)
      hunks.push({ after: anchor, replaces, blocks })
    blocks = []
  }
  working.forEach((block, k) => {
    const i = keptAt[k]!
    if (i < 0) {
      blocks.push(toRefBlock(block))
      return
    }
    close(i)
    anchor = block.ref
    from = i + 1
  })
  close(base.length)
  return hunks
}

/// Keep the hunks valid for a new list of blocks of the editor (`live`).
/// `previous` is the list of blocks that the hunks were made for.
///
/// A hunk is dropped when a block that it replaces is deleted, has
/// another rev, or is no longer next to the other blocks of the hunk.
/// The `after` of a kept replace or delete is the block of the editor
/// that comes right before its first block now. When the block before an
/// insert is deleted, the insert moves after the nearest block before it
/// in `previous` that is still there, or to the start. When new blocks
/// of the editor follow the block before an insert, for example after
/// the user split that block, the insert moves after these new blocks.
/// Thus it does not go between the parts of a split block.
///
/// The kept hunks are in document order, also when the user moved
/// blocks of the editor.
export function rebaseHunks(
  hunks: readonly Hunk[],
  previous: readonly BlockRefEntry[],
  live: readonly BlockRefEntry[]
): { hunks: Hunk[]; dropped: DroppedHunk[] } {
  const liveIndex = new Map(live.map((block, i) => [block.ref, i]))
  const old = new Set(previous.map((block) => block.ref))
  const kept: Hunk[] = []
  const dropped: DroppedHunk[] = []
  for (const hunk of hunks) {
    const reason = checkReplaces(hunk, live, liveIndex)
    if (reason) {
      dropped.push({ hunk, reason })
      continue
    }
    const first = hunk.replaces[0]
    if (first) {
      const i = liveIndex.get(first.ref)!
      const after = i > 0 ? live[i - 1]!.ref : null
      kept.push(after === hunk.after ? hunk : { ...hunk, after })
      continue
    }
    let { after } = hunk
    if (after !== null && !liveIndex.has(after)) {
      let i = previous.findIndex((block) => block.ref === after)
      after = null
      while (--i >= 0) {
        if (!liveIndex.has(previous[i]!.ref)) continue
        after = previous[i]!.ref
        break
      }
    }
    if (after !== null) {
      let i = liveIndex.get(after)!
      while (i + 1 < live.length && !old.has(live[i + 1]!.ref)) i++
      after = live[i]!.ref
    }
    kept.push(after === hunk.after ? hunk : { ...hunk, after })
  }
  // A replace starts at its first block. An insert comes right after
  // its block, and before a replace that starts at the next block, as
  // in `buildWorking`. The sort is stable, so inserts after the same
  // block keep their order.
  const place = ({ after, replaces }: Hunk) =>
    replaces[0]
      ? liveIndex.get(replaces[0].ref)!
      : (after === null ? -1 : liveIndex.get(after)!) + 0.5
  kept.sort((a, b) => place(a) - place(b))
  return { hunks: kept, dropped }
}

/// Find the place of each hunk in `target`: the top-level blocks of
/// `target` between the blocks of the editor (`live`) around the hunk.
/// `target` must be the document of the editor with replaces in it,
/// such as the result of `computeAcceptedDoc` for the working document.
/// A replace keeps the node of each block outside its range, and the
/// working document has the node of the editor for each block that no
/// hunk replaces, so the function finds these blocks by node. Returns
/// `null` when it does not find each of them in order.
export function placesIn(
  target: Node,
  live: readonly RefBlock[],
  hunks: readonly Hunk[],
  bounds: ReadonlyMap<Hunk, HunkBounds>
): Map<Hunk, readonly Node[]> | null {
  const replaced = new Set(
    hunks.flatMap((hunk) => hunk.replaces.map((block) => block.ref))
  )
  const index = new Map<string, number>()
  let i = 0
  for (const block of live) {
    if (replaced.has(block.ref)) continue
    while (i < target.childCount && target.child(i) !== block.node) i++
    if (i === target.childCount) return null
    index.set(block.ref, i++)
  }
  const places = new Map<Hunk, readonly Node[]>()
  for (const hunk of hunks) {
    const { prev, next } = bounds.get(hunk) ?? { prev: null, next: null }
    const start = prev === null ? 0 : index.get(prev)! + 1
    const stop = next === null ? target.childCount : index.get(next)!
    const nodes: Node[] = []
    for (let k = start; k < stop; k++) nodes.push(target.child(k))
    places.set(hunk, nodes)
  }
  return places
}

function checkReplaces(
  hunk: Hunk,
  live: readonly BlockRefEntry[],
  liveIndex: ReadonlyMap<string, number>
): DropReason | undefined {
  let last = -1
  for (const { ref, rev } of hunk.replaces) {
    const i = liveIndex.get(ref)
    if (i === undefined) return { kind: 'deleted', ref }
    if (live[i]!.rev !== rev) return { kind: 'changed', ref }
    if (last >= 0 && i !== last + 1) return { kind: 'moved' }
    last = i
  }
  return undefined
}

/// Make the working document: the blocks of the editor (`live`) with
/// each hunk in its place. Each hunk must be valid for `live`, see
/// `rebaseHunks`. Returns `null` when the blocks are not valid content
/// for `doc`, for example when no block is left.
export function buildWorking(
  doc: Node,
  live: readonly RefBlock[],
  hunks: readonly Hunk[]
): Working | null {
  const startOf = new Map<string, Hunk>()
  const replaced = new Set<string>()
  const inserts = new Map<string | null, Hunk[]>()
  for (const hunk of hunks) {
    const first = hunk.replaces[0]
    if (first) {
      startOf.set(first.ref, hunk)
      for (const { ref } of hunk.replaces) replaced.add(ref)
      continue
    }
    const list = inserts.get(hunk.after)
    if (list) list.push(hunk)
    else inserts.set(hunk.after, [hunk])
  }

  const nodes: Node[] = []
  const entries: BlockRefEntry[] = []
  const ranges: number[] = []
  const bounds = new Map<Hunk, HunkBounds>()
  let open: { start: number; oldSize: number; newSize: number } | null = null
  let pos = 0
  let prev: string | null = null
  let waiting: Hunk[] = []

  const range = () => (open ??= { start: pos, oldSize: 0, newSize: 0 })
  const close = () => {
    if (open) ranges.push(open.start, open.oldSize, open.newSize)
    open = null
  }
  const emit = (hunk: Hunk) => {
    const current = range()
    for (const block of hunk.blocks) {
      nodes.push(block.node)
      entries.push({ ref: block.ref, rev: block.rev })
      current.newSize += block.node.nodeSize
    }
    waiting.push(hunk)
  }
  const keep = (block: RefBlock) => {
    close()
    nodes.push(block.node)
    entries.push({ ref: block.ref, rev: block.rev })
    for (const hunk of waiting) bounds.set(hunk, { prev, next: block.ref })
    waiting = []
    prev = block.ref
  }

  for (const hunk of inserts.get(null) ?? []) emit(hunk)
  for (const block of live) {
    const hunk = startOf.get(block.ref)
    if (hunk) emit(hunk)
    if (replaced.has(block.ref)) range().oldSize += block.node.nodeSize
    else keep(block)
    pos += block.node.nodeSize
    for (const insert of inserts.get(block.ref) ?? []) emit(insert)
  }
  close()
  for (const hunk of waiting) bounds.set(hunk, { prev, next: null })

  const content = Fragment.fromArray(nodes)
  if (nodes.length === 0 || !doc.type.validContent(content)) return null
  return { nodes, entries, map: new StepMap(ranges), bounds }
}

/// The public form of the hunks.
export function summarize(hunks: readonly Hunk[]): AgentPendingChange[] {
  return hunks.map((hunk) =>
    Object.freeze({
      after: hunk.after,
      replaces: Object.freeze(hunk.replaces.map((block) => block.ref)),
      blocks: Object.freeze(hunk.blocks.map((block) => block.ref)),
    })
  )
}
