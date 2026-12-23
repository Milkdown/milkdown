import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type Pair,
  type Scalar,
  type YAMLSeq,
} from 'yaml'

import {
  apartFromHeader,
  breakAt,
  breakBefore,
  isBlank,
  lineEnd,
  lineStart,
  movedOnly,
  propertyLines,
  removalRanges,
} from './lines'
import {
  blockSource,
  countMarkerLines,
  doubleQuotedSource,
  plainSource,
  readBlockHeader,
  singleQuotedSource,
  type ScalarStyle,
} from './scalar'

// The model of the table of properties: it reads the YAML of a
// frontmatter into properties, and writes one change back into the
// text. A change sets a value, adds, removes or renames a property, or
// changes its type. The model has no DOM, and it keeps no state.
//
// A write changes only the source that the change is about. It does not
// print the document again: `Document.toString()` of the `yaml` package
// changes the spaces, the indentation, the line breaks and the styles of
// the whole document. So the writer finds the range of the source and
// puts a new source there. It then reads the result again and keeps it
// only when each property has the value that it must have.

/// The type of a property, as the table shows it. It comes from the
/// value only.
export type PropertyType =
  | 'text'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'datetime'
  | 'list'

/// An item of a list.
export interface ListItem {
  /// The text that the table shows. It is empty for a null item.
  text: string
  /// The type of the value of the item.
  kind: 'string' | 'number' | 'boolean' | 'null'
}

/// A property of the frontmatter: a key and its value.
export type Property =
  | {
      key: string
      type: 'text'
      /// The string, or `null` for an empty value, `~` or `null`.
      value: string | null
      /// The text that the field shows. A block scalar that keeps one
      /// line break at its end does not show it.
      text: string
      /// The value has line breaks, or it is a block scalar.
      multiline: boolean
    }
  | {
      key: string
      type: 'number'
      /// The number in decimal, with all its digits. A big integer is
      /// not rounded.
      value: string
    }
  | { key: string; type: 'checkbox'; value: boolean }
  /// A plain scalar `YYYY-MM-DD`.
  | { key: string; type: 'date'; value: string }
  /// A plain scalar `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`, also
  /// with a space for the `T`. The value always has the `T`, as a
  /// `datetime-local` input takes it.
  | { key: string; type: 'datetime'; value: string }
  | { key: string; type: 'list'; value: ListItem[] }

/// Why the table cannot show a frontmatter.
export type SourceReason =
  /// The YAML has an error.
  | 'syntax'
  /// A key is there more than once.
  | 'duplicate'
  /// The text has more than one document.
  | 'documents'
  /// The root is not a map.
  | 'root'
  /// A key is not a string, or it is an explicit `?` key.
  | 'key'
  /// A value is a map.
  | 'nested'
  /// A list has a map or a list in it.
  | 'sequence'
  | 'anchor'
  | 'alias'
  /// A node has an explicit tag, such as `!!str`.
  | 'tag'
  /// A value that the table cannot show: a number that is not finite,
  /// or an item of a list with a line break.
  | 'value'

/// What `readProperties` finds.
export type ReadResult =
  | { kind: 'properties'; properties: Property[] }
  | { kind: 'source'; reason: SourceReason }

/// A change of one property. A text control gives the text that it
/// shows. An empty number, date or datetime makes the value `null`.
export type PropertyEdit =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'number'; key: string; text: string }
  | { kind: 'checkbox'; key: string; checked: boolean }
  | { kind: 'date'; key: string; text: string }
  | { kind: 'datetime'; key: string; text: string }
  /// Set the text of an item of a list. An empty text removes it.
  /// With `from`, the edit is only for an item that still has that text.
  | { kind: 'item'; key: string; index: number; text: string; from?: string }
  | { kind: 'addItem'; key: string; text: string }
  | { kind: 'removeItem'; key: string; index: number }
  /// Add a property after the last one, with the empty value of its
  /// type: no value for a text, a number, a date and a datetime, `false`
  /// for a checkbox, and `[]` for a list.
  | { kind: 'addProperty'; key: string; type: PropertyType }
  /// Remove a property, with the lines that belong to it.
  | { kind: 'removeProperty'; key: string }
  /// Give a property the key `name`. Only the source of the key changes.
  | { kind: 'rename'; key: string; name: string }
  /// Change the type of a property. The value is converted when it can
  /// be. Else it is the empty value of the type.
  | { kind: 'changeType'; key: string; type: PropertyType }
  /// Move a property, with the lines that belong to it, so that it is
  /// at `index` in the order of the properties after the move.
  | { kind: 'move'; key: string; index: number }

/// Why a change is `invalid`, when it is not the input of a value field:
///
/// - `empty`: the key is empty.
/// - `exists`: a property has the key already.
/// - `long`: the key is too long. YAML does not allow a key of more than
///   1024 characters with no `?`.
/// - `flow`: a datetime cannot be in a flow map, such as `{a: 1}`. It
///   must be plain to be a datetime, and YAML 1.1 readers do not read a
///   plain `:` there.
/// - `comment`: a flow map has a comment between its pairs. A pair that
///   moves cannot take its comments with it.
export type InvalidReason = 'empty' | 'exists' | 'long' | 'flow' | 'comment'

/// What `writeProperty` does.
export type WriteResult =
  /// The new text. Only the characters from `from` to `to` of the old
  /// text changed.
  | { kind: 'write'; text: string; from: number; to: number }
  /// The value is the same already. Nothing is written.
  | { kind: 'unchanged' }
  /// The input does not fit the type, such as a number with letters.
  /// `reason` tells why, when it is not the input of a value field.
  | { kind: 'invalid'; reason?: InvalidReason }
  /// The property is not there anymore, or it has another type now. The
  /// text changed after the control was drawn.
  | { kind: 'stale' }
  /// No source gives back exactly the intended data with only the value
  /// changed. Nothing is written.
  | { kind: 'failed' }

// The options of the parser. The core schema of YAML 1.2 is what most
// tools read today. Integers are big integers, so that a long one keeps
// all its digits.
const OPTIONS = {
  keepSourceTokens: true,
  intAsBigInt: true,
  uniqueKeys: true,
  merge: false,
  prettyErrors: false,
  version: '1.2',
  schema: 'core',
} as const

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})([T ])(\d{2}):(\d{2})(?::(\d{2}))?$/
// The numbers of the core schema, in base 10.
const INT = /^[-+]?[0-9]+$/
const FLOAT = /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/
const BOOLEAN = /^(?:true|True|TRUE|false|False|FALSE)$/

type ValueNode = Scalar | YAMLSeq<Scalar>

// A property and what the writer needs to know of its source.
interface Entry {
  property: Property
  keyNode: Scalar
  /// The node of the value. It is `null` for a key with no value in a
  /// flow map, such as `b` in `{a: 1, b}`.
  node: ValueNode | null
  /// A text value does not show the line break at its end.
  newline: boolean
}

interface Parsed {
  text: string
  entries: Entry[]
  /// The root is a flow map: its values are in a flow context.
  flow: boolean
  /// The range of a flow map, from `{` to after `}`.
  range: [number, number] | null
  /// The column of the keys of a block map.
  column: number
  /// The quote that the values use the most.
  quote: Quote
  /// The quote that the keys use the most, else `quote`.
  keyQuote: Quote
  eol: string
  /// The indentation of a nested block.
  step: number
  /// The style of a new list: flow when the lists with items are more
  /// often flow than block.
  listStyle: 'flow' | 'block'
  /// The indentation of the `-` of a new block list from its key, and the
  /// spaces after the `-`.
  listIndent: number
  listGap: string
}

type Quote = 'QUOTE_SINGLE' | 'QUOTE_DOUBLE'

// A change of the text.
interface Splice {
  from: number
  to: number
  insert: string
}

