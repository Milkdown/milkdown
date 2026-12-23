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
  blockSource,
  doubleQuotedSource,
  plainSource,
  readBlockHeader,
  singleQuotedSource,
  type ScalarStyle,
} from './scalar'

// The model of the table of properties: it reads the YAML of a
// frontmatter into properties, and writes the change of one value back
// into the text. It has no DOM, and it keeps no state.
//
// A write changes only the source of the value that it edits. It does
// not print the document again: `Document.toString()` of the `yaml`
// package changes the spaces, the indentation, the line breaks and the
// styles of the whole document. So the writer finds the range of the
// value in the source and puts a new source there. It then reads the
// result again and keeps it only when each property has the value that
// it must have.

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

/// What `writeProperty` does.
export type WriteResult =
  /// The new text. Only the characters from `from` to `to` of the old
  /// text changed.
  | { kind: 'write'; text: string; from: number; to: number }
  /// The value is the same already. Nothing is written.
  | { kind: 'unchanged' }
  /// The input does not fit the type, such as a number with letters.
  | { kind: 'invalid' }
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
  /// The quote that the document uses the most.
  quote: 'QUOTE_SINGLE' | 'QUOTE_DOUBLE'
  eol: string
  /// The indentation of a nested block.
  step: number
}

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

const lineStart = (text: string, pos: number) =>
  text.lastIndexOf('\n', pos - 1) + 1

// The end of the line at `pos`, before its line break.
function lineEnd(text: string, pos: number) {
  const index = text.indexOf('\n', pos)
  if (index < 0) return text.length
  return index > pos && text[index - 1] === '\r' ? index - 1 : index
}

// The length of the line break at `pos`, or 0.
const breakAt = (text: string, pos: number) =>
  text.startsWith('\r\n', pos) ? 2 : text[pos] === '\n' ? 1 : 0

