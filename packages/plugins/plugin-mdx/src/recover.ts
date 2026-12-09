interface Point {
  line: number
  column: number
  offset?: number
}

interface Position {
  start: Point
  end: Point
}

/// @internal
export interface RecoverNode {
  type: string
  position?: Position
  children?: RecoverNode[]
  [key: string]: unknown
}

/// @internal
/// The mdast type of a piece of text that could not be parsed.
export const MDX_INVALID = 'mdxInvalid'

interface Line {
  /// Where the line starts.
  from: number
  /// Where the text of the line ends, before the line ending.
  to: number
  blank: boolean
}

function linesOf(text: string): Line[] {
  const lines: Line[] = []
  const pattern = /\r\n|\r|\n/g
  let from = 0
  for (;;) {
    const match = pattern.exec(text)
    const to = match ? match.index : text.length
    lines.push({ from, to, blank: text.slice(from, to).trim() === '' })
    if (!match) break
    from = match.index + match[0].length
  }
  return lines
}

interface ParseError {
  reason: string
  /// The line the error is about, counted from 1. `null` when the error
  /// does not say.
  line: number | null
}

const POSITION_IN_REASON = /\s*\((\d+):\d+-\d+:\d+\)/g

// Only an error that the parser raised about the text is recovered from.
// Any other error is a bug, and it must stay visible.
function parseErrorOf(error: unknown): ParseError | null {
  if (typeof error !== 'object' || error === null) return null
  const { reason, place } = error as { reason?: unknown; place?: unknown }
  if (typeof reason !== 'string') return null

  const point =
    place && typeof place === 'object' && 'start' in place
      ? (place as Position).start
      : (place as Point | undefined)
  if (typeof point?.line === 'number') return { reason, line: point.line }

  // A tag that is still open at the end of the text has no place. The
  // message says where the tag is.
  const match = new RegExp(POSITION_IN_REASON.source).exec(reason)
  return { reason, line: match ? Number(match[1]) : null }
}

function shift(node: unknown, lines: number, offset: number) {
  if (typeof node !== 'object' || node === null) return
  if (Array.isArray(node)) {
    node.forEach((item) => shift(item, lines, offset))
    return
  }

  const { position, children, attributes, value } = node as RecoverNode
  if (position) {
    for (const point of [position.start, position.end]) {
      point.line += lines
      if (point.offset != null) point.offset += offset
    }
  }
  shift(children, lines, offset)
  // The attributes of a JSX element, and an expression that is the value
  // of one, have positions of their own.
  shift(attributes, lines, offset)
  shift(value, lines, offset)
}

class Recovery {
  readonly #text: string
  readonly #lines: Line[]
  readonly #parse: (text: string) => RecoverNode
  #attempts: number

  constructor(
    text: string,
    parse: (text: string) => RecoverNode,
    attempts: number
  ) {
    this.#text = text
    this.#lines = linesOf(text)
    this.#parse = parse
    this.#attempts = attempts
  }

  // The text of the lines `from` to `to`, as one node that keeps it.
  #invalid(from: number, to: number, reason: string): RecoverNode {
    const first = this.#lines[from]!
    const last = this.#lines[to - 1]!
    return {
      type: MDX_INVALID,
      value: this.#text.slice(first.from, last.to),
      message: reason,
      position: {
        start: { line: from + 1, column: 1, offset: first.from },
        end: {
          line: to,
          column: last.to - last.from + 1,
          offset: last.to,
        },
      },
    }
  }

  // Parse the lines `from` to `to`, with `to` not included.
  nodes(from: number, to: number): RecoverNode[] {
    while (from < to && this.#lines[from]!.blank) from++
    while (to > from && this.#lines[to - 1]!.blank) to--
    if (from >= to) return []

    const start = this.#lines[from]!.from
    const text = this.#text.slice(start, this.#lines[to - 1]!.to)
    let tree: RecoverNode
    try {
      tree = this.#parse(text)
    } catch (error) {
      const parseError = parseErrorOf(error)
      if (!parseError) throw error
      return this.recover(from, to, parseError)
    }

    const children = tree.children ?? []
    if (from > 0) shift(children, from, start)
    return children
  }

  // Split the lines `from` to `to`, which the parser threw `error` on.
  recover(from: number, to: number, error: ParseError): RecoverNode[] {
    // The message names a tag with its place in the text that was parsed.
    // That place is gone with the next edit above it, and a node that says
    // another line is another node to everything that compares documents.
    const reason = error.reason.replace(POSITION_IN_REASON, '')

    while (from < to - 1 && this.#lines[from]!.blank) from++
    while (to - 1 > from && this.#lines[to - 1]!.blank) to--

    this.#attempts--
    if (this.#attempts < 0 || error.line == null)
      return [this.#invalid(from, to, reason)]

    // The error is about one line. Take the lines around it up to the
    // next blank line on each side: that is the smallest piece of text
    // that reads as a block of its own.
    let at = Math.min(Math.max(from + error.line - 1, from), to - 1)
    while (at > from && this.#lines[at]!.blank) at--
    while (at < to - 1 && this.#lines[at]!.blank) at++
    let first = at
    while (first > from && !this.#lines[first - 1]!.blank) first--
    let last = at + 1
    while (last < to && !this.#lines[last]!.blank) last++

    return [
      ...this.nodes(from, first),
      this.#invalid(first, last, reason),
      ...this.nodes(last, to),
    ]
  }

  get lineCount() {
    return this.#lines.length
  }

  get end(): Point {
    const last = this.#lines.at(-1)!
    return {
      line: this.#lines.length,
      column: last.to - last.from + 1,
      offset: this.#text.length,
    }
  }
}

/// @internal
/// Parse `text`, and keep the pieces of it that the parser throws on as
/// `mdxInvalid` nodes with the text they have.
///
/// A piece is the lines around the error up to the next blank line on
/// each side. The text before it and the text after it are parsed again,
/// each on its own, so every failure takes at least one line out of what
/// is left to parse. After `attempts` failures, the text that still fails
/// stays as one node.
export function parseWithRecovery(
  text: string,
  parse: (text: string) => RecoverNode,
  attempts: number
): RecoverNode {
  let parseError: ParseError | null
  try {
    return parse(text)
  } catch (error) {
    parseError = parseErrorOf(error)
    if (!parseError) throw error
  }

  const recovery = new Recovery(text, parse, attempts)
  return {
    type: 'root',
    children: recovery.recover(0, recovery.lineCount, parseError),
    position: { start: { line: 1, column: 1, offset: 0 }, end: recovery.end },
  }
}
