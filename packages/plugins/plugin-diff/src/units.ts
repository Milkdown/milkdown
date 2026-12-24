import type { Change } from '@milkdown/prose/changeset'
import type { Node, ResolvedPos } from '@milkdown/prose/model'
import type { ReplaceAroundStep, ReplaceStep } from '@milkdown/prose/transform'

import { replaceStep } from '@milkdown/prose/transform'

import type { DiffRange, DiffUnit, RejectedRange } from './types'

/// Whether the range `b` starts where the range `a` ends, in both docs.
function touches(a: DiffRange, b: DiffRange): boolean {
  return a.toA === b.fromA && a.toB === b.fromB
}

/// Whether the replace of `range` would undo a reject. That is so when
/// it would remove content of the current doc that a reject kept: its
/// range of the current doc shares content with the non-empty range of
/// the current doc of a rejected range. It is also so when it would put
/// in content of newDoc that a reject left out: its range of newDoc
/// shares content with the non-empty range of newDoc of a rejected
/// range. The accept commands do not apply such a range, and no unit
/// joins across a rejected change.
export function undoesReject(
  range: DiffRange,
  rejectedRanges: readonly RejectedRange[]
): boolean {
  return rejectedRanges.some(
    (r) =>
      (r.fromB < r.toB && range.fromB < r.toB && range.toB > r.fromB) ||
      (r.fromA != null &&
        r.toA != null &&
        r.fromA < r.toA &&
        range.fromA < r.toA &&
        range.toA > r.fromA)
  )
}

/// Whether the nodes around `a` in its doc have the same types as the
/// nodes around `b` in its doc, at each depth.
function sameAncestors(a: ResolvedPos, b: ResolvedPos): boolean {
  if (a.depth !== b.depth) return false
  for (let d = 0; d <= a.depth; d++)
    if (a.node(d).type !== b.node(d).type) return false
  return true
}

/// A fast path of `canApplyRange` for a range that is inside one
/// textblock in each doc, with the same types of nodes around it. The
/// replace then puts the inline content in place as it is, with no
/// fitting and no filler, when the textblock can hold the result. Return
/// `null` for any other range.
function inlineResult(
  doc: Node,
  newDoc: Node,
  range: DiffRange
): boolean | null {
  const $from = doc.resolve(range.fromA)
  const $fromB = newDoc.resolve(range.fromB)
  if (!$from.parent.isTextblock || !$fromB.parent.isTextblock) return null
  if (range.toA > $from.end() || range.toB > $fromB.end()) return null
  if (!sameAncestors($from, $fromB)) return null
  const parent = $from.parent
  const start = $from.parentOffset
  const end = start + range.toA - range.fromA
  const startB = $fromB.parentOffset
  const content = $fromB.parent.content.cut(
    startB,
    startB + range.toB - range.fromB
  )
  if (parent.content.cut(start, end).eq(content)) return false
  const result = parent.content
    .cut(0, start)
    .append(content)
    .append(parent.content.cut(end))
  return parent.type.validContent(result)
}

/// Whether `tr.replace(range.fromA, range.toA, slice)` changes `doc` and
/// puts `slice` into it as it is, at the place that it has in `newDoc`.
/// `slice` is the content of `newDoc` from `range.fromB` to `range.toB`.
///
/// `tr.replace` fits a slice that the schema does not allow at the
/// place: it can wrap a node, change its type or drop it. When it drops
/// all of the slice, it makes no step at all. The replace then does not
/// give the content of the new doc. The content must also go in the same
/// parent nodes as in `newDoc`: at the start and at the end of the
/// slice, the types of the nodes around it must be the same as in
/// `newDoc`. Else a range that starts at another depth in each doc can
/// put a node into another node, such as a blockquote into a
/// blockquote. A replace that does not change the doc does not count
/// either.
///
/// The replace can also add a block after the slice, to fill a node that
/// it leaves empty, such as an empty paragraph at the end of the doc or
/// in a blockquote. With `filler: true` that counts: the next diff shows
/// the block as a change. With `filler: false` it does not count.
///
/// The check reads only the region of the replace, not the whole doc.
export function canApplyRange(
  doc: Node,
  newDoc: Node,
  range: DiffRange,
  { filler }: { filler: boolean }
): boolean {
  const inline = inlineResult(doc, newDoc, range)
  if (inline != null) return inline
  const slice = newDoc.slice(range.fromB, range.toB)
  const step = replaceStep(doc, range.fromA, range.toA, slice) as
    | ReplaceStep
    | ReplaceAroundStep
    | null
  if (!step) return false
  const result = step.apply(doc).doc
  if (!result) return false
  const end = range.fromA + slice.size
  if (end > result.content.size) return false
  if (!result.slice(range.fromA, end).eq(slice)) return false
  if (!sameAncestors(result.resolve(range.fromA), newDoc.resolve(range.fromB)))
    return false
  if (!sameAncestors(result.resolve(end), newDoc.resolve(range.toB)))
    return false
  // The step changes only its own region, so the doc is the same when
  // the region is the same.
  const grow = result.content.size - doc.content.size
  if (
    grow === 0 &&
    result.slice(step.from, step.to).eq(doc.slice(step.from, step.to))
  )
    return false
  if (filler) return true
  return grow === slice.size - (range.toA - range.fromA)
}

