import type { BindingType, CallSignature, Item, Param } from './getdocs'

// Renders the items that getdocs-ts gathers into markdown.
//
// The layout comes from the markdown output of builddocs 1.x with the
// templates that this package used. `␤` marks a real line break. The build
// replaces it with `\n` at the end.

type Items = Record<string, Item>

// A node that can have a description: an item, a parameter or a type.
type Described = BindingType & { description?: string; params?: Param[] }

// A node that the `define` renderer accepts.
type Definable = Described & {
  id?: string
  optional?: boolean
}

// The members with a `#` name are private, so they are not part of the API.
const isPublic = (name: string) => !name.startsWith('#')

// getdocs-ts gives a `Function` type its call signatures. A reference to the
// global `Function` interface has none, so it is not shown as a function.
const isCallable = (type: BindingType) =>
  type.type === 'Function' && (type.signatures?.length ?? 0) > 0

// An inline object type that is longer than this is shown as `{…}`. Such a
// type is often a large object, such as the texts of a locale.
const maxLiteralLength = 120

// Turns the JSDoc tags of a description into text.
const formatDescription = (text: string) =>
  text
    .replace(/^@deprecated[ \t]*\n?/m, '**Deprecated.** ')
    .replace(/^@default[ \t]+(.+)$/gm, 'Default: `$1`.')

const spaces = (depth: number) => ' '.repeat(depth)

const indent = (text: string, depth: number) =>
  text
    .trim()
    .split('\n')
    .map((line) => (/\S/.test(line) ? spaces(depth) + line : ''))
    .join('\n')

const hasDescription = (type: Described): boolean => {
  if (type.description) return true
  if (type.properties)
    for (const prop of Object.values(type.properties))
      if (hasDescription(prop)) return true
  if (type.params)
    for (const param of type.params) if (hasDescription(param)) return true
  const returns = (type as { returns?: BindingType & { description?: string } })
    .returns
  if (returns && returns.description) return true
  return false
}

const typeParams = (type: { typeParams?: readonly Param[] }) => {
  if (!type.typeParams) return ''
  const params = type.typeParams.map((param) => {
    let out = param.name ?? ''
    if (param.implements)
      out +=
        ' extends' +
        param.implements.map((parent) => ' ' + renderType(parent)).join('')
    if (param.default) out += ' = ' + param.default
    return out
  })
  return '<' + params.join(', ') + '>'
}

const fnType = (sig: CallSignature) => {
  const params = sig.params.map((param) => {
    let out = param.rest ? '...' : ''
    if (param.name) out += param.name + (param.optional ? '?' : '') + ': '
    out += renderType(param)
    if (param.default) out += ' = ' + param.default
    return out
  })
  let out = typeParams(sig) + '(' + params.join(', ') + ')'
  if (sig.returns) out += ' → ' + renderType(sig.returns)
  return out
}

const typeParens = (type: BindingType) => {
  const need =
    type.type === 'union' ||
    type.type === 'intersection' ||
    type.type === 'conditional' ||
    isCallable(type)
  const inner = renderType(type)
  return need ? '(' + inner + ')' : inner
}

