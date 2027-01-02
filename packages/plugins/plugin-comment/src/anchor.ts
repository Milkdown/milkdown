import type { Node } from '@milkdown/prose/model'

import type { CommentAnchor, CommentRange } from './types'

/// The character in the place of a node with no text, such as an image.
const leafText = '\uFFFC'

/// The number of characters of the text before and after an anchor that
/// the anchor keeps.
const contextLength = 32

/// The number of positions before and after an anchor that the plugin
/// reads to get that text. A position is not always a character, so it
/// is more than `contextLength`.
const contextSpan = 64

/// The maximum number of places that a search compares.
const maxCandidates = 200

/// A part of the text of an index, with its place in the document.
interface Segment {
  /// The offset of the part in the text.
  readonly offset: number
  /// The number of characters of the part.
  readonly length: number
  /// The position of the start of the part in the document.
  readonly pos: number
  /// The number of positions of the part. For text, it is `length`.
  readonly size: number
}

/// The text of a range of a document, with the position of each
/// character.
interface TextIndex {
  readonly text: string
  readonly segments: readonly Segment[]
}

/// Read the text of `doc` from `from` to `to`. A line break is between
/// two blocks. A node with no text, such as an image or a hard break, is
/// the character U+FFFC.
function textIndex(doc: Node, from: number, to: number): TextIndex {
  // A search in the full document can run for many threads after one
  // change. One index for a document is enough.
  const full = from === 0 && to === doc.content.size
  const cached = full ? fullIndex.get(doc) : undefined
  if (cached) return cached
  const index = buildTextIndex(doc, from, to)
  if (full) fullIndex.set(doc, index)
  return index
}

/// The index of the full text of a document. A document never changes,
/// so the index stays correct. No editor can see the cache.
const fullIndex = new WeakMap<Node, TextIndex>()

function buildTextIndex(doc: Node, from: number, to: number): TextIndex {
  let text = ''
  let pendingBreak = false
  const segments: Segment[] = []
  const push = (value: string, pos: number, size: number) => {
    // A break at the start of the text says nothing, so it is left out.
    if (pendingBreak && text) text += '\n'
    pendingBreak = false
    segments.push({ offset: text.length, length: value.length, pos, size })
    text += value
  }

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isText) {
      const start = Math.max(from, pos)
      const end = Math.min(to, pos + node.nodeSize)
      if (end > start)
        push(node.text!.slice(start - pos, end - pos), start, end - start)
    } else if (node.isLeaf) {
      if (node.isBlock) pendingBreak = true
      if (pos >= from && pos + node.nodeSize <= to)
        push(leafText, pos, node.nodeSize)
      if (node.isBlock) pendingBreak = true
    } else if (node.isTextblock) {
      pendingBreak = true
    }
    return true
  })
  return { text, segments }
}

/// The range of the document for the characters from `start` to `end`
/// of the text of `index`.
function rangeOf(
  { segments }: TextIndex,
  start: number,
  end: number
): CommentRange | null {
  // A line break is between two segments. The first character after it
  // is the start of the next segment.
  const first = segments.find(
    (segment) => start < segment.offset + segment.length
  )
  let last: Segment | undefined
  for (const segment of segments) if (segment.offset < end) last = segment
  if (!first || !last) return null

  const isText = (segment: Segment) => segment.length === segment.size
  const from = isText(first)
    ? first.pos + Math.max(start - first.offset, 0)
    : first.pos
  const to = isText(last)
    ? last.pos + Math.min(end - last.offset, last.length)
    : last.pos + last.size
  return from < to ? { from, to } : null
}

/// The text right before `pos`, at most `contextLength` characters. It
/// ends with a line break when `pos` is at the start of a block, so the
/// text of the block before it is not text of the block of `pos`.
function textBefore(doc: Node, pos: number): string {
  const index = textIndex(doc, Math.max(0, pos - contextSpan), pos)
  const last = index.segments.at(-1)
  const text = last && last.pos + last.size < pos ? `${index.text}\n` : ''
  return (text || index.text).slice(-contextLength)
}

/// The text right after `pos`, at most `contextLength` characters. It
/// starts with a line break when `pos` is at the end of a block.
function textAfter(doc: Node, pos: number): string {
  const end = Math.min(doc.content.size, pos + contextSpan)
  const index = textIndex(doc, pos, end)
  const first = index.segments[0]
  const text = first && first.pos > pos ? `\n${index.text}` : index.text
  return text.slice(0, contextLength)
}

/// The number of characters that the ends of `a` and `b` share.
function sharedEnd(a: string, b: string): number {
  let count = 0
  while (
    count < a.length &&
    count < b.length &&
    a[a.length - 1 - count] === b[b.length - 1 - count]
  )
    count++
  return count
}

/// The number of characters that the starts of `a` and `b` share.
function sharedStart(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[count] === b[count]) count++
  return count
}

