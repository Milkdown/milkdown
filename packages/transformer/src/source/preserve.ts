import type { SerializedSegments } from '../serializer/segments'
import type { DetachedSource, SourceBlock } from './source'

/// The options of `preserveSource`.
export interface PreserveSourceOptions {
  /// The markdown text that the document was loaded from.
  source: string
  /// Where each top-level block of the loaded document is in `source`.
  /// An entry is `null` for a block whose place in the text is not known.
  /// Such a block is always written by the serializer.
  blocks: readonly (SourceBlock | null)[]
  /// The pieces of `source` that have no node in the loaded document.
  detached: readonly DetachedSource[]
  /// The offset in `source` after its last block or detached piece. The
  /// blank text from there on ends the result.
  tail: number
  /// What the serializer writes for each block of the loaded document on
  /// its own: `SerializedSegments.keys` of that document.
  keys: readonly string[]
  /// What the serializer writes for the document as it is now.
  current: SerializedSegments
  /// Tell which block of the loaded document is the very same node as
  /// block `index` of the document as it is now, if any.
  sameBlock?: (index: number) => number | undefined
  /// Check a result before it is used. `reused` has one entry for each
  /// block of the document as it is now: the index of the block of the
  /// loaded document whose text was taken, or `null` for a block that was
  /// serialized. A check parses `markdown` and makes sure that each reused
  /// text still gives the node it gave in `source`. `rewritten` says that
  /// a serialized block got the line endings of the source: the check
  /// then also makes sure that the content of those blocks is the same.
  verify: (
    markdown: string,
    reused: readonly (number | null)[],
    rewritten: boolean
  ) => boolean
}

/// A part of the source, in the order of the text: a block or a detached
/// piece.
interface Item {
  /// Where the item is in the source. A block with no known place has
  /// none.
  from?: number
  to?: number
  /// The index of the block, for a block.
  block?: number
  /// The id of the piece, for a detached piece.
  id?: string
}

interface Piece {
  text: string
  /// The position in the items of the source, for text taken from it.
  item?: number
  /// The index of the block in the document as it is now.
  current?: number
  /// The index of the block of the loaded document, for a reused block.
  reused?: number
}

// A byte order mark and the blank lines at the start of a text.
const LEADING = /^\uFEFF?(?:[ \t]*(?:\r\n|\n|\r))*/
// `trimEnd` drops what `\s` matches. A `/\s*$/` scan would start over at
// every whitespace character of a run that does not reach the end.
const trailingBlank = (text: string) => text.slice(text.trimEnd().length)

