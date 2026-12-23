// The source of a YAML scalar in each style. Each function gives the
// source of one style, or `null` when the style cannot hold the value.
// A source is a candidate only. The writer reads the result again and
// keeps it only when it gives the value back.

/// The style of a scalar in the source, as the `yaml` package names it.
export type ScalarStyle =
  | 'PLAIN'
  | 'QUOTE_SINGLE'
  | 'QUOTE_DOUBLE'
  | 'BLOCK_LITERAL'
  | 'BLOCK_FOLDED'

// The characters that YAML does not allow raw in a scalar, apart from
// the tab and the line breaks. A double-quoted scalar escapes them.
const NOT_PRINTABLE =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u0084\u0086-\u009f\ufeff\ufffe\uffff]/

// The scalars that YAML 1.1 reads as another type than a string. The
// editor reads YAML 1.2, where most of them are strings. Jekyll and
// other tools still read YAML 1.1. So a string that matches one of them
// is written in quotes.
const YAML_11_TYPED: readonly RegExp[] = [
  // Booleans.
  /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/,
  // Null.
  /^(?:~|null|Null|NULL)$/,
  // Integers, also in base 2, 8, 16 and 60, and with `_`.
  /^[-+]?(?:0b[01_]+|0[0-7_]+|0|[1-9][0-9_]*|0x[0-9a-fA-F_]+|[1-9][0-9_]*(?::[0-5]?[0-9])+)$/,
  // Floats, also in base 60.
  /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*(?:[eE][-+]?[0-9]+)?$/,
  /^[-+]?[0-9][0-9_]*(?:[eE][-+]?[0-9]+)$/,
  /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
  /^[-+]?\.(?:inf|Inf|INF)$/,
  /^\.(?:nan|NaN|NAN)$/,
  // Timestamps.
  /^\d{4}-\d{1,2}-\d{1,2}(?:(?:[Tt]|[ \t]+)\d{1,2}:\d{2}:\d{2}(?:\.\d*)?(?:[ \t]*(?:Z|[-+]\d{1,2}(?::\d{2})?))?)?$/,
  // The merge key and the value key.
  /^(?:<<|=)$/,
]

/// Whether YAML 1.1 reads a plain scalar with this text as another type
/// than a string.
export function typedInYaml11(text: string): boolean {
  return YAML_11_TYPED.some((pattern) => pattern.test(text))
}

/// The plain source of a string. The text must be on one line, with no
/// space at its ends. Whether it reads back as the same string is for
/// the caller to check.
///
/// - A text that starts with `---` or `...` has no plain source. At the
///   start of a line, such as a key, it ends the frontmatter for some
///   tools.
/// - In a flow context (`flow`), a text with a `:` has no plain source.
///   YAML 1.1 readers, such as Psych, do not read it there.
export function plainSource(value: string, flow = false): string | null {
  if (value === '' || /[\r\n]/.test(value) || NOT_PRINTABLE.test(value))
    return null
  if (value.trim() !== value) return null
  if (/^(?:---|\.\.\.)/.test(value)) return null
  if (flow && value.includes(':')) return null
  if (typedInYaml11(value)) return null
  return value
}

/// The count of the lines of a text that start with `---` or `...`. Some
/// tools end the frontmatter at such a line.
export const countMarkerLines = (text: string) =>
  text.match(/^(?:---|\.\.\.)/gm)?.length ?? 0

/// The single-quoted source of a string. It cannot hold a line break or
/// a character that needs an escape.
export function singleQuotedSource(value: string): string | null {
  if (/[\r\n]/.test(value) || NOT_PRINTABLE.test(value)) return null
  return `'${value.replace(/'/g, "''")}'`
}

/// The double-quoted source of a string. It holds every string, on one
/// line. JSON gives the escapes. YAML reads them, and it also needs an
/// escape for the characters that JSON leaves raw.
export function doubleQuotedSource(value: string): string {
  return JSON.stringify(value).replace(
    new RegExp(NOT_PRINTABLE.source, 'g'),
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}

/// The header of a block scalar, as the source has it: the indicator,
/// the chomping, the indentation, and what comes after them on the line,
/// such as a comment.
export interface BlockHeader {
  indicator: '|' | '>'
  /// `-` strips the last line breaks, `+` keeps them, and `` clips them
  /// to one.
  chomping: '' | '-' | '+'
  /// The text after the indicators: spaces and a comment.
  rest: string
}

/// Read the header of a block scalar from its source.
export function readBlockHeader(source: string): BlockHeader | null {
  const match = /^([|>])(?:([-+])[1-9]|[1-9]?([-+])?)([^\r\n]*)/.exec(source)
  if (!match) return null
  return {
    indicator: match[1] as '|' | '>',
    chomping: (match[2] ?? match[3] ?? '') as BlockHeader['chomping'],
    rest: match[4] ?? '',
  }
}

/// The source of a string as a block scalar. `indent` is the indentation
/// of its lines, and `eol` the line break of the document. The source
/// does not end with a line break. The header keeps the `rest` of the
/// header that it replaces.
///
/// A folded scalar is used only for a value with no line break before
/// its end: folding a value with line breaks would need more than one
/// line for each break. Any other value takes a literal scalar.
export function blockSource(
  value: string,
  options: {
    indicator: '|' | '>'
    rest: string
    indent: string
    eol: string
  }
): string | null {
  if (value === '' || NOT_PRINTABLE.test(value) || value.includes('\r'))
    return null
  const chomping = value.endsWith('\n\n')
    ? '+'
    : value.endsWith('\n')
      ? ''
      : '-'
  // The last line break is the one of the last line. With `+`, the
  // other ones are empty lines.
  const body = chomping === '-' ? value : value.slice(0, -1)
  const lines = body.split('\n')
  // The indentation of a block scalar is the one of its first line that
  // is not empty. A line that starts with a space or a tab would change
  // it, and needs an indicator that this writer does not use.
  const first = lines.find((line) => line !== '')
  if (first === undefined || /^[ \t]/.test(first)) return null
  // A line with only spaces before the first line with text would be
  // read as indentation.
  for (const line of lines) {
    if (line === first) break
    if (line.trim() === '' && line !== '') return null
  }
  const indicator =
    options.indicator === '>' && !body.includes('\n') ? '>' : '|'
  const content = lines
    .map((line) => (line === '' ? '' : options.indent + line))
    .join(options.eol)
  return `${indicator}${chomping}${options.rest}${options.eol}${content}`
}
