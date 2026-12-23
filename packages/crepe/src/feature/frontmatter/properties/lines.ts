// The lines of the source of a frontmatter, and the lines that belong
// to a property of a block map.
//
// Each change that moves or removes whole properties uses these rules.
//
// The lines that belong to a property:
//
// - The lines of its key and its value, with the comments at their ends.
// - The comment lines directly above its key, with no blank line between
//   and no more indent than the key. A comment block that starts on the
//   first line of the text is not in this set: it belongs to the text.
// - The comment lines after its value with more indent than its key,
//   also after blank lines. They are in the value.
//
// A blank line belongs to no property. When a property goes, its lines
// go with one line break, and then:
//
// - When only blank lines follow it, the blank lines directly before it
//   go too. The text does not end with new blank lines.
// - When only blank lines are before it, the blank lines directly after
//   it go too. The text does not start with new blank lines.
// - When blank lines are on the two sides, the blank lines after it go.
//   One group of blank lines stays between its neighbours.
//
// When a property moves, its lines go as when it is removed, and they
// come back in one piece at the new place:
//
// - Moved down, they go directly after the lines of the property that
//   comes before the new place. Moved up, they go directly before the
//   lines of the property that comes after it. So the property joins the
//   group of the last property that it passes. The blank lines, and the
//   comments of no property, between two groups stay between them.
// - The first place is after what is before the first property, such as
//   a comment block on the first line. The last place is before the
//   comments and the blank lines at the end of the text.
// - A move adds no blank line. A blank line goes only by the rules of a
//   removal, but for the next rule.
//
// When a move or a removal would put comment lines that belong to a
// property directly after the comment block of the first line, with no
// blank line between, the change writes one line break between the
// block and those lines. This is the only blank line that a change adds.
// So the comments stay with their property. A text that does not start
// with a comment block has no such block: comments that come to its
// first line make the block, and belong to the text.
//
// A block scalar that keeps its line breaks (`|+`, `>+`) takes all the
// blank lines after it into its value. So with such a block:
//
// - A move that would put the block directly before blank lines puts it
//   on the other side of them: after them when it moves down.
// - A property that goes from directly after the block takes the blank
//   lines after it (see `removalRanges`). These blank lines are lost.
//
// A move and a move back give the text back, except when:
//
// - The property passed a group of blank lines, or comments of no
//   property, that was directly above it (moved up) or below it (moved
//   down). The move back puts it directly next to the property that it
//   passes last, on the other side of the group. A block that keeps its
//   line breaks can pass a group by the rule above.
// - The move wrote the line break after the comment block of the first
//   line. It stays.
// - In a text that does not start with a comment block, a comment block
//   comes to the first line: the comments above a property that moves to
//   the first place, or above a property that becomes the first one. The
//   block then belongs to the text.
// - A property took the blank lines after a block that keeps its line
//   breaks.
//
// These changes are not written, as they cannot keep the values:
//
// - A move that makes a block that keeps its line breaks the last value,
//   when the text ends with no line break (its value needs one), or when
//   blank lines follow the last property (they would join its value).
// - The removal of the last property, when a block that keeps its line
//   breaks is directly before it and blank lines end the text.

/// The start of the line at `pos`.
export const lineStart = (text: string, pos: number) =>
  pos <= 0 ? 0 : text.lastIndexOf('\n', pos - 1) + 1

/// The end of the line at `pos`, before its line break.
export function lineEnd(text: string, pos: number) {
  const index = text.indexOf('\n', pos)
  if (index < 0) return text.length
  return index > pos && text[index - 1] === '\r' ? index - 1 : index
}

/// The length of the line break at `pos`, or 0.
export const breakAt = (text: string, pos: number) =>
  text.startsWith('\r\n', pos) ? 2 : text[pos] === '\n' ? 1 : 0

/// The length of the line break that ends right before `pos`, or 0.
export const breakBefore = (text: string, pos: number) =>
  text[pos - 1] !== '\n' ? 0 : text[pos - 2] === '\r' ? 2 : 1

/// The text of the line that starts at `start`, without its line break.
export const lineAt = (text: string, start: number) =>
  text.slice(start, lineEnd(text, start))

/// Whether a line has only spaces.
export const isBlank = (line: string) => line.trim() === ''

const isComment = (line: string) => line.trimStart().startsWith('#')

const indentOf = (line: string) => /^[ \t]*/.exec(line)![0].length