/// Write the markdown of a document so that every block that still has
/// the content it was loaded with keeps the text it had in the source.
/// Only the blocks that changed are written by the serializer.
///
/// It returns `null` when it has nothing to keep, or when no result passes
/// `verify`. Use what the serializer wrote in that case.
///
/// A block keeps its text when it serializes to the same text as a block
/// of the loaded document. The blank lines between two blocks stay as
/// they were when both blocks are kept and they were next to each other.
///
/// A detached piece of the source stays where it is. It only goes when
/// blocks needed it and every one of them was written by the serializer,
/// because what the serializer writes needs nothing outside of the block.
export function preserveSource({
  source,
  blocks,
  detached,
  tail,
  keys,
  current,
  sameBlock,
  verify,
}: PreserveSourceOptions): string | null {
  if (blocks.length !== keys.length) return null

  // The items in the order of the text. A block with no known place still
  // has its place in that order.
  const items: Item[] = []
  const pieces = [...detached].sort((a, b) => a.from - b.from)
  let nextPiece = 0
  const addPiecesBefore = (offset: number) => {
    while (nextPiece < pieces.length && pieces[nextPiece]!.from < offset) {
      const { from, to, id } = pieces[nextPiece++]!
      items.push({ from, to, id })
    }
  }
  blocks.forEach((place, block) => {
    if (!place) {
      items.push({ block })
      return
    }
    addPiecesBefore(place.from)
    items.push({ from: place.from, to: place.to, block })
  })
  addPiecesBefore(Infinity)

  const itemOfBlock: number[] = []
  items.forEach((item, position) => {
    if (item.block != null) itemOfBlock[item.block] = position
  })
  const firstKnown = items.find((item) => item.from != null)
  if (!firstKnown) return null

  const eol = lineEndingOf(source, items, tail)
  // The serializer writes `\n`. Follow the line endings of the source.
  const fresh = (text: string) =>
    eol === '\n' ? text : text.replace(/\r?\n/g, eol)
  // Whether the result has line endings that the serializer did not
  // write. They can be inside literal content, such as a code block, so
  // a result with them is checked by what it reads back as.
  const converted = (text: string) => eol !== '\n' && text.includes('\n')

  // A block with no known place has its text somewhere between the
  // blocks around it. Nothing between those two blocks is kept, also not
  // around a detached piece that lies there: it can be the text of that
  // block. `loose` has the position of the item before each such gap.
  const loose = new Set<number>()
  let lastKnown = -1
  let sawUnknown = false
  const markLoose = (end: number) => {
    for (let at = Math.max(lastKnown, 0); at < end; at++) loose.add(at)
  }
  items.forEach((item, position) => {
    if (item.block == null) return
    if (item.from == null) {
      sawUnknown = true
      return
    }
    if (sawUnknown) markLoose(position)
    sawUnknown = false
    lastKnown = position
  })
  if (sawUnknown) markLoose(items.length)

  const everRequired = new Set(blocks.flatMap((place) => place?.requires ?? []))
  const count = current.texts.length

  const assemble = (reuse: readonly (number | null)[]) => {
    const required = new Set(
      reuse.flatMap((index) =>
        index == null ? [] : (blocks[index]?.requires ?? [])
      )
    )
    // Where each reused block of the source is in the document now.
    const placeOf = new Map<number, number>()
    reuse.forEach((index, block) => {
      if (index != null) placeOf.set(index, block)
    })

    const out: Piece[] = []
    const take = (position: number): Piece => {
      const { from, to } = items[position]!
      return { text: source.slice(from, to), item: position }
    }
    const write = (block: number) => {
      const index = reuse[block]
      out.push(
        index == null
          ? { text: fresh(current.texts[block]!), current: block }
          : { ...take(itemOfBlock[index]!), current: block, reused: index }
      )
    }

    // Walk the source and the document side by side. A reused block says
    // where the walk is in the document. A block of the source that is
    // not reused was changed or removed: when the next block of the
    // document is a new one, that is the block that took its place. This
    // keeps a detached piece between the blocks it was between.
    let next = 0
    items.forEach((item, position) => {
      if (item.id != null) {
        // The piece goes when only serialized blocks needed it.
        if (required.has(item.id) || !everRequired.has(item.id))
          out.push(take(position))
        return
      }

      const place = placeOf.get(item.block!)
      if (place == null) {
        if (next < count && reuse[next] == null) write(next++)
        return
      }
      // A block that moved up was written on the way to an earlier one.
      while (next <= place) write(next++)
    })
    while (next < count) write(next++)

    // Two pieces that were next to each other in the source keep what was
    // between them.
    const wereNeighbors = (left: Piece, right: Piece) =>
      left.item != null && right.item === left.item + 1 && !loose.has(left.item)
    const separate = (left: Piece, right: Piece) => {
      if (wereNeighbors(left, right))
        return source.slice(items[left.item!]!.to, items[right.item!]!.from)
      if (left.current != null && right.current === left.current + 1)
        return fresh(current.separators[left.current] ?? '\n\n')
      return eol + eol
    }

    // The text before the first item with a known place is blank, or it
    // belongs to a block with no known place. Only the blank part stays.
    let markdown = LEADING.exec(source.slice(0, firstKnown.from))![0]
    // A reused block is at a seam when a neighbor is not the one it had.
    const seams: number[] = []
    out.forEach((piece, at) => {
      const left = out[at - 1]
      const right = out[at + 1]
      if (left) markdown += separate(left, piece)
      markdown += piece.text
      if (
        piece.reused != null &&
        ((left && !wereNeighbors(left, piece)) ||
          (right && !wereNeighbors(piece, right)))
      )
        seams.push(piece.current!)
    })
    markdown += trailingBlank(source.slice(tail))

    const reused = out
      .filter((piece) => piece.current != null)
      .map((piece) => piece.reused ?? null)

    const rewritten = out.some(
      (piece) =>
        piece.reused == null &&
        piece.current != null &&
        converted(current.texts[piece.current]!)
    )
    return { markdown, reused, seams, rewritten }
  }

  let reuse = matchBlocks(blocks, keys, current.keys, sameBlock)
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!reuse.some((index) => index != null)) return null

    const { markdown, reused, seams, rewritten } = assemble(reuse)
    if (markdown === current.full || verify(markdown, reused, rewritten))
      return markdown

    // A reused text can read differently next to a new neighbor: two
    // lists with the same marker merge, an open code fence swallows what
    // follows. Serialize the blocks at the seams and try once more.
    if (seams.length === 0) return null
    reuse = reuse.map((index, block) => (seams.includes(block) ? null : index))
  }

  return null
}

