import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { isSyncedChain } from '@milkdown/core'
import { contentStepMap } from '@milkdown/prose'
import { Mark } from '@milkdown/prose/model'
import { Mapping, ReplaceStep, StepMap } from '@milkdown/prose/transform'

import type { CommentAnchor, CommentRange } from './types'

import { anchorNodeAt, createAnchor, resolveAnchor } from './anchor'

/// The number of positions around a range in which a change counts as a
/// change of the text next to the range. It is the number of positions
/// that an anchor reads for the text before and after it.
const contextSpan = 64

/// The maximum number of positions that the plugin moves a delete to
/// find a place that does not cut a range. See `alignDelete`.
const maxSlide = 1000

/// What the plugin knows about the place of one thread.
export interface CommentItem {
  /// The anchor with the text of the range at the time of its last
  /// change. Its positions can be old: `range` has the current ones.
  readonly anchor: CommentAnchor
  /// The range in the current document, or `null` for a detached thread.
  readonly range: CommentRange | null
  /// `true` for a detached thread that never had a place in this editor:
  /// the document did not have the content of its anchor when the thread
  /// came from the store. The content can come later, for example when
  /// the editor gets its document after the threads. Each other detached
  /// thread had a place, and a change removed its content.
  readonly unplaced?: boolean
  /// The anchor from before deletes made the content of the thread
  /// smaller. A user can delete a word one character at a time. Then the
  /// anchor of the detached thread has only the last character, and an
  /// undo puts the full word back. The plugin searches this anchor too.
  readonly before?: CommentAnchor
}

/// The mapping for the change of `tr`, and whether its steps say where
/// the content changed.
///
/// A collaboration binding replaces the full document for each change of
/// a peer, and for an undo. The mapping of such a transaction moves each
/// position to an end of the document. The same is true for each other
/// transaction that replaces the full document, such as `replaceAll`.
/// For these, the function compares the two documents, and the mapping
/// is the smallest replace between them. Such a replace can cover more
/// than the content that changed, so its steps are not exact.
export function mappingOf(tr: Transaction, oldDoc: Node, doc: Node) {
  const [step] = tr.steps
  const replacesAll =
    tr.steps.length === 1 &&
    step instanceof ReplaceStep &&
    step.from === 0 &&
    step.to === oldDoc.content.size
  if (!replacesAll && !isSyncedChain(tr))
    return { mapping: tr.mapping, exact: true }
  return { mapping: new Mapping([contentStepMap(oldDoc, doc)]), exact: false }
}

/// Map `range` through `mapping`.
///
/// - `touched`: a step changed content in the range or next to it, so
///   the text of the anchor can be different.
/// - `cut`: a step replaced content across an edge of the range, or the
///   full range.
function mapRange(range: CommentRange, mapping: Mapping) {
  let { from, to } = range
  let touched = false
  let cut = false
  for (const map of mapping.maps) {
    map.forEach((start, end) => {
      if (start <= to + contextSpan && end >= from - contextSpan) touched = true
      if (start < to && end > from && (start < from || end > to)) cut = true
      if (start <= from && end >= to) cut = true
    })
    from = map.map(from, 1)
    to = Math.max(from, map.map(to, -1))
  }
  return { from, to, touched, cut }
}

/// Map the position of a detached thread through `mapping`. `put` has
/// the ranges of the new content that the steps put at the position or
/// next to it, as ranges of the new document.
function mapDetached(pos: number, span: number, mapping: Mapping) {
  const put: CommentRange[] = []
  mapping.maps.forEach((map, index) => {
    pos = map.map(pos, 1)
    const rest = mapping.slice(index + 1)
    map.forEach((_start, _end, newStart, newEnd) => {
      if (newEnd <= newStart) return
      if (newStart > pos + span || newEnd < pos - span) return
      const from = rest.map(newStart, -1)
      const to = rest.map(newEnd, 1)
      if (from < to) put.push({ from, to })
    })
  })
  return { pos, put }
}

/// Find the content of `anchor` in the range `within` of the document,
/// with the text around it that the anchor has. Thus a search in much
/// content does not give the same words at another place.
const findWithContext = (
  doc: Node,
  anchor: CommentAnchor,
  within: CommentRange
): CommentRange | null => resolveAnchor(doc, anchor, { within, context: true })