/// The lines of a property in a block map.
export interface PropertyLines {
  /// The start of the first line that belongs to the property: a comment
  /// line above the key, or the line of the key.
  from: number
  /// The start of the line of the key.
  keyLine: number
  /// The end of the last line that belongs to the property, before its
  /// line break.
  to: number
}

/// Find the lines that belong to a property of a block map.
///
/// `key` is the start of the key, and `end` the end of the source of the
/// value. `floor` is the end of what belongs to the property before it,
/// or 0. It gives `null` when the key does not start its line.
export function propertyLines(
  text: string,
  key: number,
  end: number,
  floor: number
): PropertyLines | null {
  const keyLine = lineStart(text, key)
  if (!isBlank(text.slice(keyLine, key))) return null
  const column = key - keyLine

  // Each step goes to the start of the line before, which is less than
  // `from`, so the loop ends.
  let from = keyLine
  while (from > floor) {
    const start = lineStart(text, from - 1)
    if (start < floor) break
    const line = lineAt(text, start)
    if (isBlank(line) || !isComment(line) || indentOf(line) > column) break
    from = start
  }
  // A comment block on the first line of the text belongs to the text.
  if (from === 0) from = keyLine

  // A block scalar ends after the line break of its last line.
  let to = end
  if (to > key && text[to - 1] === '\n') to -= breakBefore(text, to)
  else to = lineEnd(text, to)

  // Comment lines more indented than the key are in the value, also
  // after blank lines. Each step goes past a line break, so the loop
  // ends.
  let pos = to
  for (;;) {
    const size = breakAt(text, pos)
    if (!size) break
    const start = pos + size
    const line = lineAt(text, start)
    pos = start + line.length
    if (isBlank(line)) continue
    if (!isComment(line) || indentOf(line) <= column) break
    to = pos
  }
  return { from, keyLine, to }
}

/// The end of the comment block on the first line of the text, after
/// the line break of its last line. It is `null` when the first line is
/// not a comment, or when the block ends the text.
export function headerEnd(text: string): number | null {
  let pos = 0
  for (;;) {
    const line = lineAt(text, pos)
    if (isBlank(line) || !isComment(line)) break
    const size = breakAt(text, pos + line.length)
    if (!size) return null
    pos += line.length + size
  }
  return pos === 0 ? null : pos
}

/// Whether the line at `pos` starts comment lines that belong to a
/// property: they come directly before a key, with no blank line between
/// and no more indent than the key.
export function ownedCommentAt(text: string, pos: number): boolean {
  let start = pos
  let indent = 0
  for (;;) {
    const line = lineAt(text, start)
    if (isBlank(line)) return false
    if (!isComment(line)) return start > pos && indentOf(line) >= indent
    indent = Math.max(indent, indentOf(line))
    const size = breakAt(text, start + line.length)
    if (!size) return false
    start += line.length + size
  }
}

/// The change of `[from, to)` to `insert`, with one line break more
/// before what it puts directly after the comment block on the first
/// line, when that is comments that belong to a property. The change
/// keeps those comments out of the block. See the rules at the top.
export function apartFromHeader(
  text: string,
  from: number,
  to: number,
  insert: string
): { from: number; to: number; insert: string } {
  const end = headerEnd(text)
  // The block is the same after the change: the change starts after it.
  if (end == null || from < end || isBlank(lineAt(text, end)))
    return { from, to, insert }
  const next = text.slice(0, from) + insert + text.slice(to)
  if (!ownedCommentAt(next, end)) return { from, to, insert }
  const eol = text.slice(end - breakBefore(text, end), end)
  return { from: end, to, insert: eol + text.slice(end, from) + insert }
}

// Without the one line break that `apartFromHeader` adds to `text` to
// give `next`, or `next` when it has no such line break.
function withoutHeaderBreak(text: string, next: string) {
  const end = headerEnd(text)
  if (end == null || isBlank(lineAt(text, end))) return next
  if (next.slice(0, end) !== text.slice(0, end)) return next
  const size = breakAt(next, end)
  if (!size) return next
  const without = next.slice(0, end) + next.slice(end + size)
  return ownedCommentAt(without, end) ? without : next
}