/// Find the line ending that the source uses between its parts. A line
/// ending inside a part can be literal content, such as a line of a code
/// block, so it does not count. Only when the text between the parts has
/// no line ending, or no part has a known place next to another, the full
/// source counts. The line ending that occurs
/// more often wins, and `\n` wins a tie.
function lineEndingOf(source: string, items: readonly Item[], tail: number) {
  // A block with no known place can be in the text before, after or
  // between the other items, so only a gap next to known items counts.
  const gaps: string[] = []
  const first = items[0]
  const last = items[items.length - 1]
  if (first?.from != null) gaps.push(source.slice(0, first.from))
  if (last?.from != null) gaps.push(source.slice(tail))
  for (let at = 1; at < items.length; at++) {
    const left = items[at - 1]!
    const right = items[at]!
    if (left.to != null && right.from != null)
      gaps.push(source.slice(left.to, right.from))
  }

  const count = (texts: readonly string[]) => {
    let crlf = 0
    let lf = 0
    texts.forEach((text) => {
      for (
        let at = text.indexOf('\n');
        at !== -1;
        at = text.indexOf('\n', at + 1)
      ) {
        if (text[at - 1] === '\r') crlf++
        else lf++
      }
    })
    return { crlf, lf }
  }

  let { crlf, lf } = count(gaps)
  if (crlf + lf === 0) ({ crlf, lf } = count([source]))
  return crlf > lf ? '\r\n' : '\n'
}

/// Find for each block of the document as it is now a block of the loaded
/// document that serializes to the same text. Each loaded block is used
/// once. A loaded block with no known place has no text to give.
function matchBlocks(
  blocks: readonly (SourceBlock | null)[],
  keys: readonly string[],
  currentKeys: readonly string[],
  sameBlock?: (index: number) => number | undefined
): (number | null)[] {
  const reuse: (number | null)[] = currentKeys.map(() => null)
  const used = new Set<number>()

  // A block that was never touched is still the same node. Match those
  // first, so two blocks with the same text do not swap their sources.
  currentKeys.forEach((key, block) => {
    const index = sameBlock?.(block)
    if (index == null || !blocks[index] || used.has(index)) return
    if (keys[index] !== key) return
    reuse[block] = index
    used.add(index)
  })

  const byKey = new Map<string, number[]>()
  keys.forEach((key, index) => {
    if (used.has(index) || !blocks[index]) return
    byKey.set(key, [...(byKey.get(key) ?? []), index])
  })

  // Among the blocks with the same text, prefer the next one in the order
  // of the source. Blocks that keep their order keep what is between them.
  let last = -1
  currentKeys.forEach((key, block) => {
    const matched = reuse[block]
    if (matched != null) {
      last = matched
      return
    }

    const candidates = byKey.get(key)
    if (!candidates?.length) return

    const next = candidates.findIndex((index) => index > last)
    const [index] = candidates.splice(Math.max(next, 0), 1)
    reuse[block] = index!
    last = index!
  })

  return reuse
}