/// The ranges of the new document that have the content that the steps
/// of `mapping` put in.
function insertedRanges(mapping: Mapping): CommentRange[] {
  const ranges: CommentRange[] = []
  mapping.maps.forEach((map, index) => {
    const rest = mapping.slice(index + 1)
    map.forEach((_start, _end, newStart, newEnd) => {
      if (newEnd <= newStart) return
      const from = rest.map(newStart, -1)
      const to = rest.map(newEnd, 1)
      if (from < to) ranges.push({ from, to })
    })
  })
  return ranges
}

/// Find the content of a thread that a change removed, when it is back
/// at `pos` or next to it with the text that it had around it. Thus the
/// thread does not go to the same word at another place.
function findReturned(
  doc: Node,
  anchor: CommentAnchor,
  pos: number
): CommentRange | null {
  const span = searchSpan(anchor)
  return resolveAnchor(
    doc,
    { ...anchor, from: pos, to: pos },
    { within: { from: pos - span, to: pos + span }, context: true }
  )
}

/// The number of positions around the position of an anchor in which
/// the plugin searches its content again. A position is not always a
/// character, so it is more than the length of the text.
const searchSpan = (anchor: CommentAnchor) =>
  2 * anchor.quote.exact.length + contextSpan

/// The item for the range `range` of the new document, or a detached
/// item when the range does not have the content of a thread.
function itemAt(
  item: CommentItem,
  doc: Node,
  range: CommentRange,
  touched: boolean
): CommentItem {
  const isNode = item.anchor.type === 'node'
  const created =
    isNode && anchorNodeAt(doc, range) !== item.anchor.node
      ? null
      : touched
        ? createAnchor(doc, range)
        : item.anchor
  // A new anchor has no value of the range codec. The item keeps the
  // value of the store until the plugin writes a new one.
  const { stable } = item.anchor
  const anchor =
    created && created !== item.anchor && stable !== undefined
      ? { ...created, stable }
      : created
  if (anchor) return { anchor, range }
  // The content is not in the document now. The anchor keeps its text,
  // and the position where the content was.
  const { from } = range
  return { anchor: { ...item.anchor, from, to: from }, range: null }
}

/// The text character after `pos`, with its marks, or `null` when the
/// content there is not text.
function charAt(doc: Node, pos: number) {
  if (pos < 0 || pos >= doc.content.size) return null
  const node = doc.resolve(pos).nodeAfter
  return node?.isText ? { char: node.text![0]!, marks: node.marks } : null
}

/// Whether the content after `a` and after `b` is the same text
/// character with the same marks.
function sameChar(doc: Node, a: number, b: number): boolean {
  const first = charAt(doc, a)
  const second = charAt(doc, b)
  return (
    !!first &&
    !!second &&
    first.char === second.char &&
    Mark.sameSet(first.marks, second.marks)
  )
}

/// Find another place for a delete that cuts `range`.
///
/// A comparison of two documents cannot always tell where a delete was.
/// For example, in `one two three`, the delete of `two ` and the delete
/// of `wo t` give the same document, and the comparison gives the second
/// one. The delete can move to the left while the character before it is
/// the same as its last character, and to the right while the character
/// after it is the same as its first character. Each of these places
/// gives the same document.
///
/// The function returns the step map of the place that does not cut an
/// edge of the range: a place outside the range, then a place inside
/// it, then a place that covers all of it. It returns `null` when the
/// map is not one delete, or when each place cuts an edge.
function alignDelete(
  oldDoc: Node,
  map: StepMap,
  range: CommentRange
): StepMap | null {
  let change: { start: number; end: number; size: number } | undefined
  map.forEach((start, end, newStart, newEnd) => {
    change = { start, end, size: newEnd - newStart }
  })
  if (!change || change.size !== 0) return null
  const { start, end } = change
  const { from, to } = range

  let left = 0
  while (left < maxSlide && sameChar(oldDoc, start - left - 1, end - left - 1))
    left++
  let right = 0
  while (right < maxSlide && sameChar(oldDoc, start + right, end + right))
    right++

  let best: { offset: number; rank: number } | undefined
  for (let offset = -left; offset <= right; offset++) {
    const s = start + offset
    const e = end + offset
    const rank =
      e <= from || s >= to
        ? 0
        : s >= from && e <= to && e - s < to - from
          ? 1
          : s <= from && e >= to
            ? 2
            : -1
    if (rank < 0) continue
    const nearer = Math.abs(offset) < Math.abs(best?.offset ?? Infinity)
    if (!best || rank < best.rank || (rank === best.rank && nearer))
      best = { offset, rank }
  }
  if (!best) return null
  return new StepMap([start + best.offset, end - start, 0])
}

