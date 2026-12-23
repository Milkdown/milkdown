import type { Info, Matter } from 'micromark-extension-frontmatter'
import type { Options } from 'remark-frontmatter'

import { toMatters } from 'micromark-extension-frontmatter'

import type { FrontmatterIssue } from '../issues'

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

/// The issues of `value` for the matter with the type `type`, in the
/// order of the text. `null` means that the options do not give back
/// the type: no matter has the type, the parser cannot read a fence of
/// the matter, or a matter before it in the options has the same opening
/// fence with another type or another closing fence. The serializer then
/// cannot write the value as a frontmatter that the parser reads again.
/// When two matters have the type, the serializer writes the last of
/// them.
///
/// The serializer writes the opening fence, a line ending, `value`, a
/// line ending, and the closing fence. For an empty `value` it writes
/// the opening fence, one line ending, and the closing fence. It does
/// not escape the text. The check follows
/// `micromark-extension-frontmatter` and `mdast-util-frontmatter`.
export function issuesOf(
  matters: Matter[],
  type: string,
  value: string
): FrontmatterIssue[] | null {
  const fences = fencesOf(matters, type)
  if (!fences) return null

  const issues: FrontmatterIssue[] = []
  const { close } = fences
  // An empty text has no line.
  if (value) {
    let start = 0
    let line = 0
    const check = (end: number) => {
      if (isFence(value.slice(start, end), close))
        issues.push({ kind: 'fence', line, from: start, to: end })
    }
    for (let i = 0; i < value.length; i++) {
      const code = value[i]
      if (code !== '\n' && code !== '\r') continue
      check(i)
      // A CRLF is one line ending.
      if (code === '\r' && value[i + 1] === '\n') i++
      start = i + 1
      line++
    }
    check(value.length)
  }
  for (let i = value.indexOf('\0'); i >= 0; i = value.indexOf('\0', i + 1))
    issues.push({ kind: 'nul', from: i, to: i + 1 })
  if (value.endsWith('\r'))
    issues.push({ kind: 'cr', from: value.length - 1, to: value.length })
  return issues.sort((a, b) => a.from - b.from)
}

/// Whether the serializer and the parser give back a frontmatter of the
/// matter with the type `type` and the text `value`: the options give
/// back the type, and `issuesOf` finds no issue.
export function roundTrips(
  matters: Matter[],
  type: string,
  value: string
): boolean {
  return issuesOf(matters, type, value)?.length === 0
}