function unitOf(changes: readonly Change[]): DiffUnit {
  const first = changes[0]!
  const last = changes[changes.length - 1]!
  return {
    fromA: first.fromA,
    toA: last.toA,
    fromB: first.fromB,
    toB: last.toB,
    changes,
  }
}

/// Group the pending `changes` into the units that a review accepts or
/// rejects as one. The changes must be in the order of the doc and must
/// not overlap, as `computeDocDiff` gives them. `doc` is the current doc
/// and `newDoc` is the doc under review. A rejected change is never
/// applied, so it is not in `changes` and it does not decide what goes
/// together. `rejectedRanges` only stops a join across a rejected
/// change. See `undoesReject`.
///
/// The rule:
///
/// 1. Changes that touch make a run. See `joinTouching` of
///    `@milkdown/prose`. When each change of a run can apply on its own,
///    with no filler block, each change is a unit. Else the whole run is
///    one unit: one replace of the run puts each node at the place that
///    it has in the new doc. See `canApplyRange`.
/// 2. A unit that cannot apply, with a filler block allowed, joins the
///    unit before it or the unit after it, until it can apply. The unit
///    that it joins is the one that makes a unit that can apply. When
///    both do, it is the one that makes the smaller unit. When none
///    does, it is the nearer one. The range of such a unit has unchanged
///    content between its changes. That content is the same in both
///    docs, so the replace keeps it. A unit does not join a unit when
///    the joined range would undo a reject. When it can join no unit,
///    it stays as it is, and its accept returns `false`.
///
/// The rule does not name a node. The units differ from the changes only
/// where the replace of a change on its own does not give the content of
/// the new doc. Examples:
///
/// - A node that must be the first child of the doc, such as a
///   frontmatter, takes the place of a paragraph. The diff gives two
///   changes that touch: delete the paragraph, and insert the node after
///   it. The insert cannot apply before the delete. Step 1 joins them.
/// - A paragraph in a blockquote becomes a heading. The diff deletes the
///   paragraph and inserts the heading. The delete on its own leaves an
///   empty blockquote, which gets an empty paragraph as a filler, and
///   the next diff deletes that paragraph again and again. Step 1 joins
///   them.
/// - When a node has more than 500 children, such as a doc with more
///   than 500 top-level blocks, `computeDocDiff` does not match its
///   children. It compares the tokens of its content with one ChangeSet.
///   A block that gets another type can then have two changes: its
///   opening token and its closing token, with its text between them.
///   The closing token cannot apply on its own, because the replace
///   keeps the type of the node that it closes. Step 2 joins them.
///
/// When all changes make one unit and it still cannot apply, the accept
/// commands return `false`.
export function groupDiffUnits(
  doc: Node,
  newDoc: Node,
  changes: readonly Change[],
  rejectedRanges: readonly RejectedRange[] = []
): DiffUnit[] {
  const fitsAlone = new Map<Change, boolean>()
  const fits = (group: readonly Change[]) => {
    if (group.length > 1)
      return canApplyRange(doc, newDoc, unitOf(group), { filler: true })
    const change = group[0]!
    let result = fitsAlone.get(change)
    if (result == null) {
      result = canApplyRange(doc, newDoc, change, { filler: true })
      fitsAlone.set(change, result)
    }
    return result
  }

  // Step 1: the runs of changes that touch.
  const groups: Change[][] = []
  let run: Change[] = []
  const flush = () => {
    const apart =
      run.length === 1 ||
      run.every((change) =>
        canApplyRange(doc, newDoc, change, { filler: false })
      )
    if (apart) run.forEach((change) => groups.push([change]))
    else groups.push(run)
    run = []
  }
  for (const change of changes) {
    const last = run[run.length - 1]
    if (last && !touches(last, change)) flush()
    run.push(change)
  }
  if (run.length > 0) flush()
  // Step 2: join a unit that cannot apply to a unit next to it.
  const size = (group: readonly Change[]) => {
    const unit = unitOf(group)
    return unit.toA - unit.fromA + unit.toB - unit.fromB
  }
  let i = 0
  while (i < groups.length && groups.length > 1) {
    const group = groups[i]!
    if (fits(group)) {
      i++
      continue
    }
    const allowed = (joined: Change[]) =>
      !undoesReject(unitOf(joined), rejectedRanges) ? joined : null
    const prev = i > 0 ? allowed([...groups[i - 1]!, ...group]) : null
    const next =
      i + 1 < groups.length ? allowed([...group, ...groups[i + 1]!]) : null
    if (!prev && !next) {
      i++
      continue
    }
    const prevFits = prev != null && fits(prev)
    const nextFits = next != null && fits(next)
    let withPrev: boolean
    if (prevFits && nextFits) withPrev = size(prev!) <= size(next!)
    else if (prevFits || nextFits) withPrev = prevFits
    else if (!next) withPrev = true
    else if (!prev) withPrev = false
    else
      withPrev =
        group[0]!.fromA - groups[i - 1]!.at(-1)!.toA <=
        groups[i + 1]![0]!.fromA - group.at(-1)!.toA
    if (withPrev) {
      groups.splice(i - 1, 2, prev!)
      i--
    } else {
      groups.splice(i, 2, next!)
    }
  }
  return groups.map(unitOf)
}