/// The change of `map` when the map puts new content in the document,
/// or `null` when the map only removes content. `from` and `to` are the
/// range of the new content, and `start` and `end` are the range of the
/// old content that it replaces.
function newContent(map: StepMap) {
  let change:
    | { start: number; end: number; from: number; to: number }
    | undefined
  map.forEach((start, end, from, to) => {
    if (to > from) change = { start, end, from, to }
  })
  return change ?? null
}

/// Find the content of a range after a replace that is not exact and
/// that covers the range. See `newContent` for `put`.
///
/// Such a replace goes from the first difference of the two documents
/// to the last one, so it can cover much content that did not change.
/// The content of the range can be at each place in the new content.
/// The same text outside the new content is not the content of the
/// range, because the replace did not touch it.
///
/// The text around the content tells which place is the correct one.
/// When that text changed too, the function gives a place only if the
/// old document had the text of the range one time. If not, it cannot
/// tell the content of the range from the same words at another place.
function findInReplace(
  item: CommentItem & { range: CommentRange },
  oldDoc: Node,
  doc: Node,
  put: NonNullable<ReturnType<typeof newContent>>
): CommentRange | null {
  const { range } = item
  const size = range.to - range.from
  const within = { from: put.from - size, to: put.to + size }
  // The place of the content if the text before it did not change. It
  // is only where the search starts: the anchor has an empty range, so
  // the same words at that place get no preference.
  const from = put.from + (range.from - put.start)
  const anchor = { ...item.anchor, from, to: from }

  const found =
    findWithContext(doc, anchor, within) ??
    (isUnique(oldDoc, item.anchor)
      ? resolveAnchor(doc, anchor, { within })
      : null)
  return found && found.from < put.to && found.to > put.from ? found : null
}

/// The text of `range`, as the quote of an anchor has it.
const textOf = (doc: Node, range: CommentRange): string =>
  createAnchor(doc, range)?.quote.exact ?? ''

/// Whether the document has the content of `anchor` one time only: its
/// text, or a node of its type.
function isUnique(doc: Node, anchor: CommentAnchor): boolean {
  if (anchor.type === 'node') {
    let count = 0
    doc.descendants((node) => {
      if (node.type.name === anchor.node) count++
    })
    return count === 1
  }
  const { exact } = anchor.quote
  // The text as the quote of an anchor has it.
  const all = textOf(doc, { from: 0, to: doc.content.size })
  const first = all.indexOf(exact)
  return first >= 0 && all.indexOf(exact, first + 1) < 0
}

/// Find an edge of a range again after a replace that is not exact and
/// that covers that edge only. See `newContent` for `put`.
///
/// Such a replace can start before the range and end in it when the
/// text changed before the range and also in it. Then the mapping keeps
/// only the part of the range after the replace. When the new content
/// has the part that the replace covers, the range starts there. The
/// same applies to the end of the range.
function findCutEdge(
  range: CommentRange,
  oldDoc: Node,
  doc: Node,
  put: NonNullable<ReturnType<typeof newContent>>
): Partial<CommentRange> {
  const head = put.start <= range.from && put.end < range.to
  const tail = put.start > range.from && put.end >= range.to
  if (!head && !tail) return {}
  const exact = head
    ? textOf(oldDoc, { from: range.from, to: put.end })
    : textOf(oldDoc, { from: put.start, to: range.to })
  if (!exact) return {}
  // The search starts at the side of the part that the mapping keeps.
  const pos = head ? put.to : put.from
  const found = resolveAnchor(
    doc,
    {
      type: 'text',
      from: pos,
      to: pos,
      quote: { exact, prefix: '', suffix: '' },
    },
    { within: { from: put.from, to: put.to } }
  )
  if (!found) return {}
  return head ? { from: found.from } : { to: found.to }
}