// The end of the blank lines that start at `pos`, after their last line
// break. A blank last line with no line break ends at the end of the
// text.
function blankLinesEnd(text: string, pos: number) {
  let end = pos
  while (end < text.length) {
    const line = lineAt(text, end)
    if (!isBlank(line)) break
    const size = breakAt(text, end + line.length)
    if (!size) return text.length
    end += line.length + size
  }
  return end
}

// The start of the blank lines that end at `pos`, not before `floor`.
function blankLinesStart(text: string, pos: number, floor: number) {
  let start = pos
  while (start > floor) {
    const prev = lineStart(text, start - 1)
    if (prev < floor || !isBlank(lineAt(text, prev))) break
    start = prev
  }
  return start
}

// The lines of a text, without their line breaks. A line break at the
// end of the text does not start a line.
function linesIn(text: string) {
  const lines = text.split(/\r?\n/)
  if (text.endsWith('\n')) lines.pop()
  return lines
}

const count = (text: string, pattern: RegExp) =>
  text.match(pattern)?.length ?? 0

/// Whether `next` is `text` with only the lines from `from` to `to`
/// moved, as a move of a property gives:
///
/// - The lines that are not blank are the ones of `text`, in the same
///   order, but for the moved lines, which are together at one place.
/// - No blank line is new.
/// - A text with only `\r\n` line breaks, or with none, has the same
///   kind of line breaks after the move.
/// - The text ends with a line break after the move when it did before.
///
/// The one line break that keeps the comments of a property apart from
/// the comment block on the first line is not a new blank line. `from`
/// is the start of a line, and `to` the end of a line.
export function movedOnly(
  text: string,
  result: string,
  from: number,
  to: number
): boolean {
  const next = withoutHeaderBreak(text, result)
  if (text.endsWith('\n') !== next.endsWith('\n')) return false
  const crlf = /\r\n/g
  const lf = /\n/g
  if (
    count(text, crlf) === count(text, lf) &&
    count(next, crlf) !== count(next, lf)
  )
    return false
  if (count(text, crlf) === 0 && count(next, crlf) > 0) return false

  const solid = (lines: string[]) => lines.filter((line) => !isBlank(line))
  const blanks = (lines: string[]) => lines.length - solid(lines).length
  if (blanks(linesIn(next)) > blanks(linesIn(text))) return false

  const moved = solid(linesIn(text.slice(from, to)))
  const rest = [
    ...solid(linesIn(text.slice(0, from))),
    ...solid(linesIn(text.slice(to))),
  ]
  const now = solid(linesIn(next))
  if (now.length !== rest.length + moved.length) return false
  // The block is at `at` when the lines before it are the first lines of
  // the rest, and the lines after it are its last lines. So `at` is not
  // after the first line that differs from the start, and the rest after
  // `at` is not longer than the lines that agree at the end.
  let head = 0
  while (head < rest.length && rest[head] === now[head]) head++
  let tail = 0
  while (
    tail < rest.length &&
    rest[rest.length - 1 - tail] === now[now.length - 1 - tail]
  )
    tail++
  for (let at = rest.length - tail; at <= head; at++) {
    if (moved.every((line, i) => line === now[at + i])) return true
  }
  return false
}

/// The ranges of the text that a property can take when it goes, in the
/// order to try them. The first one follows the rules at the top of this
/// file. The next ones also take the blank lines after the property: a
/// `|+` block before it keeps them in its value otherwise. `floor` is
/// where the property before it ends.
export function removalRanges(
  text: string,
  lines: PropertyLines,
  floor: number
): [number, number][] {
  const after = breakAt(text, lines.to)
  const end = lines.to + after
  const blankEnd = blankLinesEnd(text, end)
  const blankStart = blankLinesStart(text, lines.from, floor)
  const nothingAfter = blankEnd === text.length
  const nothingBefore = floor === 0 && isBlank(text.slice(0, lines.from))

  if (nothingAfter && nothingBefore) return [[0, text.length]]
  if (nothingAfter) {
    if (after) return [[blankStart, end]]
    // The line break before the property can be the end of the value
    // before it, such as a `|+` block. Then it stays.
    const before = breakBefore(text, blankStart)
    if (blankStart - before < floor) return [[blankStart, lines.to]]
    return [[blankStart - before, lines.to]]
  }
  const both = blankStart < lines.from && blankEnd > end
  if (nothingBefore || both) return [[lines.from, blankEnd]]
  const ranges: [number, number][] = [[lines.from, end]]
  if (blankEnd > end) ranges.push([lines.from, blankEnd])
  return ranges
}
