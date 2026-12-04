import { parseAst } from 'vite'
import { describe, expect, it } from 'vitest'

import { markPure } from '../pure'

const imports = `import { $ctx, $nodeSchema } from '@milkdown/utils'
import { withMeta } from './with-meta'
`

// The modules under test import the factories from Milkdown.
function run(code: string) {
  const source = imports + code
  return markPure(source, parseAst(source) as never)
    ?.toString()
    .slice(imports.length)
}

function runWithout(code: string) {
  return markPure(code, parseAst(code) as never)?.toString()
}

// Run the output with stand-ins for the factories and read a binding back.
function evaluate(code: string, binding: string) {
  const prelude = `
    const $ctx = (value, name) => ({ name, value });
    const $nodeSchema = (id) => ({ id, ctx: {}, node: {} });
    const withMeta = (plugin, meta) => Object.assign(plugin, { meta });
  `
  // oxlint-disable-next-line typescript/no-implied-eval
  return new Function(`${prelude}${code}; return ${binding}`)()
}

describe('markPure', () => {
  it('marks a factory call as pure', () => {
    expect(run(`export const a = $ctx({}, 'a')`)).toBe(
      `export const a = /* @__PURE__ */ $ctx({}, 'a')`
    )
  })

  it('marks a factory call that is an argument of another', () => {
    expect(run(`const a = withMeta($ctx({}, 'a'), { displayName: 'A' })`)).toBe(
      `const a = /* @__PURE__ */ withMeta(/* @__PURE__ */ $ctx({}, 'a'), { displayName: 'A' })`
    )
  })

  it('marks a composed list', () => {
    expect(run(`const all = [a, b].flat()`)).toBe(
      `const all = /* @__PURE__ */ [a, b].flat()`
    )
    expect(run(`const all = [a, load()].flat()`)).toBe(undefined)
  })

  it('leaves a function that only shares the name of a factory', () => {
    expect(runWithout(`const a = $ctx({}, 'a')`)).toBe(undefined)
    expect(
      runWithout(`import { $ctx } from 'somewhere'; const a = $ctx({}, 'a')`)
    ).toBe(undefined)
    expect(runWithout(`function $ctx() {}; const a = $ctx({}, 'a')`)).toBe(
      undefined
    )
  })

  it('leaves a method that runs its argument', () => {
    expect(run(`const b = a.extendSchema((prev) => prev)`)).toBe(undefined)
  })

  it('keeps the labels in place when an argument does something', () => {
    const output = run(`
      const a = $ctx(register(), 'a')
      withMeta(a, { displayName: 'A' })
    `)!

    expect(output).toContain(`const a = /* @__PURE__ */ $ctx(register(), 'a')`)
    expect(output).toContain(`\n      withMeta(a, { displayName: 'A' })`)
    expect(output).not.toContain('(() => {')
  })

  it('leaves other calls and plain values alone', () => {
    expect(run(`const a = setup(); const b = 1; let c = $ctx({}, 'c')`)).toBe(
      undefined
    )
  })

  it('moves the labels of a plugin next to its definition', () => {
    const output = run(`
      export const a = $nodeSchema('a')
      function helper() {}
      const b = $ctx({}, 'b')
      withMeta(b, { displayName: 'B' })
      withMeta(a.ctx, { displayName: 'Ctx<a>' })
      withMeta(a.node, { displayName: 'Node<a>', group: 'A' })
    `)!

    expect(output).toContain('export const a = /* @__PURE__ */ (() => {')
    expect(output).toContain('const b = /* @__PURE__ */ (() => {')
    // No label is left at the top level.
    expect(output).not.toMatch(/^ {6}withMeta/m)

    const a = evaluate(output.replace('export ', ''), 'a')
    expect(a.id).toBe('a')
    expect(a.ctx.meta).toEqual({ displayName: 'Ctx<a>' })
    expect(a.node.meta).toEqual({ displayName: 'Node<a>', group: 'A' })
  })

  it('moves a meta assignment and the label of a function plugin', () => {
    const output = run(`
      const config = $ctx({}, 'config')
      config.meta = { package: 'p', displayName: 'Ctx<config>' }
      const plugin = (ctx) => () => {}
      withMeta(plugin, { displayName: 'Plugin' })
    `)!

    expect(output.match(/\/\* @__PURE__ \*\/ \(\(\) => \{/g)).toHaveLength(2)
    expect(evaluate(output, 'config').meta.displayName).toBe('Ctx<config>')
    expect(evaluate(output, 'plugin').meta.displayName).toBe('Plugin')
  })

  it('keeps a label in place when a statement comes before it', () => {
    const output = run(`
      const plugin = (ctx) => () => {}
      plugin.ctx = $ctx({}, 'config')
      withMeta(plugin.ctx, { displayName: 'Config' })
    `)

    expect(output).toBe(undefined)
  })

  it('moves only the labels before a statement that runs code', () => {
    const output = run(`
      const a = $nodeSchema('a')
      withMeta(a.node, { displayName: 'Node<a>' })
      a.ctx = $ctx({}, 'replaced')
      withMeta(a.ctx, { displayName: 'Ctx<a>' })
    `)!

    const a = evaluate(output, 'a')
    expect(a.node.meta).toEqual({ displayName: 'Node<a>' })
    expect(a.ctx.name).toBe('replaced')
    expect(a.ctx.meta).toEqual({ displayName: 'Ctx<a>' })
  })

  it('treats withMeta as pure only around a new plugin', () => {
    const code = `
      const a = $ctx({}, 'a')
      const labelled = withMeta(a, { displayName: 'First' })
      withMeta(a, { displayName: 'Second' })
    `
    const output = run(code)!

    // The call that writes to \`a\` is not marked, and the label after it
    // stays behind it.
    expect(output).toContain(`const labelled = withMeta(a,`)
    expect(output).not.toContain('(() => {')
    expect(evaluate(output, 'a').meta.displayName).toBe('Second')
  })

  it('keeps a label in place behind a label on an alias', () => {
    const output = run(`
      const a = $ctx({}, 'a')
      const alias = a
      withMeta(alias, { displayName: 'First' })
      withMeta(a, { displayName: 'Second' })
    `)!

    expect(output).not.toContain('(() => {')
    expect(evaluate(output, 'a').meta.displayName).toBe('Second')
  })

  it('keeps a label in place when its value reads a binding', () => {
    const code = `
      const a = $ctx({}, 'a')
      const name = 'A'
      withMeta(a, { displayName: name })
    `
    const output = run(code)!

    expect(output).toContain(`const a = /* @__PURE__ */ $ctx({}, 'a')`)
    expect(output).toContain(`\n      withMeta(a, { displayName: name })`)
  })
})