/// Move one attached thread through a change of the document.
function followAttached(
  item: CommentItem & { range: CommentRange },
  oldDoc: Node,
  doc: Node,
  mapping: Mapping,
  exact: boolean
): CommentItem {
  let mapped = mapRange(item.range, mapping)
  const { from, to } = mapped
  if (from === item.range.from && to === item.range.to && !mapped.touched)
    return item

  if (mapped.cut && !exact) {
    const [map] = mapping.maps
    // A replace that is not exact can cover the range when the content
    // of the range did not change. Then the new content still has it.
    const put = map && newContent(map)
    const found = put && findInReplace(item, oldDoc, doc, put)
    if (found) return itemAt(item, doc, found, true)

    const aligned = map && alignDelete(oldDoc, map, item.range)
    if (aligned) mapped = mapRange(item.range, new Mapping([aligned]))
    else if (put && item.anchor.type === 'text')
      mapped = { ...mapped, ...findCutEdge(item.range, oldDoc, doc, put) }
  }
  const next = itemAt(
    item,
    doc,
    { from: mapped.from, to: mapped.to },
    mapped.touched
  )
  if (next.range) return withBefore(item, next)

  // The steps removed the content of the range. A transaction that
  // replaces a block, or moves it, puts the content in again at another
  // place. Then the thread goes with its content.
  if (exact)
    for (const within of insertedRanges(mapping)) {
      const found = resolveAnchor(doc, next.anchor, { within, context: true })
      if (found) return itemAt(item, doc, found, true)
    }
  return item.before ? { ...next, before: item.before } : next
}

/// Whether `text` has the characters of `part` in the same order, with
/// or without other characters between them. It is so after a delete
/// at the start, at the end or in the middle of `text`.
function isPartOf(part: string, text: string): boolean {
  let at = 0
  for (const char of part) {
    at = text.indexOf(char, at) + 1
    if (at === 0) return false
  }
  return true
}

/// Keep the anchor from before a delete made the content of a thread
/// smaller. See `CommentItem.before`. Each other change of the content
/// ends the list of deletes, so the item does not keep the old anchor.
function withBefore(item: CommentItem, next: CommentItem): CommentItem {
  const was = item.anchor.quote.exact
  const now = next.anchor.quote.exact
  if (now === was)
    return item.before && next !== item
      ? { ...next, before: item.before }
      : next
  const smaller = now.length < was.length && isPartOf(now, was)
  return smaller ? { ...next, before: item.before ?? item.anchor } : next
}

/// Move one detached thread through a change of the document.
///
/// - A thread whose content a change removed is attached again when a
///   change puts that content back at its place, for example an undo.
///   See `findReturned`.
/// - A thread that never had a place is attached when the document gets
///   the content of its anchor, with the text around it that the anchor
///   has. See `CommentItem.unplaced`.
function followDetached(
  item: CommentItem,
  doc: Node,
  mapping: Mapping,
  exact: boolean
): CommentItem {
  if (item.unplaced) {
    const inserted = insertedRanges(mapping)
    if (inserted.length === 0) return item
    const span = searchSpan(item.anchor)
    // Exact steps tell where the new content is, so the search is only
    // there. Else the search is in the full document.
    const places: (CommentRange | undefined)[] = exact
      ? inserted.map(({ from, to }) => ({ from: from - span, to: to + span }))
      : [undefined]
    // After a change of the user, the positions of the anchor are old.
    // An anchor with an empty range has no preference for them.
    const anchor = exact
      ? { ...item.anchor, to: item.anchor.from }
      : item.anchor
    for (const within of places) {
      const found = resolveAnchor(doc, anchor, { within, context: true })
      if (found) return itemAt(item, doc, found, true)
    }
    return item
  }

  const span = searchSpan(item.anchor)
  const { pos, put } = mapDetached(item.anchor.from, span, mapping)
  if (put.length > 0) {
    const anchors = item.before ? [item.before, item.anchor] : [item.anchor]
    // The anchor from before the deletes has text that the change did
    // not put back in full when the user types only a part of it. Then
    // the same text at another place is not the content of the thread.
    const isReturned = (anchor: CommentAnchor, found: CommentRange) =>
      anchor !== item.before ||
      found.from === pos ||
      put.some(({ from, to }) => found.from < to && found.to > from)
    for (const anchor of anchors) {
      const found = findReturned(doc, anchor, pos)
      if (found && isReturned(anchor, found))
        return itemAt(item, doc, found, true)
    }
    // New content can be much larger than the search above, for example
    // when an undo puts back many blocks.
    for (const { from, to } of put) {
      const within = { from: from - span, to: to + span }
      for (const anchor of anchors) {
        const found = findWithContext(
          doc,
          { ...anchor, from: pos, to: pos },
          within
        )
        if (found && isReturned(anchor, found))
          return itemAt(item, doc, found, true)
      }
    }
  }
  return pos === item.anchor.from
    ? item
    : { ...item, anchor: { ...item.anchor, from: pos, to: pos } }
}