function renderType(type: BindingType): string {
  const args = type.typeArgs ?? []
  const undocumented: [string, Item][] = []
  if (type.properties)
    for (const [name, prop] of Object.entries(type.properties))
      if (isPublic(name) && !hasDescription(prop))
        undocumented.push([name, prop])

  switch (type.type) {
    case 'Function':
      return isCallable(type) ? 'fn' + fnType(type.signatures![0]!) : 'Function'
    case 'Array':
      return typeParens(args[0]!) + '[]'
    case 'ReadonlyArray':
      return 'readonly ' + typeParens(args[0]!) + '[]'
    case 'tuple':
      return '[' + args.map(renderType).join(', ') + ']'
    case 'union':
      return args.map(renderType).join(' | ')
    case 'intersection':
      return args.map(renderType).join(' & ')
    case 'indexed':
      return args
        .map((arg, i) => (i ? '[' + renderType(arg) + ']' : renderType(arg)))
        .join('')
    case 'conditional':
      return (
        renderType(args[0]!) +
        ' extends ' +
        renderType(args[1]!) +
        ' ? ' +
        renderType(args[2]!) +
        ' : ' +
        renderType(args[3]!)
      )
    case 'mapped':
      return (
        '{[' +
        (type.key!.name ?? '') +
        ' in ' +
        renderType(type.key!.implements![0]!) +
        ']: ' +
        renderType(args[0]!) +
        '}'
      )
    case 'keyof':
      return 'keyof ' + typeParens(args[0]!)
    case 'typeof':
      return 'typeof ' + typeParens(args[0]!)
  }

  if (undocumented.length || type.signatures) {
    const parts: string[] = []
    let head = ''
    if (type.signatures) {
      const sig = type.signatures[0]!
      head = (sig.type === 'constructor' ? 'new ' : '') + fnType(sig)
      if (undocumented.length) head += ', '
    }
    for (const [name, prop] of undocumented)
      parts.push(name + (prop.optional ? '?' : '') + ': ' + renderType(prop))
    const literal = '{' + head + parts.join(', ') + '}'
    return literal.length > maxLiteralLength ? '{…}' : literal
  }

  // getdocs-ts keeps only the types in the slots of a template literal.
  if (type.type === 'TemplateLiteral') return 'string'
  // An inline object type whose properties all have a description. The
  // properties are listed below the item.
  if (type.type === 'interface') return '{…}'
  if (type.type === 'Object' && args.length)
    return 'Record<string, ' + renderType(args[0]!) + '>'
  if (args.length)
    return type.type + '<' + args.map(renderType).join(', ') + '>'
  return type.type + typeParams(type)
}

type DefineInput = {
  item: Definable
  name: string
  static?: boolean
  abstract?: boolean
  depth?: number
}

function define({
  item,
  name,
  static: isStatic,
  abstract,
  depth = 0,
}: DefineInput): string {
  const sigs = item.signatures ?? []
  const id = item.id ?? ''
  const callable = isCallable(item)
  const isFn =
    !isStatic &&
    !abstract &&
    callable &&
    !item.optional &&
    sigs[0]!.type !== 'constructor' &&
    id.indexOf('.') < 0
  const isVar =
    !isStatic && !abstract && !callable && !item.optional && id.indexOf('.') < 0

  let out = ''
  if (isFn) {
    out += spaces(depth) + ' #### ' + name + ' `' + fnType(sigs[0]!) + '`'
  } else if (isVar) {
    out +=
      spaces(depth) +
      ' #### ' +
      name +
      ' `' +
      (item.type ? ': ' + renderType(item) : '') +
      '`'
  } else {
    out += spaces(depth) + ' * '
    if (abstract) out += '`abstract `'
    if (isStatic) out += '`static `'
    if (callable && !item.optional) {
      if (sigs[0]!.type === 'constructor') out += '`new `'
      out += '**`' + name + '`**`' + fnType(sigs[0]!) + '`'
    } else {
      out +=
        '**`' +
        name +
        '`**`' +
        (item.optional ? '?' : '') +
        (item.type ? ': ' + renderType(item) : '') +
        '`'
    }
  }

  for (const sig of sigs.slice(1)) {
    out += isFn ? '␤' : '\\␤'
    out +=
      spaces(depth + 3) +
      (sig.type === 'constructor' ? '`new `' : '') +
      '**`' +
      name +
      '`**`' +
      fnType(sig) +
      '`'
  }

  if (item.description) {
    out += isFn || isVar ? '␤' : '\\␤'
    out += indent(formatDescription(item.description), depth + 3)
  }
  out += '␤␤'

  for (const [propName, prop] of Object.entries(item.properties ?? {}))
    if (isPublic(propName) && hasDescription(prop))
      out += define({ item: prop, name: propName, depth: depth + 3 })

  const ownTypeParams = item.typeParams ?? []
  const paramLists: (readonly Param[])[] = [
    ...sigs.map((sig) => [...sig.params, ...ownTypeParams]),
    ownTypeParams,
  ]
  for (const params of paramLists)
    for (const param of params)
      if (hasDescription(param))
        out += define({
          item: param,
          name: String(param.name),
          depth: depth + 3,
        })

  for (const sig of sigs)
    if (sig.returns && hasDescription(sig.returns))
      out += define({ item: sig.returns, name: 'returns', depth: depth + 3 })

  return out
}

