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