/// The place of a thread that comes from the store.
///
/// An anchor with an empty range is the anchor of a detached thread: a
/// user removed its content. The thread is attached only when the
/// content is back at the place of the anchor. See `findReturned`.
///
/// For each other anchor, the document must have its content. When it
/// does not, the thread has no place yet. See `CommentItem.unplaced`.
export function resolveStored(anchor: CommentAnchor, doc: Node): CommentItem {
  if (anchor.from === anchor.to)
    return { anchor, range: findReturned(doc, anchor, anchor.from) }
  const range = resolveAnchor(doc, anchor, { context: true })
  return range ? { anchor, range } : { anchor, range: null, unplaced: true }
}

/// Move a range through the change of `tr`, as the plugin moves the
/// range of a thread. `oldDoc` is the document before `tr`. Returns
/// `null` when the content of the range is not in the new document.
///
/// Use it for a range that is not a thread yet, such as the range of a
/// comment that the user writes. A position mapping of the transaction
/// is not sufficient for it: see `mappingOf`.
export function followCommentRange(
  tr: Transaction,
  oldDoc: Node,
  range: CommentRange
): CommentRange | null {
  const anchor = createAnchor(oldDoc, range)
  if (!anchor) return null
  const { mapping, exact } = mappingOf(tr, oldDoc, tr.doc)
  return followItem({ anchor, range }, oldDoc, tr.doc, mapping, exact).range
}

/// Move the place of one thread through a change of the document from
/// `oldDoc` to `doc`. Returns `item` when nothing changed for it. See
/// `mappingOf` for `mapping` and `exact`.
export function followItem(
  item: CommentItem,
  oldDoc: Node,
  doc: Node,
  mapping: Mapping,
  exact: boolean
): CommentItem {
  return item.range
    ? followAttached(
        item as CommentItem & { range: CommentRange },
        oldDoc,
        doc,
        mapping,
        exact
      )
    : followDetached(item, doc, mapping, exact)
}

/// Reads the value of a range codec for the state of one transaction.
export type DecodeRange = (
  value: Record<string, unknown>
) => CommentRange | null

/// The place of a thread that the anchor of the store gives, for an
/// editor with a range codec. Returns `undefined` when the anchor does
/// not tell the place.
///
/// The result depends only on the document and the anchor. Thus two
/// editors with the same document and the same anchor have the same
/// place for the thread.
///
/// - An anchor with an empty range is the anchor of a detached thread:
///   the editor of the user who removed its content wrote it.
/// - A value of the codec that gives a range with content gives that
///   range.
/// - Each other anchor does not tell: it has no value of the codec, the
///   editor cannot read the value, or the value gives no content. The
///   last case does not mean that the content is gone. A collaboration
///   binding can make the content again with new identities, for
///   example when a user splits a paragraph. The editor of that user
///   then writes a new anchor.
export function placeOf(
  anchor: CommentAnchor,
  doc: Node,
  decode: DecodeRange
): CommentItem | undefined {
  if (anchor.from === anchor.to) return { anchor, range: null }
  if (anchor.stable === undefined) return undefined
  const range = decode(anchor.stable)
  if (!range) return undefined

  const created = createAnchor(doc, range)
  const isNode = anchor.type === 'node'
  if (!created || (isNode && anchorNodeAt(doc, range) !== anchor.node))
    return undefined
  return { anchor: { ...created, stable: anchor.stable }, range }
}

/// Whether two items have the same place and the same text.
export function samePlace(a: CommentItem, b: CommentItem): boolean {
  if (!a.range || !b.range) return !a.range && !b.range
  return (
    a.range.from === b.range.from &&
    a.range.to === b.range.to &&
    a.anchor.quote.exact === b.anchor.quote.exact
  )
}
