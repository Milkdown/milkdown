import type {
  MdxComponentSpec,
  MdxJsxAttributeNode,
  MdxPropValue,
} from './types'

interface RawAttribute {
  type?: unknown
  name?: unknown
  value?: unknown
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/// @internal
/// Keep of the attributes only what the serializer needs. The parser
/// puts the syntax tree of every expression next to its text, and a
/// document node has to stay small and JSON.
export function cleanAttributes(attributes: unknown): MdxJsxAttributeNode[] {
  if (!Array.isArray(attributes)) return []

  const result: MdxJsxAttributeNode[] = []
  for (const raw of attributes as RawAttribute[]) {
    if (!isObject(raw)) continue

    if (raw.type === 'mdxJsxExpressionAttribute') {
      result.push({
        type: 'mdxJsxExpressionAttribute',
        value: typeof raw.value === 'string' ? raw.value : '',
      })
      continue
    }
    if (raw.type !== 'mdxJsxAttribute' || typeof raw.name !== 'string') continue

    const { value } = raw
    if (typeof value === 'string') {
      result.push({ type: 'mdxJsxAttribute', name: raw.name, value })
    } else if (isObject(value) && typeof value.value === 'string') {
      result.push({
        type: 'mdxJsxAttribute',
        name: raw.name,
        value: { type: 'mdxJsxAttributeValueExpression', value: value.value },
      })
    } else {
      result.push({ type: 'mdxJsxAttribute', name: raw.name, value: null })
    }
  }
  return result
}

/// @internal
export function parseAttributes(
  json: string | undefined
): MdxJsxAttributeNode[] {
  if (!json) return []
  try {
    return cleanAttributes(JSON.parse(json))
  } catch {
    return []
  }
}

/// Give the attributes of a JSX node the way a component view gets them:
/// the ones with a name as `props`, and the source of the spreads.
export function attributesToProps(attributes: readonly MdxJsxAttributeNode[]): {
  props: Record<string, MdxPropValue>
  spreads: string[]
} {
  const props: Record<string, MdxPropValue> = Object.create(null)
  const spreads: string[] = []
  for (const attribute of attributes) {
    if (attribute.type === 'mdxJsxExpressionAttribute') {
      spreads.push(attribute.value)
      continue
    }
    const { name, value } = attribute
    if (value === null) props[name] = true
    else if (typeof value === 'string') props[name] = value
    else props[name] = { expression: value.value }
  }
  return { props, spreads }
}

/// @internal
export function propToAttribute(
  name: string,
  value: MdxPropValue
): MdxJsxAttributeNode {
  if (value === true) return { type: 'mdxJsxAttribute', name, value: null }
  if (typeof value === 'string') return { type: 'mdxJsxAttribute', name, value }
  return {
    type: 'mdxJsxAttribute',
    name,
    value: {
      type: 'mdxJsxAttributeValueExpression',
      value: value.expression,
    },
  }
}

/// @internal
/// The attributes of a new element of a component: one for each prop
/// that has a default value, in the order of `props`. No attributes for
/// a component that is not known.
export function defaultAttributesOf(
  spec: MdxComponentSpec | undefined
): MdxJsxAttributeNode[] {
  return Object.entries(spec?.props ?? {}).flatMap(([name, propSpec]) =>
    propSpec.default === undefined
      ? []
      : [propToAttribute(name, propSpec.default)]
  )
}

/// Make the attributes of a JSX node from the values of props.
export function propsToAttributes(
  props: Record<string, MdxPropValue>
): MdxJsxAttributeNode[] {
  return Object.keys(props).map((name) => propToAttribute(name, props[name]!))
}

/// Change the attributes that `props` names and keep the others where
/// they are. A value of `null`, `undefined` or `false` takes the
/// attribute out.
export function mergeProps(
  attributes: readonly MdxJsxAttributeNode[],
  props: Record<string, MdxPropValue | false | null | undefined>
): MdxJsxAttributeNode[] {
  const isSet = (value: MdxPropValue | false | null | undefined) =>
    value != null && value !== false
  const pending = new Map(Object.entries(props))
  const seen = new Set<string>()
  const result: MdxJsxAttributeNode[] = []

  for (const attribute of attributes) {
    if (
      attribute.type !== 'mdxJsxAttribute' ||
      !Object.hasOwn(props, attribute.name)
    ) {
      result.push(attribute)
      continue
    }
    // Only the first attribute of a name is replaced. A later one with
    // the same name would win over it, so it is dropped.
    if (seen.has(attribute.name)) continue
    seen.add(attribute.name)
    pending.delete(attribute.name)

    const value = props[attribute.name]
    if (isSet(value))
      result.push(propToAttribute(attribute.name, value as MdxPropValue))
  }
  for (const [name, value] of pending)
    if (isSet(value)) result.push(propToAttribute(name, value as MdxPropValue))

  return result
}

// The digits after the point are only tried after a point, so a long run
// of digits is matched one way and the match takes linear time.
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

/// Read the source of an expression that is a literal: a number, a
/// boolean, a string in quotes or `null`. It gives `undefined` for any
/// other expression. The editor does not run expressions, so this is how
/// a component view gets the value of `count={3}`.
///
/// ```typescript
/// parseMdxLiteral('3') // 3
/// parseMdxLiteral('"a"') // 'a'
/// parseMdxLiteral('a + 1') // undefined
/// ```
export function parseMdxLiteral(
  expression: string
): number | boolean | string | null | undefined {
  const source = expression.trim()
  if (source === 'true') return true
  if (source === 'false') return false
  if (source === 'null') return null
  if (NUMBER.test(source)) return Number(source)

  const quote = source[0]
  if (source.length < 2 || (quote !== '"' && quote !== "'")) return undefined
  if (source.at(-1) !== quote) return undefined

  const inner = source.slice(1, -1)
  let result = ''
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i]!
    // A quote that is not escaped ends the string, so this is more than
    // one literal.
    if (char === quote || char === '\n') return undefined
    if (char !== '\\') {
      result += char
      continue
    }
    const next = inner[++i]
    if (next === undefined) return undefined
    if (next === 'n') result += '\n'
    else if (next === 't') result += '\t'
    else if (next === 'r') result += '\r'
    else if (next === '\\' || next === '"' || next === "'") result += next
    // Any other escape needs a real parser.
    else return undefined
  }
  return result
}