function validDate(year: number, month: number, day: number) {
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function isDate(text: string) {
  const match = DATE.exec(text)
  return !!match && validDate(+match[1]!, +match[2]!, +match[3]!)
}

// The value of a datetime as `datetime-local` has it, or `null`.
function datetimeOf(text: string): string | null {
  const match = DATETIME.exec(text)
  if (!match) return null
  const [, year, month, day, , hour, minute, second] = match
  if (!validDate(+year!, +month!, +day!)) return null
  if (+hour! > 23 || +minute! > 59 || (second != null && +second > 59))
    return null
  return `${text.slice(0, 10)}T${text.slice(11)}`
}

function numberText(value: number | bigint): string | null {
  if (typeof value === 'bigint') return String(value)
  return Number.isFinite(value) ? String(value) : null
}

// The decimal text of a number that the user typed, as the reader gives
// it back, or `null` when it is not a number of the core schema.
function canonicalNumber(text: string): string | null {
  if (INT.test(text)) return String(BigInt(text))
  if (FLOAT.test(text)) return numberText(Number(text))
  return null
}

// The source of a number that the user typed: a form that YAML 1.1
// readers, such as Psych and js-yaml 3, also read as a number. An
// integer is in decimal, with no `+` and no leading zero. A float is in
// decimal when that is short, else it has a `.` and a signed exponent,
// as `1.0e+21`. There is always a digit before the `.`.
function numberSource(text: string): string | null {
  if (INT.test(text)) return String(BigInt(text))
  if (!FLOAT.test(text)) return null
  const number = Number(text)
  if (!Number.isFinite(number)) return null
  const source = String(number)
  const match = /^(-?\d+)(?:\.(\d+))?e([-+]\d+)$/.exec(source)
  if (!match) return source
  return `${match[1]}.${match[2] ?? '0'}e${match[3]}`
}

const isBlock = (node: Scalar) =>
  node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED'

// Whether the CST has an explicit key, such as `? a`.
function hasExplicitKey(token: unknown): boolean {
  if (!token || typeof token !== 'object') return false
  if ((token as { type?: unknown }).type === 'explicit-key-ind') return true
  return Object.values(token).some((value) =>
    Array.isArray(value)
      ? value.some(hasExplicitKey)
      : typeof value === 'object' && hasExplicitKey(value)
  )
}

// Whether the CST has a comment that starts in the range from `from`
// to `to`. A `#` in a scalar is not a comment token.
function hasComment(token: unknown, from: number, to: number): boolean {
  if (!token || typeof token !== 'object') return false
  const { type, offset } = token as { type?: unknown; offset?: unknown }
  if (type === 'comment' && typeof offset === 'number')
    return offset >= from && offset < to
  return Object.values(token).some((value) =>
    Array.isArray(value)
      ? value.some((item) => hasComment(item, from, to))
      : hasComment(value, from, to)
  )
}

// The reason why a node cannot be in the table, for the things that any
// node can have.
function markOf(node: unknown): SourceReason | null {
  if (isAlias(node)) return 'alias'
  if (isScalar(node) || isMap(node) || isSeq(node)) {
    if (node.anchor) return 'anchor'
    if (node.tag) return 'tag'
  }
  return null
}

function readScalar(
  key: string,
  node: Scalar,
  text: string
): { property: Property; newline: boolean } | SourceReason {
  const { value } = node
  if (!node.range) return 'value'
  if (value === null)
    return {
      property: { key, type: 'text', value: null, text: '', multiline: false },
      newline: false,
    }
  if (typeof value === 'boolean')
    return { property: { key, type: 'checkbox', value }, newline: false }
  if (typeof value === 'number' || typeof value === 'bigint') {
    const number = numberText(value)
    if (number == null) return 'value'
    return { property: { key, type: 'number', value: number }, newline: false }
  }
  if (typeof value !== 'string') return 'value'

  // Only a plain scalar is a date. A date in quotes is a text: the
  // writer quotes a text that looks like a date, so it stays a text.
  if (node.type === 'PLAIN') {
    if (isDate(value))
      return { property: { key, type: 'date', value }, newline: false }
    const datetime = datetimeOf(value)
    if (datetime)
      return {
        property: { key, type: 'datetime', value: datetime },
        newline: false,
      }
  }

  const block = isBlock(node)
  let shown = value
  if (block) {
    const header = readBlockHeader(text.slice(node.range[0], node.range[1]))
    if (header?.chomping === '' && value.endsWith('\n'))
      shown = value.slice(0, -1)
  }
  return {
    property: {
      key,
      type: 'text',
      value,
      text: shown,
      multiline: block || value.includes('\n'),
    },
    newline: shown !== value,
  }
}

function readList(key: string, seq: YAMLSeq): Property | SourceReason {
  const items: ListItem[] = []
  for (const item of seq.items) {
    const mark = markOf(item)
    if (mark) return mark
    if (!isScalar(item) || !item.range) return 'sequence'
    const { value } = item
    if (value === null) items.push({ text: '', kind: 'null' })
    else if (typeof value === 'boolean')
      items.push({ text: String(value), kind: 'boolean' })
    else if (typeof value === 'number' || typeof value === 'bigint') {
      const number = numberText(value)
      if (number == null) return 'value'
      items.push({ text: number, kind: 'number' })
    } else if (typeof value === 'string') {
      // An item is edited in a field of one line.
      if (value.includes('\n') || isBlock(item)) return 'value'
      items.push({ text: value, kind: 'string' })
    } else return 'value'
  }
  return { key, type: 'list', value: items }
}

// The quote that a count of quoted scalars gives, or `fallback` when
// there are none.
function quoteOf(count: Record<Quote, number>, fallback: Quote): Quote {
  if (count.QUOTE_SINGLE === 0 && count.QUOTE_DOUBLE === 0) return fallback
  return count.QUOTE_SINGLE > count.QUOTE_DOUBLE
    ? 'QUOTE_SINGLE'
    : 'QUOTE_DOUBLE'
}

function parse(text: string): Parsed | SourceReason {
  const doc = parseDocument(text, OPTIONS)
  if (doc.errors.length > 0) {
    const codes = doc.errors.map((error) => error.code)
    if (codes.includes('MULTIPLE_DOCS')) return 'documents'
    if (codes.every((code) => code === 'DUPLICATE_KEY')) return 'duplicate'
    return 'syntax'
  }

  const root = doc.contents
  const parsed: Parsed = {
    text,
    entries: [],
    flow: false,
    range: null,
    column: 0,
    quote: 'QUOTE_DOUBLE',
    keyQuote: 'QUOTE_DOUBLE',
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    step: 2,
    listStyle: 'block',
    listIndent: 2,
    listGap: ' ',
  }
  if (root == null) return parsed
  const rootMark = markOf(root)
  if (rootMark) return rootMark
  if (!isMap(root)) return 'root'
  if (hasExplicitKey(root.srcToken)) return 'key'
  parsed.flow = !!root.flow
  if (root.flow && root.range) parsed.range = [root.range[0], root.range[1]]

  const quotes = { QUOTE_SINGLE: 0, QUOTE_DOUBLE: 0 }
  const keyQuotes = { QUOTE_SINGLE: 0, QUOTE_DOUBLE: 0 }
  const count = (node: Scalar, counter = quotes) => {
    if (node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE')
      counter[node.type]++
  }
  const lists = { flow: 0, block: 0 }
  let listFound = false

  for (const pair of root.items as Pair[]) {
    const keyNode = pair.key
    const keyMark = markOf(keyNode)
    if (keyMark) return keyMark
    if (
      !isScalar(keyNode) ||
      typeof keyNode.value !== 'string' ||
      isBlock(keyNode) ||
      !keyNode.range
    )
      return 'key'
    const key = keyNode.value
    count(keyNode, keyQuotes)
    const keyColumn = keyNode.range[0] - lineStart(text, keyNode.range[0])
    if (parsed.entries.length === 0) parsed.column = keyColumn
    const node = pair.value
    const mark = markOf(node)
    if (mark) return mark

    if (node == null) {
      parsed.entries.push({
        property: {
          key,
          type: 'text',
          value: null,
          text: '',
          multiline: false,
        },
        keyNode,
        node: null,
        newline: false,
      })
    } else if (isScalar(node)) {
      const read = readScalar(key, node, text)
      if (typeof read === 'string') return read
      count(node)
      parsed.entries.push({ ...read, keyNode, node })
    } else if (isSeq(node)) {
      const property = readList(key, node)
      if (typeof property === 'string') return property
      const items = node.items as Scalar[]
      items.forEach((item) => count(item))
      if (items.length > 0) lists[node.flow ? 'flow' : 'block']++
      if (!node.flow && node.range) {
        const step = node.range[0] - lineStart(text, node.range[0]) - keyColumn
        if (step > 0) parsed.step = step
        if (!listFound && step >= 0) {
          listFound = true
          parsed.listIndent = step
          const first = items[0]
          const gap = first?.range
            ? text.slice(node.range[0] + 1, first.range[0])
            : ''
          if (/^ +$/.test(gap)) parsed.listGap = gap
        }
      }
      parsed.entries.push({
        property,
        keyNode,
        node: node as YAMLSeq<Scalar>,
        newline: false,
      })
    } else {
      return 'nested'
    }
  }
  parsed.quote = quoteOf(quotes, 'QUOTE_DOUBLE')
  parsed.keyQuote = quoteOf(keyQuotes, parsed.quote)
  if (lists.flow > lists.block) parsed.listStyle = 'flow'
  return parsed
}

/// Read the properties of the YAML of a frontmatter, or the reason why
/// the table cannot show it. An empty text, or a text of comments only,
/// has no properties.
export function readProperties(text: string): ReadResult {
  const parsed = parse(text)
  if (typeof parsed === 'string') return { kind: 'source', reason: parsed }
  return {
    kind: 'properties',
    properties: parsed.entries.map((entry) => entry.property),
  }
}

function sameItems(a: ListItem[], b: ListItem[]) {
  return (
    a.length === b.length &&
    a.every((item, i) => item.text === b[i]!.text && item.kind === b[i]!.kind)
  )
}

/// Whether two properties look the same in the table: the same key,
/// type and value. A text is compared by the text that its field shows,
/// and by whether it is empty (`null`) or not.
export function sameProperty(a: Property, b: Property): boolean {
  if (a.key !== b.key || a.type !== b.type) return false
  if (a.type === 'list') return sameItems(a.value, b.value as ListItem[])
  if (a.type === 'text') {
    const other = b as typeof a
    return (
      a.text === other.text && (a.value === null) === (other.value === null)
    )
  }
  return a.value === b.value
}

// Whether two properties have the same value, also the same string for a
// text whose field shows the same.
const sameValue = (a: Property, b: Property) =>
  sameProperty(a, b) && (a.type !== 'text' || a.value === b.value)

// Where a new source of a scalar goes.
interface Place {
  region: [number, number]
  splice: (source: string) => Splice
  style: ScalarStyle | null
  /// The line break at the end of the old source, which a block scalar
  /// has. A new source ends with it too.
  trailing: string
  /// The header of a block scalar, after its indicators.
  rest: string
  /// The comment of the header of a block scalar, with the spaces before
  /// it. A source that is not a block keeps it after itself.
  comment: string
  /// The indentation of the lines of a block scalar.
  indent: string
  /// The change that leaves the key with no value, such as `key:`, or
  /// `null` where there is no such change.
  empty: Splice | null
}

// The place of the value of an entry, or of an item of a list.
function placeOf(
  parsed: Parsed,
  node: Scalar | null,
  keyNode: Scalar | null
): Place | null {
  const { text } = parsed
  const base = {
    style: null,
    trailing: '',
    rest: '',
    comment: '',
    indent: '',
    empty: null,
  }
  if (node == null) {
    // A key with no value in a flow map.
    if (!keyNode?.range) return null
    const at = keyNode.range[1]
    return {
      ...base,
      region: [at, at],
      splice: (source) => ({ from: at, to: at, insert: `: ${source}` }),
    }
  }
  if (!node.range) return null
  const [from, to] = node.range
  const keyColumn = keyNode?.range
    ? keyNode.range[0] - lineStart(text, keyNode.range[0])
    : 0
  const indent = ' '.repeat(keyColumn + parsed.step)
  if (from === to) {
    // An empty value: the new source needs a space before it, and one
    // after it when a comment follows.
    const before = /[ \t]/.test(text[from - 1] ?? '') ? '' : ' '
    const after = text[from] === '#' ? ' ' : ''
    return {
      ...base,
      indent,
      region: [from, to],
      splice: (source) => ({ from, to, insert: before + source + after }),
    }
  }
  const source = text.slice(from, to)
  const style = node.type ?? 'PLAIN'
  const place: Place = {
    ...base,
    style,
    indent,
    region: [from, to],
    splice: (insert) => ({
      from,
      to,
      insert:
        insert + (/^[|>]/.test(insert) ? '' : place.comment) + place.trailing,
    }),
  }
  if (isBlock(node)) {
    place.trailing = /\r?\n$/.exec(source)?.[0] ?? ''
    place.rest = readBlockHeader(source)?.rest ?? ''
    if (place.rest.trim().startsWith('#')) place.comment = place.rest
    const line = source
      .split(/\r?\n/)
      .slice(1)
      .find((line) => line.trim() !== '')
    const current = line ? /^[ \t]*/.exec(line)![0] : ''
    if (current) place.indent = current
  }
  // The value of a key of a block map can go from the colon on. The
  // comment of a block header stays. A comment between the colon and the
  // value has no other place, so the value then stays after it.
  const colon = keyNode && !parsed.flow ? colonAfter(text, keyNode) : -1
  if (colon >= 0 && !text.slice(colon, from).includes('#'))
    place.empty = {
      from: colon,
      to: to - place.trailing.length,
      insert: isBlock(node) ? place.comment : '',
    }
  return place
}

// Where a string goes: `block` allows a block scalar, and `flow` is a
// flow context, such as an item of `[a, b]`. New quotes are `quote`.
interface StringContext {
  block: boolean
  flow: boolean
  quote?: Quote
}

// The sources of a string at a place, in the order to try them. A quote
// style stays when it can hold the string. A plain scalar becomes a
// quoted one when it would read as another type.
function stringSources(
  parsed: Parsed,
  place: Place,
  value: string,
  context: StringContext
): string[] {
  const { flow, quote = parsed.quote } = context
  const blockAllowed = context.block
  const other = quote === 'QUOTE_SINGLE' ? 'QUOTE_DOUBLE' : 'QUOTE_SINGLE'
  let styles: ScalarStyle[]
  switch (place.style) {
    case 'QUOTE_SINGLE':
      styles = ['QUOTE_SINGLE', 'QUOTE_DOUBLE']
      break
    case 'QUOTE_DOUBLE':
      styles = ['QUOTE_DOUBLE']
      break
    case 'BLOCK_LITERAL':
    case 'BLOCK_FOLDED':
      styles = [place.style, 'BLOCK_LITERAL', 'QUOTE_DOUBLE']
      break
    default:
      styles =
        value.includes('\n') && blockAllowed
          ? ['BLOCK_LITERAL', 'QUOTE_DOUBLE']
          : ['PLAIN', quote, other]
  }
  const sources = styles.map((style) => {
    switch (style) {
      case 'PLAIN':
        return plainSource(value, flow)
      case 'QUOTE_SINGLE':
        return singleQuotedSource(value)
      case 'QUOTE_DOUBLE':
        return doubleQuotedSource(value)
      default:
        if (!blockAllowed) return null
        return blockSource(value, {
          indicator: style === 'BLOCK_FOLDED' ? '>' : '|',
          rest: place.rest,
          indent: place.indent,
          eol: parsed.eol,
        })
    }
  })
  return [...new Set(sources.filter((source) => source != null))]
}

// A plan of an edit: the property that it must give, the changes to try
// in order, and the part of the text that they may change.
type Plan =
  | {
      kind: 'plan'
      intended: Property
      splices: Splice[]
      region: [number, number]
    }
  | { kind: 'unchanged' }
  | { kind: 'invalid'; reason?: InvalidReason }
  | { kind: 'stale' }

function planAt(
  place: Place | null,
  intended: Property,
  sources: string[]
): Plan {
  if (!place) return { kind: 'stale' }
  return {
    kind: 'plan',
    intended,
    splices: sources.map(place.splice),
    region: place.region,
  }
}

const nullText = (key: string): Property => ({
  key,
  type: 'text',
  value: null,
  text: '',
  multiline: false,
})

// The plan that makes a value empty: no value (`key:`) where the place
// allows it, else `null`.
function emptyPlan(place: Place | null, key: string): Plan {
  if (!place) return { kind: 'stale' }
  const { empty } = place
  const [start, end] = place.region
  return {
    kind: 'plan',
    intended: nullText(key),
    splices: [...(empty ? [empty] : []), place.splice('null')],
    region: empty
      ? [Math.min(start, empty.from), Math.max(end, empty.to)]
      : place.region,
  }
}

// The source of a boolean, in the case of the one that it replaces.
function booleanSource(old: string, value: boolean) {
  const source = String(value)
  if (old === old.toUpperCase()) return source.toUpperCase()
  if (old[0] === old[0]!.toUpperCase())
    return source[0]!.toUpperCase() + source.slice(1)
  return source
}

// An item of a list from the text of its field. A number and a boolean
// keep their type when the text is one. Any other text is a string.
function typedItem(
  text: string,
  kind: ListItem['kind']
): { item: ListItem; source: string } | null {
  const trimmed = text.trim()
  if (kind === 'number') {
    const number = canonicalNumber(trimmed)
    const source = numberSource(trimmed)
    if (number == null || source == null) return null
    return { item: { text: number, kind }, source }
  }
  if (kind === 'boolean' && BOOLEAN.test(trimmed))
    return { item: { text: trimmed.toLowerCase(), kind }, source: trimmed }
  return null
}

// A place with no source of its own to keep, such as the one of a new
// item or a new key.
const barePlace = (style: ScalarStyle | null = null): Place => ({
  style,
  trailing: '',
  rest: '',
  comment: '',
  indent: '',
  empty: null,
  region: [0, 0],
  splice: () => ({ from: 0, to: 0, insert: '' }),
})

// The range of the item `index` of a flow collection when it goes. The
// item goes with the separator after it. A comment in the separator
// stays: only the comma goes. The last item goes with the separator
// before it. A comment there is between the comma and the item, and the
// item cannot go: the range is `null`. The only item goes with the comma
// after it, because a collection cannot have only a comma.
function flowRemoval(
  text: string,
  items: [number, number][],
  index: number
): [number, number] | null {
  const [start, end] = items[index]!
  const next = items[index + 1]
  const prev = items[index - 1]
  if (next) {
    const separator = text.slice(end, next[0])
    return separator.includes('#')
      ? [start, end + separator.indexOf(',') + 1]
      : [start, next[0]]
  }
  if (!prev) {
    const comma = end + /^\s*/.exec(text.slice(end))![0].length
    return [start, text[comma] === ',' ? comma + 1 : end]
  }
  return text.slice(prev[1], start).includes('#') ? null : [prev[1], end]
}

// The change that puts a new source after the last item of a flow
// collection, with the separator of the items before it. In an empty
// collection, it is the only content. The spaces in an empty collection
// go, but the ones with a line break stay after the source, so that
// removing the source gives them back. A collection with only spaces
// and comments in it gives `null`.
function flowAppend(
  text: string,
  range: [number, number],
  items: [number, number][]
): ((source: string) => Splice) | null {
  const [open, close] = [range[0], range[1] - 1]
  const last = items.at(-1)
  if (!last) {
    const inside = text.slice(open + 1, close)
    if (!isBlank(inside)) return null
    const to = inside.includes('\n') ? open + 1 : close
    return (source) => ({ from: open + 1, to, insert: source })
  }
  let separator =
    items.length >= 2 ? text.slice(items.at(-2)![1], last[0]) : ', '
  if (!/^\s*,\s*$/.test(separator)) separator = ', '
  return (source) => ({
    from: last[1],
    to: last[1],
    insert: separator + source,
  })
}

// The position after the colon of a key in a block map, or -1.
function colonAfter(text: string, keyNode: Scalar) {
  let pos = keyNode.range![1]
  while (text[pos] === ' ' || text[pos] === '\t') pos++
  return text[pos] === ':' ? pos + 1 : -1
}

// The lines of a new block list after a key, for its item sources.
function blockItems(parsed: Parsed, entry: Entry, sources: string[]) {
  const column =
    entry.keyNode.range![0] - lineStart(parsed.text, entry.keyNode.range![0])
  const indent = ' '.repeat(column + parsed.listIndent)
  return sources
    .map((source) => `${parsed.eol}${indent}-${parsed.listGap}${source}`)
    .join('')
}

// The change that makes the empty flow list at `range` a block list, for
// the item sources that it gets. It is `null` when the new lists of the
// document are flow lists, or when the list is not alone on the line of
// its key: a comment after it stays a flow list.
function blockListAt(
  parsed: Parsed,
  entry: Entry,
  range: [number, number]
): ((sources: string[]) => Splice) | null {
  const { text } = parsed
  if (parsed.flow || parsed.listStyle !== 'block') return null
  const colon = colonAfter(text, entry.keyNode)
  if (colon < 0 || !isBlank(text.slice(colon, range[0]))) return null
  const end = lineEnd(text, range[1])
  if (!isBlank(text.slice(range[1], end))) return null
  return (sources) => ({
    from: colon,
    to: end,
    insert: blockItems(parsed, entry, sources),
  })
}

// The position of the `-` of an item of a block list, or -1.
function dashOf(text: string, item: Scalar) {
  let pos = item.range![0] - 1
  while (pos >= 0 && (text[pos] === ' ' || text[pos] === '\t')) pos--
  return text[pos] === '-' ? pos : -1
}

function planItem(
  parsed: Parsed,
  entry: Entry,
  seq: YAMLSeq<Scalar>,
  edit: Extract<PropertyEdit, { kind: 'item' | 'addItem' | 'removeItem' }>
): Plan {
  const { text } = parsed
  const property = entry.property as Extract<Property, { type: 'list' }>
  const items = seq.items
  const block = !seq.flow
  const intendedWith = (value: ListItem[]): Property => ({ ...property, value })

  // The sources of a new item: a number or a boolean as it is typed, or
  // a string.
  const sourcesOf = (
    value: string,
    kind: ListItem['kind'],
    place: Place
  ): { item: ListItem; sources: string[] } => {
    const typed = typedItem(value, kind)
    if (typed) return { item: typed.item, sources: [typed.source] }
    return {
      item: { text: value, kind: 'string' },
      sources: stringSources(parsed, place, value, {
        block: false,
        flow: !block,
      }),
    }
  }

  if (edit.kind === 'item' || edit.kind === 'removeItem') {
    const node = items[edit.index]
    if (!node) return { kind: 'stale' }
    if (
      edit.kind === 'item' &&
      edit.from !== undefined &&
      property.value[edit.index]!.text !== edit.from
    )
      return { kind: 'stale' }
    if (edit.kind === 'item' && edit.text !== '') {
      const place = placeOf(parsed, node, null)
      if (!place) return { kind: 'stale' }
      const { item, sources } = sourcesOf(
        edit.text,
        property.value[edit.index]!.kind,
        place
      )
      const value = property.value.slice()
      value[edit.index] = item
      return planAt(place, intendedWith(value), sources)
    }

    const value = property.value.filter((_, i) => i !== edit.index)
    const intended = intendedWith(value)
    if (!block) {
      const range = flowRemoval(
        text,
        items.map((item) => [item.range![0], item.range![1]]),
        edit.index
      )
      return {
        kind: 'plan',
        intended,
        splices: range ? [{ from: range[0], to: range[1], insert: '' }] : [],
        region: [seq.range![0], seq.range![1]],
      }
    }
    // A plan with no change fails, and writes nothing.
    const none: Plan = { kind: 'plan', intended, splices: [], region: [0, 0] }
    const dash = dashOf(text, node)
    if (dash < 0) return none
    const start = lineStart(text, dash)
    const end = lineEnd(text, node.range![1])
    if (items.length === 1) {
      // The last item goes: the list becomes `[]` after the colon. The
      // lines between the colon and the item, with comments only, stay.
      const colon = colonAfter(text, entry.keyNode)
      if (colon < 0) return none
      const between = text.slice(colon, start - breakBefore(text, start))
      const comments = between
        .split(/\r?\n/)
        .every((line) => line.trim() === '' || line.trim().startsWith('#'))
      if (!comments) return none
      return {
        kind: 'plan',
        intended,
        splices: [{ from: colon, to: end, insert: ` []${between}` }],
        region: [colon, end],
      }
    }
    const after = breakAt(text, end)
    const before = breakBefore(text, start)
    const splice = after
      ? { from: start, to: end + after, insert: '' }
      : { from: start - before, to: end, insert: '' }
    const first = lineStart(text, dashOf(text, items[0]!))
    return {
      kind: 'plan',
      intended,
      splices: [splice],
      region: [first - breakBefore(text, first), lineEnd(text, seq.range![1])],
    }
  }

  // Add an item at the end. It has the type of the other items when they
  // all have one type, and the text is of that type.
  if (edit.text === '') return { kind: 'unchanged' }
  const kinds = new Set(property.value.map((item) => item.kind))
  const kind = kinds.size === 1 ? [...kinds][0]! : 'string'
  const last = items.at(-1)
  // A new item has no style of its own to keep.
  const { item, sources } = sourcesOf(edit.text, kind, barePlace())
  const intended = intendedWith([...property.value, item])

  if (!block) {
    const range: [number, number] = [seq.range![0], seq.range![1]]
    if (text[range[0]] !== '[' || text[range[1] - 1] !== ']')
      return { kind: 'stale' }
    // The first item of an empty list makes a block list when the new
    // lists of the document are block lists.
    const toBlock = !last && blockListAt(parsed, entry, range)
    if (toBlock) {
      const { from, to } = toBlock([])
      return {
        kind: 'plan',
        intended,
        splices: sources.map((source) => toBlock([source])),
        region: [from, to],
      }
    }
    const splice = flowAppend(
      text,
      range,
      items.map((node) => [node.range![0], node.range![1]])
    )
    return {
      kind: 'plan',
      intended,
      splices: splice ? sources.map(splice) : [],
      region: range,
    }
  }

  // A block list has at least one item.
  if (!last) return { kind: 'stale' }
  const dash = dashOf(text, last)
  if (dash < 0) return { kind: 'plan', intended, splices: [], region: [0, 0] }
  const indent = text.slice(lineStart(text, dash), dash)
  let gap = text.slice(dash + 1, last.range![0])
  if (!/^[ \t]+$/.test(gap)) gap = ' '
  const end = lineEnd(text, last.range![1])
  const first = lineStart(text, dashOf(text, items[0]!))
  return {
    kind: 'plan',
    intended,
    splices: sources.map((source) => ({
      from: end,
      to: end,
      insert: `${parsed.eol}${indent}-${gap}${source}`,
    })),
    region: [first, end],
  }
}

// An edit of the value of a property.
type ValueEdit = Exclude<
  PropertyEdit,
  {
    kind: 'addProperty' | 'removeProperty' | 'rename' | 'changeType' | 'move'
  }
>

// `at` is the place of the new source when it is not the one of the
// value, such as the place of a list whose type changes.
function plan(parsed: Parsed, entry: Entry, edit: ValueEdit, at?: Place): Plan {
  const { property, keyNode } = entry
  const { key } = property
  const node = entry.node
  const scalar = node && isScalar(node) ? node : null
  const place = () =>
    at ?? (node == null || scalar ? placeOf(parsed, scalar, keyNode) : null)
  const nullPlan = () => emptyPlan(place(), key)

  // An edit of a field writes its own type. It writes over a value of
  // another type, such as `null`, or a value that changed elsewhere since
  // the field was drawn. It does not write over a list.
  const isNull = property.type === 'text' && property.value === null
  const isList = property.type === 'list' && !at
  switch (edit.kind) {
    case 'text': {
      if (isList) return { kind: 'stale' }
      // An empty field on an empty value is no change.
      if (edit.text === '' && isNull) return { kind: 'unchanged' }
      const target = place()
      if (!target) return { kind: 'stale' }
      // The value must show as the text. A block that clips its last
      // line break does not show it, so it needs one more line break.
      const text = edit.text
      const newline = property.type === 'text' && entry.newline
      const values =
        text === '' ? [''] : newline ? [`${text}\n`, text] : [text, `${text}\n`]
      const sources = values.flatMap((value) =>
        stringSources(parsed, target, value, {
          block: !parsed.flow,
          flow: parsed.flow,
        })
      )
      return planAt(
        target,
        { key, type: 'text', value: text, text, multiline: false },
        [...new Set(sources)]
      )
    }
    case 'number': {
      if (isList) return { kind: 'stale' }
      const trimmed = edit.text.trim()
      if (trimmed === '') return nullPlan()
      const value = canonicalNumber(trimmed)
      const source = numberSource(trimmed)
      if (value == null || source == null) return { kind: 'invalid' }
      return planAt(place(), { key, type: 'number', value }, [source])
    }
    case 'checkbox': {
      if (isList) return { kind: 'stale' }
      const old =
        property.type === 'checkbox' && scalar?.range
          ? parsed.text.slice(scalar.range[0], scalar.range[1])
          : 'false'
      return planAt(place(), { key, type: 'checkbox', value: edit.checked }, [
        booleanSource(old, edit.checked),
      ])
    }
    case 'date': {
      if (isList) return { kind: 'stale' }
      const value = edit.text.trim()
      if (value === '') return nullPlan()
      if (!isDate(value)) return { kind: 'invalid' }
      return planAt(place(), { key, type: 'date', value }, [value])
    }
    case 'datetime': {
      if (isList) return { kind: 'stale' }
      const input = edit.text.trim()
      if (input === '') return nullPlan()
      // `datetime-local` gives `HH:mm`, `HH:mm:ss` or `HH:mm:ss.sss`.
      const match =
        /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?$/.exec(input)
      if (!match || /[1-9]/.test(match[3] ?? '')) return { kind: 'invalid' }
      // The value keeps the seconds when it had them, and gets none when
      // it had none and they are zero.
      const was = property.type === 'datetime' ? property.value : null
      const hadSeconds = !!was && was.length > 16
      let second = match[2]
      if (second == null && hadSeconds) second = '00'
      if (second === '00' && !hadSeconds) second = undefined
      const value = second == null ? match[1]! : `${match[1]}:${second}`
      if (datetimeOf(value) == null) return { kind: 'invalid' }
      // A datetime is plain, and has a `:`.
      if (parsed.flow) return { kind: 'invalid', reason: 'flow' }
      // The source keeps its separator, `T` or a space.
      const separator =
        was && scalar?.range ? parsed.text[scalar.range[0] + 10] : 'T'
      return planAt(place(), { key, type: 'datetime', value }, [
        value.slice(0, 10) + separator + value.slice(11),
      ])
    }
    case 'item':
    case 'addItem':
    case 'removeItem': {
      if (property.type !== 'list' || !node || !isSeq(node))
        return { kind: 'stale' }
      return planItem(parsed, entry, node, edit)
    }
  }
}

// A change to write: the splices to try in order, and the properties
// that the text must give after one of them. The property at `target`
// is compared by what the table shows, the others by their values.
interface Change {
  kind: 'change'
  splices: Splice[]
  expected: Property[]
  target: number
  /// One more check of the result, such as of its lines.
  check?: (next: string) => boolean
}

type Outcome = Change | Exclude<WriteResult, { kind: 'write' }>

const propertiesOf = (parsed: Parsed) =>
  parsed.entries.map((entry) => entry.property)

// Whether `next` gives the properties that the change expects.
function gives(next: string, change: Change): boolean {
  const again = parse(next)
  if (typeof again === 'string') return false
  const { expected, target } = change
  if (again.entries.length !== expected.length) return false
  return again.entries.every(({ property }, i) =>
    i === target
      ? sameProperty(property, expected[i]!)
      : sameValue(property, expected[i]!)
  )
}

// A result must not have more lines that start with `---` or `...` than
// the text: a tool can end the frontmatter at such a line.
function apply(text: string, outcome: Outcome): WriteResult {
  if (outcome.kind !== 'change') return outcome
  const markers = countMarkerLines(text)
  for (const splice of outcome.splices) {
    const next =
      text.slice(0, splice.from) + splice.insert + text.slice(splice.to)
    if (
      next !== text &&
      countMarkerLines(next) <= markers &&
      gives(next, outcome) &&
      (outcome.check?.(next) ?? true)
    )
      return { kind: 'write', text: next, from: splice.from, to: splice.to }
  }
  return { kind: 'failed' }
}

// The change of a plan for the property at `index`. A splice out of the
// region of the plan is not tried.
function changeOf(parsed: Parsed, index: number, result: Plan): Outcome {
  if (result.kind !== 'plan') return result
  const entry = parsed.entries[index]!
  if (sameProperty(result.intended, entry.property))
    return { kind: 'unchanged' }
  const [start, end] = result.region
  const expected = propertiesOf(parsed)
  expected[index] = result.intended
  return {
    kind: 'change',
    splices: result.splices.filter(
      (splice) => splice.from >= start && splice.to <= end
    ),
    expected,
    target: index,
  }
}

// The end of the source of the value of an entry, or of its key when it
// has no value.
const valueEnd = (entry: Entry) =>
  entry.node?.range?.[1] ?? entry.keyNode.range![1]

// The range of a pair of a flow map.
const pairRange = (entry: Entry): [number, number] => [
  entry.keyNode.range![0],
  valueEnd(entry),
]

// The lines of each property of a block map, and where the property
// before it ends. `floor` is the end of its lines. `end` is the end of
// its value when that is later: a block scalar ends after its last line
// break, and a `|+` block keeps it in its value.
function linesOf(parsed: Parsed) {
  let floor = 0
  let end = 0
  return parsed.entries.map((entry) => {
    const before = { floor, end }
    const valueTo = valueEnd(entry)
    const lines = propertyLines(
      parsed.text,
      entry.keyNode.range![0],
      valueTo,
      Math.max(floor, end)
    )
    floor = lines?.to ?? valueTo
    end = Math.max(floor, valueTo)
    return { lines, before }
  })
}

// Why a key cannot be the key of one more property, or `null`.
function keyError(parsed: Parsed, key: string): 'empty' | 'exists' | null {
  if (key === '') return 'empty'
  return parsed.entries.some((entry) => entry.property.key === key)
    ? 'exists'
    : null
}

// The longest source of a key that YAML allows with no `?`.
const KEY_LIMIT = 1024

// The sources of a key, in the order to try them, or `long` when each
// one is too long. A key keeps the quote style `style` when it can hold
// the key. New quotes are the ones of the keys.
function keySources(
  parsed: Parsed,
  key: string,
  style: ScalarStyle | null
): string[] | 'long' {
  const sources = stringSources(parsed, barePlace(style), key, {
    block: false,
    flow: parsed.flow,
    quote: parsed.keyQuote,
  })
  // YAML counts the characters, not the UTF-16 units.
  const fit = sources.filter((source) => Array.from(source).length <= KEY_LIMIT)
  return fit.length > 0 || sources.length === 0 ? fit : 'long'
}

// Whether a key reads back as the same key with no quotes.
function plainKey(key: string, flow: boolean) {
  const source = plainSource(key, flow)
  if (source == null) return false
  const doc = parseDocument(flow ? `{${source}: 0}` : `${source}: 0`, OPTIONS)
  const root = doc.contents
  if (doc.errors.length > 0 || !isMap(root) || root.items.length !== 1)
    return false
  const node = (root.items[0] as Pair).key
  return isScalar(node) && node.type === 'PLAIN' && node.value === key
}

// The value of a new property of a type.
function emptyProperty(key: string, type: PropertyType): Property {
  if (type === 'checkbox') return { key, type, value: false }
  if (type === 'list') return { key, type, value: [] }
  return nullText(key)
}

function planAdd(parsed: Parsed, key: string, type: PropertyType): Outcome {
  const error = keyError(parsed, key)
  if (error) return { kind: 'invalid', reason: error }
  const { text, entries, eol } = parsed
  const value = type === 'checkbox' ? 'false' : type === 'list' ? '[]' : ''
  // A key with no value is `key:` in a block map, and `key` in a flow map.
  const pair = (source: string) =>
    value ? `${source}: ${value}` : parsed.flow ? source : `${source}:`

  let splice: ((line: string) => Splice) | null = null
  if (parsed.flow) {
    if (parsed.range)
      splice = flowAppend(text, parsed.range, entries.map(pairRange))
  } else if (entries.length > 0) {
    // The new property goes right after the lines of the last one. The
    // comments and the blank lines after them stay at the end.
    const at = linesOf(parsed).at(-1)?.lines?.to
    const indent = ' '.repeat(parsed.column)
    if (at != null)
      splice = (line) => ({ from: at, to: at, insert: eol + indent + line })
  } else if (isBlank(text)) {
    splice = (line) => ({ from: 0, to: 0, insert: line })
  } else {
    // A text of comments: the new property goes after them, apart by a
    // blank line, so that no comment belongs to it.
    const at = lineEnd(text, text.trimEnd().length)
    splice = (line) => ({ from: at, to: at, insert: eol + eol + line })
  }
  const make = splice
  const sources = keySources(parsed, key, null)
  if (sources === 'long') return { kind: 'invalid', reason: 'long' }
  return {
    kind: 'change',
    splices: make ? sources.map((source) => make(pair(source))) : [],
    expected: [...propertiesOf(parsed), emptyProperty(key, type)],
    target: -1,
  }
}

function planRemove(parsed: Parsed, index: number): Outcome {
  const { text } = parsed
  const ranges: [number, number][] = []
  if (parsed.flow) {
    const range = flowRemoval(text, parsed.entries.map(pairRange), index)
    if (range) ranges.push(range)
  } else {
    // The line break after a block scalar before it can go, unless it is
    // in its value.
    const { lines, before } = linesOf(parsed)[index]!
    if (lines)
      ranges.push(
        ...removalRanges(text, lines, before.floor),
        ...removalRanges(text, lines, before.end)
      )
  }
  return {
    kind: 'change',
    splices: ranges.map(([from, to]) =>
      parsed.flow
        ? { from, to, insert: '' }
        : apartFromHeader(text, from, to, '')
    ),
    expected: propertiesOf(parsed).filter((_, i) => i !== index),
    target: -1,
  }
}

function planRename(parsed: Parsed, index: number, name: string): Outcome {
  const { property, keyNode } = parsed.entries[index]!
  if (name === property.key) return { kind: 'unchanged' }
  const error = keyError(parsed, name)
  if (error) return { kind: 'invalid', reason: error }
  const [from, to] = keyNode.range!
  const expected = propertiesOf(parsed)
  expected[index] = { ...property, key: name }
  // Quotes that the old key did not need are the choice of the user, and
  // stay. Quotes that it needed can go.
  const style = keyNode.type ?? null
  const keep =
    style === 'PLAIN' || plainKey(property.key, parsed.flow) ? style : null
  const sources = keySources(parsed, name, keep)
  if (sources === 'long') return { kind: 'invalid', reason: 'long' }
  return {
    kind: 'change',
    splices: sources.map((insert) => ({ from, to, insert })),
    expected,
    target: -1,
  }
}

// The value of a property as one scalar: the value of a scalar, or the
// only item of a list. An empty value is `null`.
function scalarOf(property: Property): ListItem | null {
  switch (property.type) {
    case 'text':
      return property.value === null
        ? null
        : { text: property.text, kind: 'string' }
    case 'number':
      return { text: property.value, kind: 'number' }
    case 'checkbox':
      return { text: String(property.value), kind: 'boolean' }
    case 'date':
    case 'datetime':
      return { text: property.value, kind: 'string' }
    case 'list': {
      const [only, more] = property.value
      return only && !more && only.kind !== 'null' ? only : null
    }
  }
}

// The source of the plain scalar of a value, or of the only item of a
// list, or `null`. A number, a date or a datetime that becomes a text
// keeps the form of its source, such as `0x1F` or `2026-01-15 09:30`.
function plainText(parsed: Parsed, entry: Entry): string | null {
  const { node } = entry
  const scalar =
    node && isSeq(node)
      ? node.items.length === 1
        ? node.items[0]
        : null
      : node
  if (!scalar?.range || scalar.type !== 'PLAIN' || scalar.value === null)
    return null
  return parsed.text.slice(scalar.range[0], scalar.range[1])
}

// The edit that gives a property a scalar type. The value is converted
// when it can be. Else the edit makes it empty.
function convert(
  parsed: Parsed,
  entry: Entry,
  type: Exclude<PropertyType, 'list'>
): ValueEdit {
  const { property } = entry
  const { key } = property
  const one = scalarOf(property)
  const text = one?.text.trim() ?? ''
  switch (type) {
    case 'text': {
      // A list gives its items, apart by commas.
      let shown =
        property.type === 'list'
          ? property.value
              .map((item) => item.text)
              .filter((item) => item !== '')
              .join(', ')
          : (one?.text ?? '')
      // A number, a boolean, a date and a datetime keep their source.
      const typed =
        one?.kind === 'number' ||
        one?.kind === 'boolean' ||
        property.type === 'date' ||
        property.type === 'datetime'
      if (typed) shown = plainText(parsed, entry) ?? shown
      return { kind: 'text', key, text: shown }
    }
    case 'number':
      return {
        kind: 'number',
        key,
        text: canonicalNumber(text) == null ? '' : text,
      }
    case 'checkbox':
      return {
        kind: 'checkbox',
        key,
        checked: BOOLEAN.test(text) && text.toLowerCase() === 'true',
      }
    case 'date': {
      // A datetime keeps its date.
      const date = isDate(text) || datetimeOf(text) ? text.slice(0, 10) : ''
      return { kind: 'date', key, text: date }
    }
    case 'datetime': {
      // A date is at the start of its day.
      const datetime = datetimeOf(text) ?? (isDate(text) ? `${text}T00:00` : '')
      return { kind: 'datetime', key, text: datetime }
    }
  }
}

// The place of a list whose type changes to a scalar. A flow list is
// replaced. A block list is replaced from the colon of its key to the
// end of the line of its last item, and the comment on the line of the
// key stays. A scalar has no place for the other comments in the range
// that is replaced: with one of them, the list has no such place.
function listPlace(parsed: Parsed, entry: Entry): Place | null {
  const { text } = parsed
  const seq = entry.node
  if (!seq || !isSeq(seq) || !seq.range) return null
  const colon = parsed.flow ? -1 : colonAfter(text, entry.keyNode)
  if (seq.flow) {
    const [from, to] = seq.range
    if (hasComment(seq.srcToken, from, to)) return null
    // An empty value goes from the colon, when only spaces are between.
    const empty =
      colon >= 0 && isBlank(text.slice(colon, from))
        ? { from: colon, to, insert: '' }
        : null
    return {
      ...barePlace(),
      empty,
      region: [empty?.from ?? from, to],
      splice: (insert) => ({ from, to, insert }),
    }
  }
  const last = seq.items.at(-1)
  if (colon < 0 || !last?.range) return null
  const end = lineEnd(text, last.range[1])
  const keyEnd = lineEnd(text, colon)
  // Only spaces and comment lines are between the line of the key and
  // the first item.
  if (
    text.slice(keyEnd, seq.range[0]).includes('#') ||
    hasComment(seq.srcToken, seq.range[0], end)
  )
    return null
  const rest = text.slice(colon, keyEnd)
  const comment = rest.includes('#') ? rest : ''
  return {
    ...barePlace(),
    empty: { from: colon, to: end, insert: comment },
    region: [colon, end],
    splice: (source) => ({
      from: colon,
      to: end,
      insert: ` ${source}${comment}`,
    }),
  }
}

// The items of a list that a scalar becomes, with the sources of each
// one. An empty value gives no item. An item has one line, so a text
// with lines gives an item for each line that is not blank. `flow` is
// true for the items of a flow list.
function itemsOf(
  parsed: Parsed,
  entry: Entry,
  place: Place,
  flow: boolean
): { item: ListItem; sources: string[] }[] {
  const { property } = entry
  const scalar = entry.node && isScalar(entry.node) ? entry.node : null
  // A string item keeps the quotes of the value.
  const quoted =
    place.style === 'QUOTE_SINGLE' || place.style === 'QUOTE_DOUBLE'
      ? place.style
      : null
  const string = (text: string) => ({
    item: { text, kind: 'string' as const },
    sources: stringSources(parsed, barePlace(quoted), text, {
      block: false,
      flow,
    }),
  })
  switch (property.type) {
    case 'text':
      if (property.value === null) return []
      return property.text
        .split('\n')
        .filter((line) => !isBlank(line))
        .map(string)
    case 'number':
      return [
        {
          item: { text: property.value, kind: 'number' },
          sources: [numberSource(property.value) ?? property.value],
        },
      ]
    case 'checkbox': {
      const old = scalar?.range
        ? parsed.text.slice(scalar.range[0], scalar.range[1])
        : 'false'
      return [
        {
          item: { text: String(property.value), kind: 'boolean' },
          sources: [booleanSource(old, property.value)],
        },
      ]
    }
    case 'date':
    case 'datetime':
      return [string(property.value)]
    case 'list':
      return []
  }
}

// The change that puts a block list in the place of a scalar value, for
// the sources of its items. The comment after the value stays on the
// line of the key.
function blockAfter(
  parsed: Parsed,
  entry: Entry,
  place: Place
): ((sources: string[]) => Splice) | null {
  const { text } = parsed
  const scalar = entry.node && isScalar(entry.node) ? entry.node : null
  const colon = colonAfter(text, entry.keyNode)
  if (!scalar?.range || colon < 0) return null
  // A comment between the colon and the value has no place in the list.
  if (text.slice(colon, scalar.range[0]).includes('#')) return null
  let end: number
  let comment: string
  if (isBlock(scalar)) {
    end = scalar.range[1] - place.trailing.length
    comment = place.comment
  } else {
    end = lineEnd(text, scalar.range[1])
    const rest = text.slice(scalar.range[1], end)
    comment = rest.includes('#') ? rest : ''
  }
  return (sources) => ({
    from: colon,
    to: end,
    insert: comment + blockItems(parsed, entry, sources),
  })
}

function planToList(parsed: Parsed, index: number): Outcome {
  const entry = parsed.entries[index]!
  const scalar = entry.node && isScalar(entry.node) ? entry.node : null
  const place = placeOf(parsed, scalar, entry.keyNode)
  if (!place) return { kind: 'stale' }
  // A new list with items is a block list, unless the other lists of the
  // text are flow lists. An item with a `:` needs quotes in a flow list,
  // so it makes a block list where it can.
  const texts = itemsOf(parsed, entry, place, false)
  const colon = texts.some(
    ({ item }) => item.kind === 'string' && item.text.includes(':')
  )
  const block =
    texts.length > 0 && !parsed.flow && (parsed.listStyle === 'block' || colon)
  const items = block ? texts : itemsOf(parsed, entry, place, true)
  const expected = propertiesOf(parsed)
  expected[index] = {
    key: entry.property.key,
    type: 'list',
    value: items.map(({ item }) => item),
  }
  // The sources of the list: the first source of each item, then the
  // next one, and so on.
  // A spread of the items is too large for the stack with a long list.
  const count = items.reduce(
    (max, { sources }) => Math.max(max, sources.length),
    1
  )
  const variants = Array.from({ length: count }, (_, n) =>
    items.map(({ sources }) => sources[Math.min(n, sources.length - 1)]!)
  )
  const toBlock = block ? blockAfter(parsed, entry, place) : null
  let splices: Splice[]
  if (block) splices = toBlock ? variants.map(toBlock) : []
  else
    splices = variants.map((sources) => place.splice(`[${sources.join(', ')}]`))
  return { kind: 'change', splices, expected, target: index }
}

function planType(parsed: Parsed, index: number, type: PropertyType): Outcome {
  const entry = parsed.entries[index]!
  const { property } = entry
  if (property.type === type) return { kind: 'unchanged' }
  if (type === 'list') return planToList(parsed, index)
  const edit = convert(parsed, entry, type)
  if (property.type !== 'list')
    return changeOf(parsed, index, plan(parsed, entry, edit))
  const at = listPlace(parsed, entry)
  if (!at) return { kind: 'failed' }
  if (edit.kind === 'text' && edit.text === '')
    return changeOf(parsed, index, emptyPlan(at, property.key))
  return changeOf(parsed, index, plan(parsed, entry, edit, at))
}

// The changes that move the property at `from` of a block map to `to`,
// in the order to try them. They follow the rules in `lines.ts`: the
// side of the new place that the rules give comes first, with each range
// that the property can take when it goes. The other side comes last.
function blockMoves(
  parsed: Parsed,
  all: ReturnType<typeof linesOf>,
  from: number,
  to: number
): Splice[] {
  const { text, eol } = parsed
  const own = all[from]!.lines
  const floors = all[from]!.before
  const others = all.filter((_, i) => i !== from).map(({ lines }) => lines)
  if (!own || others.some((lines) => !lines)) return []
  const block = text.slice(own.from, own.to)
  // A new line break is the one at the place, or the one of the text.
  const above = others[to - 1]
  const below = others[to]
  const afterAbove = above && {
    at: above.to,
    insert:
      (text.slice(above.to, above.to + breakAt(text, above.to)) || eol) + block,
  }
  const beforeBelow = below && {
    at: below.from,
    insert:
      block +
      (text.slice(below.from - breakBefore(text, below.from), below.from) ||
        eol),
  }
  const places = (
    to > from ? [afterAbove, beforeBelow] : [beforeBelow, afterAbove]
  ).filter((place) => !!place)
  const removals = [
    ...removalRanges(text, own, floors.floor),
    ...removalRanges(text, own, floors.end),
  ]
  const splices: Splice[] = []
  for (const { at, insert } of places) {
    for (const [start, end] of removals) {
      if (at > start && at < end) continue
      splices.push(
        at <= start
          ? apartFromHeader(text, at, end, insert + text.slice(at, start))
          : apartFromHeader(text, start, at, text.slice(end, at) + insert)
      )
    }
  }
  return splices
}

// The change that moves the pair at `from` of a flow map to `to`. The
// pairs change places, and the commas, the spaces and the line breaks
// between them stay. A comment between the pairs cannot go with its
// pair: the map gives `comment` then.
function flowMoves(
  parsed: Parsed,
  from: number,
  to: number
): Splice[] | 'comment' {
  const { text, range } = parsed
  if (!range) return []
  // A pair with no value ends at its colon. The spaces after the colon
  // are a part of the separator, and stay.
  const pairs = parsed.entries.map((entry): [number, number] => {
    const [start, end] = pairRange(entry)
    const value = entry.node
    if (!isScalar(value) || value.source !== '' || value.range![0] !== end)
      return [start, end]
    const colon = colonAfter(text, entry.keyNode)
    return [start, colon < 0 ? end : Math.min(colon, end)]
  })
  // The bounds of the text around the pairs, from `{` to `}`.
  const bounds = [range[0] + 1, ...pairs.flat(), range[1] - 1]
  for (let i = 0; i + 1 < bounds.length; i += 2)
    if (text.slice(bounds[i], bounds[i + 1]).includes('#')) return 'comment'
  const sources = pairs.map(([start, end]) => text.slice(start, end))
  sources.splice(to, 0, ...sources.splice(from, 1))
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  let insert = ''
  for (let i = low; i <= high; i++) {
    insert += sources[i]
    if (i < high) insert += text.slice(pairs[i]![1], pairs[i + 1]![0])
  }
  return [{ from: pairs[low]![0], to: pairs[high]![1], insert }]
}

function planMove(parsed: Parsed, from: number, to: number): Outcome {
  const { entries, text } = parsed
  if (!Number.isInteger(to) || to < 0 || to >= entries.length)
    return { kind: 'invalid' }
  if (to === from) return { kind: 'unchanged' }
  const expected = propertiesOf(parsed)
  expected.splice(to, 0, ...expected.splice(from, 1))
  if (parsed.flow) {
    const splices = flowMoves(parsed, from, to)
    if (splices === 'comment') return { kind: 'invalid', reason: 'comment' }
    return { kind: 'change', splices, expected, target: -1 }
  }
  const all = linesOf(parsed)
  const own = all[from]!.lines
  return {
    kind: 'change',
    splices: blockMoves(parsed, all, from, to),
    expected,
    target: -1,
    check: (next) => !!own && movedOnly(text, next, own.from, own.to),
  }
}

/// Write one change into the YAML of a frontmatter.
///
/// Only the source that the change is about changes. The comments, the
/// blank lines, the spaces, the indentation, the quotes of the other
/// values, the line breaks and the end of the text stay as they are.
///
/// - A value edit changes the source of the value. A string stays in
///   the quotes that it had when they can hold it. A plain string gets
///   quotes when it would read as another type, also in YAML 1.1. So a
///   text field that has `true`, `123` or `2026-01-01` gives a string.
///   In a flow context, a string with a `:` gets quotes. An empty value
///   is `key:`, or `null` in a flow map.
/// - `addProperty` puts a line after the lines of the last property, in
///   the indentation of the map. A key gets quotes when it needs them.
/// - `removeProperty` removes the lines that belong to the property, by
///   the rules of the lines (see `lines.ts`), and blank lines so that
///   one group of them stays between its neighbours. One line break
///   keeps the comments of the next property apart from the comment
///   block of the first line.
/// - `rename` changes only the source of the key. It keeps the quotes of
///   the old key only when the old key did not need them.
/// - `changeType` changes the source of the value. A new list with items
///   is a block list, unless the other lists of the text are flow lists
///   and no item has a `:`.
/// - `move` moves the lines that belong to the property to the new
///   place, by the rules of the lines (see `lines.ts`). The other lines
///   stay, and no blank line is new, but for the line break that keeps
///   comments of a property apart from the comment block of the first
///   line. In a flow map, the pairs change
///   places and the separators stay: the spaces after the colon of a
///   pair with no value are a part of the separator. A flow map with a
///   comment between
///   its pairs is `invalid`, with the reason `comment`. The same place is
///   `unchanged`.
///
/// The result is read again before it is given. It must give the
/// intended properties, with the same values for the other properties,
/// and no new line that starts with `---` or `...`. A move must also keep
/// the lines that are not blank, in their order but for the moved ones,
/// the line breaks, and the line break at the end of the text, or its
/// absence. When the result does not, it is `failed` and nothing is
/// written.
export function writeProperty(text: string, edit: PropertyEdit): WriteResult {
  const parsed = parse(text)
  if (typeof parsed === 'string') return { kind: 'stale' }
  if (edit.kind === 'addProperty')
    return apply(text, planAdd(parsed, edit.key, edit.type))
  const index = parsed.entries.findIndex(
    (entry) => entry.property.key === edit.key
  )
  if (index < 0) return { kind: 'stale' }
  switch (edit.kind) {
    case 'removeProperty':
      return apply(text, planRemove(parsed, index))
    case 'rename':
      return apply(text, planRename(parsed, index, edit.name))
    case 'changeType':
      return apply(text, planType(parsed, index, edit.type))
    case 'move':
      return apply(text, planMove(parsed, index, edit.index))
    default:
      return apply(
        text,
        changeOf(parsed, index, plan(parsed, parsed.entries[index]!, edit))
      )
  }
}
