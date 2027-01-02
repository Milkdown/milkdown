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

/// The text right before `pos`, at most `contextLength` characters.
function textBefore(doc: Node, pos: number): string {
  const { text } = textIndex(doc, Math.max(0, pos - contextSpan), pos)
  return text.slice(-contextLength)
}

/// The text right after `pos`, at most `contextLength` characters.
function textAfter(doc: Node, pos: number): string {
  const end = Math.min(doc.content.size, pos + contextSpan)
  return textIndex(doc, pos, end).text.slice(0, contextLength)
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

/// The ranges of `doc` that have the content of `anchor`.
function candidates(doc: Node, anchor: CommentAnchor): CommentRange[] {
  const from = 0
  const to = doc.content.size
  const found: CommentRange[] = []
  const { exact } = anchor.quote

  if (anchor.type === 'node') {
    doc.nodesBetween(from, to, (node, pos) => {
      if (found.length >= maxCandidates) return false
      const range = { from: pos, to: pos + node.nodeSize }
      if (node.type.name === anchor.node && matches(doc, anchor, range))
        found.push(range)
      return true
    })
    return found
  }

  const index = textIndex(doc, from, to)
  let start = index.text.indexOf(exact)
  while (start >= 0 && found.length < maxCandidates) {
    const range = rangeOf(index, start, start + exact.length)
    if (range) found.push(range)
    start = index.text.indexOf(exact, start + 1)
  }
  return found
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
  anchor: CommentAnchor
): CommentRange | null {
  const { quote } = anchor
  if (!quote.exact) return null
  const own = { from: anchor.from, to: anchor.to }
  if (matches(doc, anchor, own)) return own

  let best: CommentRange | null = null
  let bestScore = -1
  let bestDistance = Infinity
  for (const range of candidates(doc, anchor)) {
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

/// Whether two anchors have the same values.
export function sameAnchor(a: CommentAnchor, b: CommentAnchor): boolean {
  return (
    a.type === b.type &&
    a.node === b.node &&
    a.from === b.from &&
    a.to === b.to &&
    a.quote.exact === b.quote.exact &&
    a.quote.prefix === b.quote.prefix &&
    a.quote.suffix === b.quote.suffix
  )
}
