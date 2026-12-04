import type { Plugin } from 'vite'

import MagicString from 'magic-string'

// The factories that only build a plugin, a slice or a timer. Calling one
// changes nothing else, so a bundler may drop the call when nobody reads the
// result.
const pureFactories = new Set([
  '$command',
  '$commandAsync',
  '$ctx',
  '$inputRule',
  '$inputRuleAsync',
  '$mark',
  '$markAsync',
  '$markAttr',
  '$markSchema',
  '$node',
  '$nodeAsync',
  '$nodeAttr',
  '$nodeSchema',
  '$pasteRule',
  '$pasteRuleAsync',
  '$prose',
  '$proseAsync',
  '$remark',
  '$shortcut',
  '$shortcutAsync',
  '$useKeymap',
  '$view',
  '$viewAsync',
  'createSlice',
  'createTimer',
  'withMeta',
])

// Methods of a plugin that return a new plugin.
const pureMethods = new Set(['extendSchema'])

const annotation = '/* @__PURE__ */ '

interface Node {
  type: string
  start: number
  end: number
  [key: string]: any
}

function isPureCall(node: Node | null): node is Node {
  if (node?.type !== 'CallExpression') return false

  const callee: Node = node.callee
  if (callee.type === 'Identifier') return pureFactories.has(callee.name)
  if (callee.type !== 'MemberExpression' || callee.computed) return false

  const method: string = callee.property.name
  // `[schema, commands].flat()`, the way presets compose their plugins.
  if (callee.object.type === 'ArrayExpression') return method === 'flat'
  return pureMethods.has(method)
}

// The identifier that `a`, `a.b` or `a.b.c` starts from.
function rootName(node: Node): string | undefined {
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression' && !node.computed)
    return rootName(node.object)
  return undefined
}

// True when evaluating the node reads no binding, so it can move freely.
function isStatic(node: Node | null): boolean {
  if (!node) return false
  if (node.type === 'Literal') return true
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0
  if (node.type === 'ArrayExpression') return node.elements.every(isStatic)
  if (node.type === 'ObjectExpression')
    return node.properties.every(
      (property: Node) =>
        property.type === 'Property' &&
        !property.computed &&
        isStatic(property.value)
    )
  return false
}

// The plugin a statement labels: `withMeta(plugin.ctx, {…})` or
// `plugin.meta = {…}`.
function metaTarget(statement: Node): string | undefined {
  if (statement.type !== 'ExpressionStatement') return undefined

  const expression: Node = statement.expression
  if (
    expression.type === 'CallExpression' &&
    expression.callee.type === 'Identifier' &&
    expression.callee.name === 'withMeta' &&
    expression.arguments.length === 2 &&
    isStatic(expression.arguments[1])
  )
    return rootName(expression.arguments[0])

  if (
    expression.type === 'AssignmentExpression' &&
    expression.operator === '=' &&
    expression.left.type === 'MemberExpression' &&
    !expression.left.computed &&
    expression.left.property.name === 'meta' &&
    isStatic(expression.right)
  )
    return rootName(expression.left.object)

  return undefined
}

function annotate(call: Node, code: MagicString) {
  code.appendLeft(call.start, annotation)
  for (const argument of call.arguments as Node[])
    if (isPureCall(argument)) annotate(argument, code)
}

/// Make the plugins a module defines at its top level tree-shakable.
///
/// A plugin is defined by a factory call, and usually labelled afterwards:
///
/// ```ts
/// export const paragraphAttr = $nodeAttr('paragraph')
/// withMeta(paragraphAttr, { displayName: 'Attr<paragraph>' })
/// ```
///
/// A bundler has to keep both statements, because it cannot know that the
/// factory is pure or that the label only touches the new plugin. This marks
/// the call as pure and moves the labels next to it:
///
/// ```ts
/// export const paragraphAttr = /* @__PURE__ */ (() => {
///   const paragraphAttr = $nodeAttr('paragraph')
///   withMeta(paragraphAttr, { displayName: 'Attr<paragraph>' })
///   return paragraphAttr
/// })()
/// ```
export function markPure(code: string, program: Node) {
  const output = new MagicString(code)
  const body: Node[] = program.body

  const labels = new Map<string, Node[]>()
  for (const statement of body) {
    const target = metaTarget(statement)
    if (!target) continue
    labels.set(target, [...(labels.get(target) ?? []), statement])
  }

  let changed = false
  for (const statement of body) {
    const declaration: Node | null =
      statement.type === 'ExportNamedDeclaration'
        ? statement.declaration
        : statement
    if (declaration?.type !== 'VariableDeclaration') continue
    if (declaration.kind !== 'const' || declaration.declarations.length !== 1)
      continue

    const { id, init } = declaration.declarations[0] as Node
    if (id.type !== 'Identifier' || !init) continue

    // A plugin is either built by a factory or written out as a function.
    const isFunction =
      init.type === 'ArrowFunctionExpression' ||
      init.type === 'FunctionExpression'
    if (!isFunction && !isPureCall(init)) continue

    const own = labels.get(id.name)
    if (!own) {
      if (isFunction) continue
      annotate(init, output)
      changed = true
      continue
    }

    changed = true

    output.appendLeft(init.start, `${annotation}(() => { const ${id.name} = `)
    const moved = own.map((label) => code.slice(label.start, label.end))
    output.appendRight(
      init.end,
      `;\n${moved.join('\n')}\nreturn ${id.name}; })()`
    )
    for (const label of own) output.remove(label.start, label.end)
  }

  return changed ? output : undefined
}

export function pureFactoriesPlugin(): Plugin {
  return {
    name: 'milkdown:pure-factories',
    enforce: 'post',
    apply: 'build',
    transform(code, id) {
      const [path = ''] = id.split('?')
      if (!/\.[cm]?[jt]sx?$/.test(path) || path.includes('node_modules'))
        return null

      const output = markPure(code, this.parse(code) as unknown as Node)
      if (!output) return null

      return {
        code: output.toString(),
        map: output.generateMap({ hires: true }),
      }
    },
  }
}