// The length of the line break that ends right before `pos`, or 0.
const breakBefore = (text: string, pos: number) =>
  text[pos - 1] !== '\n' ? 0 : text[pos - 2] === '\r' ? 2 : 1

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
    quote: 'QUOTE_DOUBLE',
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    step: 2,
  }
  if (root == null) return parsed
  const rootMark = markOf(root)
  if (rootMark) return rootMark
  if (!isMap(root)) return 'root'
  if (hasExplicitKey(root.srcToken)) return 'key'
  parsed.flow = !!root.flow

  const quotes = { QUOTE_SINGLE: 0, QUOTE_DOUBLE: 0 }
  const count = (node: Scalar) => {
    if (node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE')
      quotes[node.type]++
  }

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
      ;(node.items as Scalar[]).forEach(count)
      if (!node.flow && node.range) {
        const step =
          node.range[0] -
          lineStart(text, node.range[0]) -
          (keyNode.range[0] - lineStart(text, keyNode.range[0]))
        if (step > 0) parsed.step = step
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
  if (quotes.QUOTE_SINGLE > quotes.QUOTE_DOUBLE) parsed.quote = 'QUOTE_SINGLE'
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
  return place
}

// The sources of a string at a place, in the order to try them. A quote
// style stays when it can hold the string. A plain scalar becomes a
// quoted one when it would read as another type.
function stringSources(
  parsed: Parsed,
  place: Place,
  value: string,
  blockAllowed: boolean
): string[] {
  const other =
    parsed.quote === 'QUOTE_SINGLE' ? 'QUOTE_DOUBLE' : 'QUOTE_SINGLE'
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
          : ['PLAIN', parsed.quote, other]
  }
  const sources = styles.map((style) => {
    switch (style) {
      case 'PLAIN':
        return plainSource(value)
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
  | { kind: 'invalid' }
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
      sources: stringSources(parsed, place, value, false),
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
      const [start, end] = [node.range![0], node.range![1]]
      const next = items[edit.index + 1]
      const prev = items[edit.index - 1]
      let range: [number, number] | null
      if (!next && !prev) range = [start, end]
      else if (next) {
        // The item goes with the separator after it. A comment in the
        // separator stays: only the comma goes.
        const separator = text.slice(end, next.range![0])
        range = separator.includes('#')
          ? [start, end + separator.indexOf(',') + 1]
          : [start, next.range![0]]
      } else {
        // The last item goes with the separator before it. A comment
        // there is between the comma and the item, and cannot stay.
        const separator = text.slice(prev!.range![1], start)
        range = separator.includes('#') ? null : [prev!.range![1], end]
      }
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
      let colon = entry.keyNode.range![1]
      while (text[colon] === ' ' || text[colon] === '\t') colon++
      if (text[colon] !== ':') return none
      const between = text.slice(colon + 1, start - breakBefore(text, start))
      const comments = between
        .split(/\r?\n/)
        .every((line) => line.trim() === '' || line.trim().startsWith('#'))
      if (!comments) return none
      return {
        kind: 'plan',
        intended,
        splices: [{ from: colon + 1, to: end, insert: ` []${between}` }],
        region: [colon + 1, end],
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
  const place: Place = {
    style: null,
    trailing: '',
    rest: '',
    comment: '',
    indent: '',
    region: [0, 0],
    splice: () => ({ from: 0, to: 0, insert: '' }),
  }
  const { item, sources } = sourcesOf(edit.text, kind, place)
  const intended = intendedWith([...property.value, item])

  if (!block) {
    const [open, close] = [seq.range![0], seq.range![1] - 1]
    let splice: (source: string) => Splice
    if (!last) {
      if (text[open] !== '[' || text[close] !== ']') return { kind: 'stale' }
      if (text.slice(open + 1, close).trim() !== '')
        return { kind: 'plan', intended, splices: [], region: [0, 0] }
      splice = (source) => ({ from: open + 1, to: close, insert: source })
    } else {
      let separator =
        items.length >= 2
          ? text.slice(items.at(-2)!.range![1], last.range![0])
          : ', '
      if (!/^\s*,\s*$/.test(separator)) separator = ', '
      const at = last.range![1]
      splice = (source) => ({ from: at, to: at, insert: separator + source })
    }
    return {
      kind: 'plan',
      intended,
      splices: sources.map(splice),
      region: [open, close + 1],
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

function plan(parsed: Parsed, entry: Entry, edit: PropertyEdit): Plan {
  const { property, keyNode } = entry
  const { key } = property
  const node = entry.node
  const scalar = node && isScalar(node) ? node : null
  const place = () =>
    node == null || scalar ? placeOf(parsed, scalar, keyNode) : null
  const nullPlan = () => planAt(place(), nullText(key), ['null'])

  // An edit of a field writes its own type. It writes over a value of
  // another type, such as `null`, or a value that changed elsewhere since
  // the field was drawn. It does not write over a list.
  const isNull = property.type === 'text' && property.value === null
  switch (edit.kind) {
    case 'text': {
      if (property.type === 'list') return { kind: 'stale' }
      // An empty field on an empty value is no change.
      if (edit.text === '' && isNull) return { kind: 'unchanged' }
      const at = place()
      if (!at) return { kind: 'stale' }
      // The value must show as the text. A block that clips its last
      // line break does not show it, so it needs one more line break.
      const text = edit.text
      const newline = property.type === 'text' && entry.newline
      const values =
        text === '' ? [''] : newline ? [`${text}\n`, text] : [text, `${text}\n`]
      const sources = values.flatMap((value) =>
        stringSources(parsed, at, value, !parsed.flow)
      )
      return planAt(
        at,
        { key, type: 'text', value: text, text, multiline: false },
        [...new Set(sources)]
      )
    }
    case 'number': {
      if (property.type === 'list') return { kind: 'stale' }
      const trimmed = edit.text.trim()
      if (trimmed === '') return nullPlan()
      const value = canonicalNumber(trimmed)
      const source = numberSource(trimmed)
      if (value == null || source == null) return { kind: 'invalid' }
      return planAt(place(), { key, type: 'number', value }, [source])
    }
    case 'checkbox': {
      if (property.type === 'list') return { kind: 'stale' }
      const old =
        property.type === 'checkbox' && scalar?.range
          ? parsed.text.slice(scalar.range[0], scalar.range[1])
          : 'false'
      return planAt(place(), { key, type: 'checkbox', value: edit.checked }, [
        booleanSource(old, edit.checked),
      ])
    }
    case 'date': {
      if (property.type === 'list') return { kind: 'stale' }
      const value = edit.text.trim()
      if (value === '') return nullPlan()
      if (!isDate(value)) return { kind: 'invalid' }
      return planAt(place(), { key, type: 'date', value }, [value])
    }
    case 'datetime': {
      if (property.type === 'list') return { kind: 'stale' }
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

// Whether `next` has the properties of `parsed`, with `intended` for the
// one of `entry`.
function gives(
  parsed: Parsed,
  next: string,
  entry: Entry,
  intended: Property
): boolean {
  const again = parse(next)
  if (typeof again === 'string') return false
  if (again.entries.length !== parsed.entries.length) return false
  return again.entries.every((after, i) => {
    const before = parsed.entries[i]!
    return before === entry
      ? sameProperty(after.property, intended)
      : sameValue(after.property, before.property)
  })
}

/// Write a change of one property into the YAML of a frontmatter.
///
/// Only the source of the value changes. The comments, the blank lines,
/// the spaces, the indentation, the quotes of the other values, the line
/// breaks and the end of the text stay as they are. A string stays in
/// the quotes that it had when they can hold it. A plain string gets
/// quotes when it would read as another type, also in YAML 1.1. So a
/// text field that has `true`, `123` or `2026-01-01` gives a string.
///
/// The result is read again before it is given. It must give the
/// intended value for the property, the same values for the other
/// properties, and no change out of the source of the value. When it
/// does not, the result is `failed` and nothing is written.
export function writeProperty(text: string, edit: PropertyEdit): WriteResult {
  const parsed = parse(text)
  if (typeof parsed === 'string') return { kind: 'stale' }
  const entry = parsed.entries.find((entry) => entry.property.key === edit.key)
  if (!entry) return { kind: 'stale' }

  const result = plan(parsed, entry, edit)
  if (result.kind !== 'plan') return result
  if (sameProperty(result.intended, entry.property))
    return { kind: 'unchanged' }

  const [start, end] = result.region
  for (const splice of result.splices) {
    if (splice.from < start || splice.to > end) continue
    const next =
      text.slice(0, splice.from) + splice.insert + text.slice(splice.to)
    if (next === text) continue
    if (gives(parsed, next, entry, result.intended))
      return { kind: 'write', text: next, from: splice.from, to: splice.to }
  }
  return { kind: 'failed' }
}
