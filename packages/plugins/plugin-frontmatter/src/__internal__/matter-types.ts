import type { Info, Matter } from 'micromark-extension-frontmatter'
import type { Options } from 'remark-frontmatter'

import { toMatters } from 'micromark-extension-frontmatter'

/// The mdast types of the matters that `options` give, such as `yaml`
/// and `toml`. `remark-frontmatter` reads its options with the same
/// function.
export function matterTypesOf(options: Options): Set<string> {
  return new Set(toMatters(options).map((matter) => matter.type))
}

/// The matters that `options` give, in the order of the options.
export function mattersOf(options: Options): Matter[] {
  return toMatters(options)
}

// The text of a fence, as `micromark-extension-frontmatter` makes it.
function fenceOf(matter: Matter, side: 'open' | 'close'): string {
  const pick = (info: Info | string) =>
    typeof info === 'string' ? info : info[side]
  return matter.marker
    ? pick(matter.marker).repeat(3)
    : pick(matter.fence as Info | string)
}

/// The text of the opening fence of `matter`, such as `---` for YAML.
export function openingFenceOf(matter: Matter): string {
  return fenceOf(matter, 'open')
}

const LINE_ENDING = /\r\n|\r|\n/
const SPACES = /^[ \t]*$/
// The parser cannot match these characters in a fence. It changes a
// tab and a U+0000 to other codes, and a line ending ends the line.
const NEVER_IN_FENCE = /[\t\r\n\0]/
// The parser does not start a frontmatter with a space or with a byte
// order mark.
const NEVER_AT_START = /^[ \uFEFF]/

// Whether the parser can read `fence`.
const canRead = (fence: string) => !!fence && !NEVER_IN_FENCE.test(fence)

// Whether the parser can read `fence` as an opening fence.
const canOpen = (fence: string) => canRead(fence) && !NEVER_AT_START.test(fence)

// Whether the parser reads `line` as `fence`, with only spaces or tabs
// after it.
function isFence(line: string, fence: string) {
  if (!canRead(fence)) return false
  return line.startsWith(fence) && SPACES.test(line.slice(fence.length))
}

// The fences that the serializer writes for the type `type`, when the
// parser reads them as that type again. `null` means that the type has
// no matter, or that the parser does not give the type back:
//
// - The serializer takes the last matter with the type. The parser
//   cannot read a fence of it, such as a fence with a tab.
// - The parser takes the first matter that reads the opening fence. An
//   opening fence can have spaces or tabs after it, so `---` also reads
//   `--- `. That matter has another type or another closing fence, so
//   it can take the text.
function fencesOf(matters: Matter[], type: string) {
  let written: Matter | undefined
  for (const matter of matters) if (matter.type === type) written = matter
  if (!written) return null

  const open = fenceOf(written, 'open')
  const close = fenceOf(written, 'close')
  if (!canOpen(open) || !canRead(close)) return null

  const read = matters.find((matter) => isFence(open, fenceOf(matter, 'open')))
  if (read?.type !== type || fenceOf(read, 'close') !== close) return null
  return { open, close }
}

/// Whether the serializer and the parser give back a frontmatter of the
/// matter with the type `type` and the text `value`.
///
/// The serializer writes the opening fence, a line ending, `value`, a
/// line ending, and the closing fence. For an empty `value` it writes
/// the opening fence, one line ending, and the closing fence. It does
/// not escape the text. So the text does not come back in these cases:
///
/// - The options do not give back the type. No matter has the type, the
///   parser cannot read a fence of the matter, or a matter before it in
///   the options has the same opening fence with another type or another
///   closing fence. When two matters have the type, the serializer writes
///   the last of them.
/// - A line of `value` is the closing fence, with only spaces or tabs
///   after it. The parser closes the frontmatter at that line.
/// - `value` ends with a CR. The CR and the line ending after it are one
///   CRLF, and the parser removes the last line ending.
/// - `value` has a U+0000. The parser changes it to U+FFFD.
///
/// The check follows `micromark-extension-frontmatter` and
/// `mdast-util-frontmatter`.
export function roundTrips(
  matters: Matter[],
  type: string,
  value: string
): boolean {
  const fences = fencesOf(matters, type)
  if (!fences) return false
  if (value.endsWith('\r') || value.includes('\0')) return false

  const lines = value ? value.split(LINE_ENDING) : []
  return !lines.some((line) => isFence(line, fences.close))
}
