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
  /// Whether the line starts with white space.
  indented: boolean
}

function linesOf(text: string): Line[] {
  const lines: Line[] = []
  const pattern = /\r\n|\r|\n/g
  let from = 0
  for (;;) {
    const match = pattern.exec(text)
    const to = match ? match.index : text.length
    const line = text.slice(from, to)
    lines.push({
      from,
      to,
      blank: line.trim() === '',
      indented: /^[ \t]/.test(line),
    })
    if (!match) break
    from = match.index + match[0].length
  }
  return lines
}

interface ParseError {
  reason: string
  /// What kind of error it is, and which package raised it, as the error
  /// says. A host can tell errors apart by these.
  ruleId?: string
  source?: string
  /// The line the error is about, counted from 1. `null` when the error
  /// does not say.
  line: number | null
}

const POSITION_IN_REASON = /\s*\((\d+):\d+-\d+:\d+\)/g

// Only an error that the parser raised about the text is recovered from.
// Any other error is a bug, and it must stay visible.
function parseErrorOf(error: unknown): ParseError | null {
  if (typeof error !== 'object' || error === null) return null
  const { reason, place, ruleId, source } = error as {
    reason?: unknown
    place?: unknown
    ruleId?: unknown
    source?: unknown
  }
  if (typeof reason !== 'string') return null
  const kind = {
    ...(typeof ruleId === 'string' ? { ruleId } : null),
    ...(typeof source === 'string' ? { source } : null),
  }

  const point =
    place && typeof place === 'object' && 'start' in place
      ? (place as Position).start
      : (place as Point | undefined)
  if (typeof point?.line === 'number')
    return { reason, line: point.line, ...kind }

  // A tag that is still open at the end of the text has no place. The
  // message says where the tag is.
  const match = new RegExp(POSITION_IN_REASON.source).exec(reason)
  return { reason, line: match ? Number(match[1]) : null, ...kind }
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

// A run of lines of the text, and the nodes it was read as.
interface Part {
  /// The lines that were parsed, with `to` not included. An `mdxInvalid`
  /// node was not parsed and has none.
  lines?: { from: number; to: number }
  nodes: RecoverNode[]
}

const DEFINITION = 'definition'

// The start of a block that takes the indented text below it as its
// content: an item of a list, or the definition of a footnote.
const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|^[ \t]*\[\^[^\]]+\]:/