/// Whether the positions of `range` are positions of `doc`. An anchor
/// comes from a store, so its positions can be any value.
function inDoc(doc: Node, { from, to }: CommentRange): boolean {
  return (
    Number.isInteger(from) &&
    Number.isInteger(to) &&
    from >= 0 &&
    to <= doc.content.size
  )
}

/// The name of the node type when `range` is exactly one node with no
/// content that a user can select a part of, such as an image. Else
/// `undefined`: the range is a range of text.
export function anchorNodeAt(
  doc: Node,
  range: CommentRange
): string | undefined {
  if (!inDoc(doc, range)) return undefined
  const node = doc.nodeAt(range.from)
  if (!node || node.isText || !(node.isLeaf || node.isAtom)) return undefined
  return range.from + node.nodeSize === range.to ? node.type.name : undefined
}

/// Make the anchor for a range of `doc`. Returns `null` for a range that
/// has no content, such as an empty range or an empty paragraph.
export function createAnchor(
  doc: Node,
  range: CommentRange
): CommentAnchor | null {
  const { from, to } = range
  if (!inDoc(doc, range) || from >= to) return null
  const exact = textIndex(doc, from, to).text
  if (!exact) return null

  const node = anchorNodeAt(doc, range)
  return {
    type: node ? 'node' : 'text',
    ...(node ? { node } : {}),
    from,
    to,
    quote: {
      exact,
      prefix: textBefore(doc, from),
      suffix: textAfter(doc, to),
    },
  }
}

/// Whether `range` of `doc` has the content of `anchor`.
function matches(doc: Node, anchor: CommentAnchor, range: CommentRange) {
  const { from, to } = range
  if (!inDoc(doc, range) || from >= to) return false
  if (anchor.type === 'node' && anchorNodeAt(doc, range) !== anchor.node)
    return false
  return textIndex(doc, from, to).text === anchor.quote.exact
}

/// The offset in the text of `index` of the position `pos`.
function offsetOf({ text, segments }: TextIndex, pos: number): number {
  const segment = segments.find(({ pos: start, size }) => pos < start + size)
  if (!segment) return text.length
  return (
    segment.offset + Math.min(Math.max(pos - segment.pos, 0), segment.length)
  )
}

/// Make ranges from `items` with `toRange`, from the item that is
/// nearest to `target` to the farthest one, until `maxCandidates`
/// ranges. An item with no range does not count.
///
/// A short text can occur many times in a long document, and the place
/// of the thread is most likely near the old positions of its anchor.
function nearest<T>(
  items: T[],
  place: (item: T) => number,
  target: number,
  toRange: (item: T) => CommentRange | null
): CommentRange[] {
  const distance = (item: T) => Math.abs(place(item) - target)
  const ordered =
    items.length > maxCandidates
      ? [...items].sort((a, b) => distance(a) - distance(b))
      : items
  const ranges: CommentRange[] = []
  for (const item of ordered) {
    const range = toRange(item)
    if (!range) continue
    ranges.push(range)
    if (ranges.length >= maxCandidates) break
  }
  return ranges
}

/// The ranges of `doc` between `from` and `to` that have the content of
/// `anchor`.
function candidates(
  doc: Node,
  anchor: CommentAnchor,
  from: number,
  to: number
): CommentRange[] {
  const { exact } = anchor.quote
  const valid = (range: CommentRange | null) =>
    range && matches(doc, anchor, range) ? range : null

  if (anchor.type === 'node') {
    const nodes: CommentRange[] = []
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name === anchor.node)
        nodes.push({ from: pos, to: pos + node.nodeSize })
      return true
    })
    return nearest(nodes, (range) => range.from, anchor.from, valid)
  }

  const index = textIndex(doc, from, to)
  const starts: number[] = []
  for (
    let start = index.text.indexOf(exact);
    start >= 0;
    start = index.text.indexOf(exact, start + 1)
  )
    starts.push(start)

  // The text of the index has a line break between two blocks, which is
  // not content of the document. Thus a match in the text is not always
  // a range with the text of the anchor.
  return nearest(
    starts,
    (offset) => offset,
    offsetOf(index, anchor.from),
    (start) => {
      const range = valid(rangeOf(index, start, start + exact.length))
      return range && sameEdges(doc, anchor, range) ? range : null
    }
  )
}

const wordChar = /[\p{L}\p{N}_]/u

/// Whether `range` starts and ends at the edge of a word when the text
/// of `anchor` did. Without it, a thread on the word `the` goes to the
/// letters `the` in `other`.
function sameEdges(
  doc: Node,
  { quote }: CommentAnchor,
  range: CommentRange
): boolean {
  const { exact, prefix, suffix } = quote
  const inWord = (inside: string, outside: string) =>
    wordChar.test(inside) && wordChar.test(outside)
  // An anchor with no text before or after it was at the start or at
  // the end of the document, which is the edge of a word.
  const startsWord = !prefix || !inWord(exact[0]!, prefix.slice(-1))
  const endsWord = !suffix || !inWord(exact.slice(-1), suffix[0]!)
  const before = textBefore(doc, range.from).slice(-1)
  const after = textAfter(doc, range.to)[0] ?? ''
  return (
    !(startsWord && inWord(exact[0]!, before)) &&
    !(endsWord && inWord(exact.slice(-1), after))
  )
}

