import type {
  MdxComponentSpec,
  MdxPropSpec,
  MdxPropValue,
} from '@milkdown/kit/plugin/mdx'

import { parseMdxLiteral } from '@milkdown/kit/plugin/mdx'

/// The control that edits a prop.
export type PropControl = 'text' | 'number' | 'checkbox' | 'select' | 'raw'

/// What the form shows for one prop.
export interface PropField {
  name: string
  label: string
  spec: MdxPropSpec
  control: PropControl
  /// The value in the document does not fit the type of the prop. The
  /// field shows it as the source of an expression, and keeps it until
  /// it is edited.
  mismatch: boolean
  /// The text of a text, number, select or raw control.
  text: string
  /// The state of a checkbox.
  checked: boolean
  /// The default value of the prop, shown when the attribute is absent.
  placeholder: string
  /// The value in the document, as a key that changes when it changes.
  current: string
}

/// What the user put in a field.
export interface FieldInput {
  text?: string
  checked?: boolean
  /// The browser could not read the text of a number input.
  badInput?: boolean
}

/// What to do with what the user put in a field.
export type FieldCommit =
  | { kind: 'skip' }
  /// `place`: the value does not fit where the element is in the
  /// document.
  | { kind: 'invalid'; reason: 'required' | 'expression' | 'place' }
  /// `null` takes the attribute out.
  | { kind: 'write'; value: MdxPropValue | null }

const keyOf = (value: MdxPropValue | undefined) =>
  value === undefined ? '' : JSON.stringify(value)

/// The source of a value as an expression: a string in quotes, `true`
/// for an attribute with no value, or the source of an expression.
function sourceOf(value: MdxPropValue): string {
  if (value === true) return 'true'
  if (typeof value === 'string') return JSON.stringify(value)
  return value.expression
}

function placeholderOf(value: MdxPropValue | undefined): string {
  if (value === undefined || value === true) return ''
  if (typeof value === 'string') return value
  return value.expression
}

function literalOf(value: MdxPropValue | undefined) {
  if (value === undefined || value === true || typeof value === 'string')
    return undefined
  return parseMdxLiteral(value.expression)
}

/// Whether a value in the document fits the type of a prop.
function fits(spec: MdxPropSpec, value: MdxPropValue): boolean {
  switch (spec.type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof literalOf(value) === 'number'
    case 'boolean':
      return value === true || typeof literalOf(value) === 'boolean'
    case 'enum':
      return typeof value === 'string' && !!spec.options?.includes(value)
    case 'expression':
      return typeof value === 'object'
  }
}

const controls: Record<MdxPropSpec['type'], PropControl> = {
  string: 'text',
  number: 'number',
  boolean: 'checkbox',
  enum: 'select',
  expression: 'raw',
}

/// Read the field of one prop from the value it has in the document.
export function readField(
  name: string,
  spec: MdxPropSpec,
  value: MdxPropValue | undefined
): PropField {
  const field: PropField = {
    name,
    label: spec.label ?? name,
    spec,
    control: controls[spec.type],
    mismatch: false,
    text: '',
    checked: false,
    placeholder: value === undefined ? placeholderOf(spec.default) : '',
    current: keyOf(value),
  }
  if (value === undefined) return field

  if (!fits(spec, value)) {
    return { ...field, control: 'raw', mismatch: true, text: sourceOf(value) }
  }
  switch (spec.type) {
    case 'string':
    case 'enum':
      return { ...field, text: value as string }
    case 'number':
      return { ...field, text: String(literalOf(value)) }
    case 'boolean':
      return { ...field, checked: value === true || literalOf(value) === true }
    case 'expression':
      return { ...field, text: (value as { expression: string }).expression }
  }
}

/// Read the fields of a component from the props of an element, in the
/// order of `spec.props`.
export function readFields(
  spec: MdxComponentSpec,
  props: Record<string, MdxPropValue>
): PropField[] {
  return Object.entries(spec.props ?? {}).map(([name, propSpec]) =>
    readField(
      name,
      propSpec,
      Object.hasOwn(props, name) ? props[name] : undefined
    )
  )
}

/// Whether two values are written the same way.
export function sameValue(
  a: MdxPropValue | null | undefined,
  b: MdxPropValue | null | undefined
): boolean {
  if (a == null || b == null) return a == null && b == null
  if (typeof a === 'object' && typeof b === 'object')
    return a.expression === b.expression
  return a === b
}

type Check = (source: string) => boolean

// An empty field takes the attribute out. A required prop keeps an
// empty string, or refuses to be empty.
function empty(spec: MdxPropSpec): FieldCommit {
  if (!spec.required) return { kind: 'write', value: null }
  if (spec.type === 'string') return { kind: 'write', value: '' }
  return { kind: 'invalid', reason: 'required' }
}

function expression(source: string, check: Check): FieldCommit {
  if (!check(source)) return { kind: 'invalid', reason: 'expression' }
  return { kind: 'write', value: { expression: source } }
}

// The text of a raw field, for a prop of any type. A literal that fits
// the type is written the way the type is, so the field is a usual one
// again. Any other text is written as an expression.
function fromRaw(spec: MdxPropSpec, source: string, check: Check): FieldCommit {
  const literal = parseMdxLiteral(source)
  switch (spec.type) {
    case 'string':
      if (typeof literal === 'string') return { kind: 'write', value: literal }
      break
    case 'enum':
      if (typeof literal === 'string' && spec.options?.includes(literal))
        return { kind: 'write', value: literal }
      break
    case 'boolean':
      if (literal === true) return { kind: 'write', value: true }
      if (literal === false) return { kind: 'write', value: null }
      break
    case 'number':
    case 'expression':
      break
  }
  return expression(source, check)
}

function decide(
  field: PropField,
  input: FieldInput,
  check: Check
): FieldCommit {
  const { spec } = field
  if (field.control === 'checkbox')
    return { kind: 'write', value: input.checked ? true : null }

  if (field.control === 'number' && input.badInput)
    return { kind: 'invalid', reason: 'expression' }

  const text = input.text ?? ''
  // A string of spaces is a value of a string. For a number or the
  // source of an expression it is nothing.
  const literal = field.control === 'text' || field.control === 'select'
  if ((literal ? text : text.trim()) === '') return empty(spec)

  switch (field.control) {
    case 'text':
    case 'select':
      return { kind: 'write', value: text }
    case 'number': {
      const number = Number(text)
      if (!Number.isFinite(number))
        return { kind: 'invalid', reason: 'expression' }
      return expression(String(number), check)
    }
    case 'raw':
      return fromRaw(spec, text, check)
  }
}

/// What to write for what the user put in a field. `current` is the value
/// in the document now, and `check` tells whether the source of an
/// expression is valid. A value that is written the same way as
/// `current` is skipped.
export function commitField(
  field: PropField,
  input: FieldInput,
  current: MdxPropValue | undefined,
  check: Check
): FieldCommit {
  const result = decide(field, input, check)
  if (result.kind === 'write' && sameValue(result.value, current))
    return { kind: 'skip' }
  return result
}