function definitionsOf(nodes: RecoverNode[], found: RecoverNode[] = []) {
  for (const node of nodes) {
    if (node.type === DEFINITION) found.push(node)
    else if (node.children) definitionsOf(node.children, found)
  }
  return found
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
  #invalid(
    from: number,
    to: number,
    reason: string,
    { ruleId, source }: ParseError
  ): RecoverNode {
    const first = this.#lines[from]!
    const last = this.#lines[to - 1]!
    return {
      type: MDX_INVALID,
      value: this.#text.slice(first.from, last.to),
      message: reason,
      ...(ruleId == null ? null : { ruleId }),
      ...(source == null ? null : { source }),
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

  // Whether a line from `from` to `to` starts an item.
  #hasItem(from: number, to: number) {
    for (let index = from; index < to; index++) {
      const { from: start, to: end } = this.#lines[index]!
      if (ITEM.test(this.#text.slice(start, end))) return true
    }
    return false
  }

  // Parse the lines `from` to `to`, with `to` not included.
  #parts(from: number, to: number): Part[] {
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
      return this.#recover(from, to, parseError)
    }

    const children = tree.children ?? []
    if (from > 0) shift(children, from, start)
    return [{ lines: { from, to }, nodes: children }]
  }

  // Split the lines `from` to `to`, which the parser threw `error` on.
  #recover(from: number, to: number, error: ParseError): Part[] {
    // The message names a tag with its place in the text that was parsed.
    // That place is gone with the next edit above it, and a node that says
    // another line is another node to everything that compares documents.
    const reason = error.reason.replace(POSITION_IN_REASON, '')

    // The line of the error is counted from the first line that was
    // parsed.
    const origin = from
    while (from < to - 1 && this.#lines[from]!.blank) from++
    while (to - 1 > from && this.#lines[to - 1]!.blank) to--

    this.#attempts--
    if (this.#attempts < 0 || error.line == null)
      return [{ nodes: [this.#invalid(from, to, reason, error)] }]

    // The error is about one line. Take the lines around it up to the
    // next blank line on each side: that is the smallest piece of text
    // that reads as a block of its own.
    let at = Math.min(Math.max(origin + error.line - 1, from), to - 1)
    while (at > from && this.#lines[at]!.blank) at--
    while (at < to - 1 && this.#lines[at]!.blank) at++
    let first = at
    while (first > from && !this.#lines[first - 1]!.blank) first--
    let last = at + 1
    while (last < to && !this.#lines[last]!.blank) last++

    // Text that is indented after a blank line can belong to an item
    // above it, as the second paragraph of a list item does. On its own
    // it would be read as a block of the document. So such text is not
    // cut off from the item. With no item above it, it is a block of the
    // document already.
    let top = first
    while (top > from && this.#lines[top]!.indented) {
      top--
      while (top > from && this.#lines[top]!.blank) top--
      while (top > from && !this.#lines[top - 1]!.blank) top--
    }
    if (this.#hasItem(top, first)) first = top
    // Asked once: more lines below do not take the item away.
    const below = this.#hasItem(first, last)
    while (below) {
      let next = last
      while (next < to && this.#lines[next]!.blank) next++
      if (next >= to || !this.#lines[next]!.indented) break
      last = next + 1
      while (last < to && !this.#lines[last]!.blank) last++
    }

    return [
      ...this.#parts(from, first),
      { nodes: [this.#invalid(first, last, reason, error)] },
      ...this.#parts(last, to),
    ]
  }

  // Parse the lines of a part again, with the text of `definitions`
  // after them. `null` when that does not read as the lines and then the
  // definitions.
  #parseWith(
    { from, to }: { from: number; to: number },
    definitions: string[]
  ): RecoverNode[] | null {
    const start = this.#lines[from]!.from
    const own = this.#text.slice(start, this.#lines[to - 1]!.to)
    let tree: RecoverNode
    try {
      tree = this.#parse(`${own}\n\n${definitions.join('\n\n')}`)
    } catch (error) {
      if (!parseErrorOf(error)) throw error
      return null
    }

    const children = tree.children ?? []
    const kept = children.filter((node) => {
      const end = node.position?.end.offset
      return end != null && end <= own.length
    })
    const added = children.slice(kept.length)
    if (
      added.length !== definitions.length ||
      added.some((node) => node.type !== DEFINITION)
    )
      return null

    if (from > 0) shift(kept, from, start)
    return kept
  }

  // A reference such as `[text][id]` is a link only when the text that
  // is parsed has the definition of `id`. The parts were parsed each on
  // its own, so give every part the definitions of the other parts.
  #shareDefinitions(parts: Part[]) {
    const sources = parts.map(({ lines, nodes }) =>
      lines
        ? definitionsOf(nodes).flatMap(({ position }) => {
            const { start, end } = position ?? {}
            return start?.offset != null && end?.offset != null
              ? [this.#text.slice(start.offset, end.offset)]
              : []
          })
        : []
    )
    if (sources.every((source) => source.length === 0)) return

    parts.forEach((part, index) => {
      if (!part.lines) return
      const others = sources.flatMap((source, at) =>
        at === index ? [] : source
      )
      if (others.length === 0) return
      part.nodes = this.#parseWith(part.lines, others) ?? part.nodes
    })
  }

  // The nodes of the whole text, which the parser threw `error` on.
  recover(error: ParseError): RecoverNode[] {
    const parts = this.#recover(0, this.#lines.length, error)
    this.#shareDefinitions(parts)
    return parts.flatMap((part) => part.nodes)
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
///
/// Text that is indented after a blank line stays with the item of a
/// list above it. A definition of a link counts for all of the text, also
/// for a reference in another piece.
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
    children: recovery.recover(parseError),
    position: { start: { line: 1, column: 1, offset: 0 }, end: recovery.end },
  }
}