/// The text before and after a range that is in the same block: the
/// text before it from the last line break, and the text after it to
/// the first line break. A block keeps this text when it moves.
function blockContext(prefix: string, suffix: string) {
  const start = prefix.lastIndexOf('\n') + 1
  const end = suffix.indexOf('\n')
  return {
    prefix: prefix.slice(start),
    suffix: end < 0 ? suffix : suffix.slice(0, end),
  }
}

/// Whether `range` of `doc` has the text around it that `anchor` has: at
/// least half of the characters before and after it in its block are the
/// same. An anchor with no such text has no condition.
///
/// Use it where the positions of the anchor do not help, so only the
/// text tells if a place is the place of the thread. Without it, a
/// thread on `the` goes to each `the` of the document.
function hasContext(
  doc: Node,
  anchor: CommentAnchor,
  range: CommentRange
): boolean {
  const wanted = blockContext(anchor.quote.prefix, anchor.quote.suffix)
  const found = blockContext(
    textBefore(doc, range.from),
    textAfter(doc, range.to)
  )
  const needed = Math.ceil((wanted.prefix.length + wanted.suffix.length) / 2)
  const same =
    sharedEnd(found.prefix, wanted.prefix) +
    sharedStart(found.suffix, wanted.suffix)
  return same >= needed
}

/// The options of `resolveAnchor`.
export interface ResolveAnchorOptions {
  /// Search only between these positions. The default is the full
  /// document.
  within?: CommentRange
  /// `true` to accept only a place with the text around it that the
  /// anchor has. See `hasContext`. The default is `false`.
  context?: boolean
}

/// Find the range of `anchor` in `doc`. Returns `null` when `doc` does
/// not have the content of the anchor.
///
/// 1. When the positions of the anchor have its content, they are the
///    range.
/// 2. Else the function searches the content in the document. When the
///    content occurs more than one time, the range is the place with the
///    most equal text before and after it, and of these the nearest to
///    the positions of the anchor.
export function resolveAnchor(
  doc: Node,
  anchor: CommentAnchor,
  { within, context = false }: ResolveAnchorOptions = {}
): CommentRange | null {
  const { quote } = anchor
  if (!quote.exact) return null
  const own = { from: anchor.from, to: anchor.to }
  if (matches(doc, anchor, own)) return own

  const size = doc.content.size
  const from = Math.max(0, within?.from ?? 0)
  const to = Math.min(size, within?.to ?? size)
  if (from >= to) return null

  let best: CommentRange | null = null
  let bestScore = -1
  let bestDistance = Infinity
  for (const range of candidates(doc, anchor, from, to)) {
    if (context && !hasContext(doc, anchor, range)) continue
    const score =
      sharedEnd(textBefore(doc, range.from), quote.prefix) +
      sharedStart(textAfter(doc, range.to), quote.suffix)
    const distance = Math.abs(range.from - anchor.from)
    if (score > bestScore || (score === bestScore && distance < bestDistance)) {
      best = range
      bestScore = score
      bestDistance = distance
    }
  }
  return best
}

/// Whether two values of a range codec are the same JSON value.
function sameStable(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined
): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/// Whether two anchors have the same values.
export function sameAnchor(a: CommentAnchor, b: CommentAnchor): boolean {
  return (
    a.type === b.type &&
    a.node === b.node &&
    a.from === b.from &&
    a.to === b.to &&
    a.quote.exact === b.quote.exact &&
    a.quote.prefix === b.quote.prefix &&
    a.quote.suffix === b.quote.suffix &&
    sameStable(a.stable, b.stable)
  )
}

/// Get the text of `doc` from `from` to `to`, as the quote of an anchor
/// has it: a line break is between two blocks, and the character U+FFFC
/// is in the place of each node with no text. See `CommentQuote`.
export function getCommentText(doc: Node, from: number, to: number): string {
  return textIndex(doc, from, to).text
}

/// Find the ranges of `doc` between `from` and `to` that have the text
/// `text`, in document order. `text` is text as `getCommentText` gives
/// it. Use it to make the range of a thread from a text that a user or
/// a model gives. It returns at most 200 ranges.
export function findCommentText(
  doc: Node,
  from: number,
  to: number,
  text: string
): CommentRange[] {
  if (!text) return []
  const index = textIndex(doc, from, to)
  const found: CommentRange[] = []
  let start = index.text.indexOf(text)
  while (start >= 0 && found.length < maxCandidates) {
    const range = rangeOf(index, start, start + text.length)
    // A match can have a line break between two blocks in it, which is
    // not content of the document.
    if (range && textIndex(doc, range.from, range.to).text === text)
      found.push(range)
    start = index.text.indexOf(text, start + 1)
  }
  return found
}
