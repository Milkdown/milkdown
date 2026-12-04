import type { Plugin } from 'vite'

import MagicString from 'magic-string'

// The factories that only build a plugin, a slice or a timer. Calling one
// changes nothing else, so a bundler may drop the call when nobody reads the
// result. A name only counts when the module imports it from Milkdown, see
// `milkdownImports`.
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

const annotation = '/* @__PURE__ */ '

interface Node {
  type: string
  start: number
  end: number
  [key: string]: any
}

// The local names a module imports from a Milkdown package or from a file
// next to it. A function that merely shares its name with a factory, defined
// in the module or imported from elsewhere, is not one of them.
function milkdownImports(program: Node): Set<string> {
  const names = new Set<string>()
  for (const statement of program.body as Node[]) {
    if (statement.type !== 'ImportDeclaration') continue

    const source: string = statement.source.value
    if (!source.startsWith('@milkdown/') && !source.startsWith('.')) continue

    for (const specifier of statement.specifiers as Node[])
      names.add(specifier.local.name)
  }
  return names
}

function isPureCall(node: Node | null, imports: Set<string>): node is Node {
  if (node?.type !== 'CallExpression') return false

  const callee: Node = node.callee
  if (callee.type === 'Identifier') {
    if (!pureFactories.has(callee.name) || !imports.has(callee.name))
      return false
    if (callee.name !== 'withMeta') return true

    // `withMeta` writes to its first argument. That is only invisible when
    // the argument is a plugin the same expression creates.
    return (
      node.arguments.length === 2 &&
      isPureCall(node.arguments[0], imports) &&
      isStatic(node.arguments[1])
    )
  }

  // `[schema, commands].flat()`, the way presets compose their plugins.
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.name === 'flat' &&
    callee.object.type === 'ArrayExpression' &&
    node.arguments.length === 0 &&
    callee.object.elements.every(
      (item: Node | null) => item?.type === 'Identifier'
    )
  )
}

// True when evaluating the node does nothing a program could observe, so it
// may disappear together with the call it is an argument of. A function is
// only created here, not called. Reading a property may run a getter, so that
// does not count.
function isDiscardable(node: Node | null, imports: Set<string>): boolean {
  if (!node) return false
  if (isStatic(node) || node.type === 'Identifier') return true
  if (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression'
  )
    return true
  if (node.type === 'ArrayExpression')
    return node.elements.every((item: Node | null) =>
      isDiscardable(item, imports)
    )
  if (node.type === 'ObjectExpression')
    return node.properties.every(
      (property: Node) =>
        property.type === 'Property' &&
        !property.computed &&
        isDiscardable(property.value, imports)
    )
  if (isPureCall(node, imports))
    return node.arguments.every((argument: Node) =>
      isDiscardable(argument, imports)
    )
  return false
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
function metaTarget(statement: Node, imports: Set<string>): string | undefined {
  if (statement.type !== 'ExpressionStatement') return undefined

  const expression: Node = statement.expression
  if (
    expression.type === 'CallExpression' &&
    expression.callee.type === 'Identifier' &&
    expression.callee.name === 'withMeta' &&
    imports.has('withMeta') &&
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

// The constant a statement defines as a new plugin: the result of a factory
// or a function. No other name refers to that value yet.
function definedPlugin(
  statement: Node,
  imports: Set<string>
): { id: Node; init: Node; isFunction: boolean } | undefined {
  const declaration: Node | null =
    statement.type === 'ExportNamedDeclaration'
      ? statement.declaration
      : statement
  if (declaration?.type !== 'VariableDeclaration') return undefined
  if (declaration.kind !== 'const' || declaration.declarations.length !== 1)
    return undefined

  const { id, init } = declaration.declarations[0] as Node
  if (id.type !== 'Identifier' || !init) return undefined

  const isFunction =
    init.type === 'ArrowFunctionExpression' ||
    init.type === 'FunctionExpression'
  if (!isFunction && !isPureCall(init, imports)) return undefined

  return { id, init, isFunction }
}

// True when running the statement cannot change a plugin that an earlier
// statement defined: it declares a function, or a constant whose value is
// safe to drop, or it labels a plugin of its own. A label on any other name
// may reach the same plugin through an alias.
function isInert(
  statement: Node,
  imports: Set<string>,
  plugins: Set<string>
): boolean {
  const target = metaTarget(statement, imports)
  if (target) return plugins.has(target)

  const declaration: Node | null =
    statement.type === 'ExportNamedDeclaration'
      ? statement.declaration
      : statement
  if (declaration?.type === 'FunctionDeclaration') return true
  if (declaration?.type !== 'VariableDeclaration') return false

  return declaration.declarations.every(
    (item: Node) =>
      item.id.type === 'Identifier' && isDiscardable(item.init, imports)
  )
}

function annotate(call: Node, code: MagicString, imports: Set<string>) {
  code.appendLeft(call.start, annotation)
  for (const argument of call.arguments as Node[])
    if (isPureCall(argument, imports)) annotate(argument, code, imports)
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
///
/// A bundler keeps the arguments of a pure call that do something, but it
/// drops the whole wrapper. So the labels only move when every argument of
/// the factory is safe to drop as well, and a label stays in place when a
/// statement that runs code stands between it and the definition.
export function markPure(code: string, program: Node) {
  const output = new MagicString(code)
  const body: Node[] = program.body
  const imports = milkdownImports(program)

  const plugins = new Set<string>()
  for (const statement of body) {
    const plugin = definedPlugin(statement, imports)
    if (plugin) plugins.add(plugin.id.name)
  }

  let changed = false
  for (const [index, statement] of body.entries()) {
    const plugin = definedPlugin(statement, imports)
    if (!plugin) continue
    const { id, init, isFunction } = plugin

    // Only the labels that no statement can get in the way of. One that
    // comes after a statement that runs code stays where it is, because that
    // statement may set what the label reads, such as `plugin.ctx`.
    const own: Node[] = []
    for (const next of body.slice(index + 1)) {
      if (!isInert(next, imports, plugins)) break
      if (metaTarget(next, imports) === id.name) own.push(next)
    }

    const canWrap = isFunction || isDiscardable(init, imports)
    if (!own.length || !canWrap) {
      if (isFunction) continue
      annotate(init, output, imports)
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
