import type { FrontmatterOptions } from './remark'

import { issuesOf, mattersOf } from './__internal__/matter-types'

/// A part of the text of a frontmatter that does not come back the same
/// after the document is written and read again. `from` and `to` are
/// offsets in the text.
///
/// - `fence`: a line that is the closing fence of the format, with only
///   spaces or tabs after it, such as `---` for YAML. The parser closes
///   the frontmatter at that line, and the text after it goes into the
///   body. `line` is the index of the line, from 0. The lines are apart
///   at a CRLF, a CR or a LF. The range does not include the line ending.
/// - `cr`: the CR at the end of the text. The CR and the line ending
///   after it are one CRLF, and the parser removes the last line ending.
///   So the CR goes.
/// - `nul`: a U+0000. The parser changes it to U+FFFD.
export type FrontmatterIssue =
  | { kind: 'fence'; line: number; from: number; to: number }
  | { kind: 'cr'; from: number; to: number }
  | { kind: 'nul'; from: number; to: number }

/// Find the parts of a text of a frontmatter that do not come back the
/// same after the document is written and read again. `options` are the
/// options of `remarkFrontmatterPlugin`, and `format` is the type of the
/// matter, such as `yaml`. The issues are in the order of the text. An
/// empty list means that the text comes back the same.
///
/// ```typescript
/// const options = ctx.get(remarkFrontmatterPlugin.options.key)
/// findFrontmatterIssues(options, 'yaml', 'a: 1\n---\nb: 2')
/// // [{ kind: 'fence', line: 1, from: 5, to: 8 }]
/// ```
///
/// It gives `null` when the options do not give back the type `format`:
/// no matter has the type, the parser cannot read a fence of the matter,
/// or a matter before it in the options has the same opening fence.
/// The serializer then cannot write the text as a frontmatter.
///
/// `setFrontmatterCommand` does not write a text with an issue. The text
/// that the user types in the node is not checked: use this function to
/// tell the user. It does not change the text, because the syntax has no
/// escape.
export function findFrontmatterIssues(
  options: FrontmatterOptions,
  format: string,
  value: string
): FrontmatterIssue[] | null {
  return issuesOf(mattersOf(options), format, value)
}