function renderClass(item: Item, name: string): string {
  let out = '#### '
  if (item.abstract) out += 'abstract '
  out += (item.kind === 'typealias' ? 'type' : item.kind) + ' ' + name
  if (item.typeParams) out += '`' + typeParams(item) + '`'
  // In a code span, the type arguments of the base are not read as HTML.
  if (item.extends) out += ' extends `' + renderType(item.extends) + '`'
  out += '␤␤'
  for (const impl of item.implements ?? [])
    out +=
      ' ' +
      (item.kind === 'interface' ? 'extends' : 'implements') +
      ' `' +
      renderType(impl) +
      '`'
  out += '␤␤'
  if (item.description) out += formatDescription(item.description) + '␤␤'
  if (item.construct) out += define({ item: item.construct, name })
  for (const [propName, prop] of Object.entries(item.instanceProperties ?? {}))
    if (isPublic(propName)) out += define({ item: prop, name: propName })
  for (const [propName, prop] of Object.entries(item.properties ?? {}))
    if (isPublic(propName))
      out += define({
        item: prop,
        name: propName,
        static: item.kind === 'class',
      })
  return out
}

function renderTypeAlias(item: Item, name: string): string {
  let out =
    ' #### type ' +
    name +
    '`' +
    typeParams(item) +
    ' = ' +
    renderType(item) +
    '`'
  if (item.description)
    out += '␤' + indent(formatDescription(item.description), 3)
  out += '␤␤'
  for (const [propName, prop] of Object.entries(item.properties ?? {}))
    if (hasDescription(prop))
      out += define({ item: prop, name: propName, depth: 3 })
  return out
}

function renderEnum(item: Item, name: string): string {
  let out = ' #### enum `' + name + '`'
  if (item.description)
    out += '␤' + indent(formatDescription(item.description), 3)
  for (const [memberName, member] of Object.entries(item.properties ?? {})) {
    out += '␤␤' + spaces(2) + ' * **`' + memberName + '`**'
    if (member.description)
      out += '\\␤' + indent(formatDescription(member.description), 5)
  }
  return out
}

function renderReexport(item: Item, name: string): string {
  let out = ' * re-export '
  if (name !== item.type) out += '`' + item.type + ' as` >>'
  return out + '**`' + name + '`**'
}

function renderItem(item: Item, name: string): string {
  if (
    item.kind === 'class' ||
    item.kind === 'interface' ||
    (item.kind === 'typealias' && item.type === 'Object')
  )
    return renderClass(item, name)
  if (item.kind === 'typealias') return renderTypeAlias(item, name)
  if (item.kind === 'enum') return renderEnum(item, name)
  if (item.kind === 'reexport') return renderReexport(item, name)
  return define({ item, name })
}

const placeholder = /(^|\n)@([\w$]+)(?=$|\n)/g

const renderPlaceholder = (items: Items, name: string) =>
  renderItem(items[name]!, name).replace(/[\n␤]{2}$/g, '\n')

// Finds the problems that make the template unusable.
export function checkTemplate(template: string, items: Items): string[] {
  const placed = new Set<string>()
  const problems: string[] = []
  for (const [, , name] of template.matchAll(placeholder)) {
    if (placed.has(name!))
      problems.push(`Item ${name} is included in doc template twice`)
    if (!items[name!])
      problems.push(`Unknown item ${name} included in doc template`)
    placed.add(name!)
  }
  for (const name of Object.keys(items))
    if (!placed.has(name))
      problems.push(`Item ${name} is missing from the doc template`)
  return problems
}

// Replaces each `@name` line of the template with the rendered item.
export function renderTemplate(template: string, items: Items): string {
  return template
    .replace(
      placeholder,
      (_, before: string, name: string) =>
        before + renderPlaceholder(items, name)
    )
    .replace(/␤/g, '\n')
}
