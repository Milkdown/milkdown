import { describe, expect, it } from 'vitest'

import type { Item } from '../getdocs'

import { checkTemplate, renderTemplate } from '../render'

const variable = (id: string, item: Partial<Item>): Item => ({
  kind: 'variable',
  id,
  type: 'any',
  ...item,
})

describe('renderTemplate', () => {
  it('replaces a placeholder with the item', () => {
    const items = { answer: variable('answer', { type: 'number' }) }
    expect(renderTemplate('# Title\n\n@answer\n', items)).toBe(
      '# Title\n\n #### answer `: number`\n\n'
    )
  })

  it('shows the type arguments of a type reference', () => {
    const items = {
      editorCtx: variable('editorCtx', {
        type: 'SliceType',
        typeArgs: [{ type: 'Editor' }, { type: '"editor"' }],
      }),
    }
    expect(renderTemplate('@editorCtx', items)).toContain(
      '`: SliceType<Editor, "editor">`'
    )
  })

  it('shows an object with an index signature as a record', () => {
    const items = {
      attrs: variable('attrs', {
        type: 'Object',
        typeArgs: [{ type: 'string' }],
      }),
    }
    expect(renderTemplate('@attrs', items)).toContain(
      '`: Record<string, string>`'
    )
  })

  it('does not escape HTML in a code span', () => {
    const items = {
      make: variable('make', {
        type: 'Function',
        signatures: [
          {
            type: 'function',
            params: [],
            typeParams: [
              {
                kind: 'typeparam',
                id: 'make^T',
                name: 'T',
                type: 'typeparam',
                default: 'Record<string, unknown>',
              },
            ],
            returns: { type: 'T' },
          },
        ],
      }),
    }
    const markdown = renderTemplate('@make', items)
    expect(markdown).toContain('`<T = Record<string, unknown>>() → T`')
    expect(markdown).not.toContain('&lt;')
  })

  it('uses no non-breaking space', () => {
    const items = {
      run: variable('run', {
        type: 'Function',
        signatures: [
          {
            type: 'function',
            params: [
              { kind: 'parameter', id: 'run^a', name: 'a', type: 'string' },
            ],
            returns: { type: 'boolean' },
          },
        ],
      }),
    }
    const markdown = renderTemplate('@run', items)
    expect(markdown).toContain('`(a: string) → boolean`')
    expect(markdown).not.toContain('\u00a0')
  })

  it('shows a Function type without a call signature by its name', () => {
    const fn = { type: 'Function' }
    const items = {
      handler: variable('handler', fn),
      register: variable('register', {
        type: 'Function',
        signatures: [
          {
            type: 'function',
            params: [
              { kind: 'parameter', id: 'register^cb', name: 'cb', ...fn },
              {
                kind: 'parameter',
                id: 'register^rest',
                name: 'rest',
                type: 'Array',
                typeArgs: [fn],
              },
            ],
          },
        ],
      }),
      Store: {
        kind: 'class',
        id: 'Store',
        type: 'class',
        instanceProperties: {
          onChange: variable('Store.onChange', { ...fn, optional: true }),
        },
      } satisfies Item,
    }
    const markdown = renderTemplate('@handler\n@register\n@Store', items)
    expect(markdown).toContain(' #### handler `: Function`')
    expect(markdown).toContain(
      ' #### register `(cb: Function, rest: Function[])`'
    )
    expect(markdown).toContain(' * **`onChange`**`?: Function`')
  })

  it('turns the JSDoc tags of a description into text', () => {
    const items = {
      oldCtx: variable('oldCtx', {
        description: '@deprecated\nUse `newCtx` instead.\n@default `1`',
      }),
    }
    const markdown = renderTemplate('@oldCtx', items)
    expect(markdown).toContain('**Deprecated.** Use `newCtx` instead.')
    expect(markdown).toContain('Default: ``1``.')
    expect(markdown).not.toContain('@deprecated')
  })

  it('leaves out the private members of a class', () => {
    const items = {
      Store: {
        kind: 'class',
        id: 'Store',
        type: 'class',
        instanceProperties: {
          '#cache': variable('Store.#cache', { type: 'string' }),
          size: variable('Store.size', { type: 'number' }),
        },
      } satisfies Item,
    }
    const markdown = renderTemplate('@Store', items)
    expect(markdown).toContain('**`size`**')
    expect(markdown).not.toContain('#cache')
  })

  it('puts the base of a class in a code span', () => {
    const items = {
      ParserState: {
        kind: 'class',
        id: 'ParserState',
        type: 'class',
        extends: { type: 'Stack', typeArgs: [{ type: 'Node' }] },
      } satisfies Item,
    }
    expect(renderTemplate('@ParserState', items)).toContain(
      '#### class ParserState extends `Stack<Node>`'
    )
  })

  it('shows a long inline object type as {…}', () => {
    const properties: Record<string, Item> = {}
    for (let i = 0; i < 20; i++)
      properties[`key${i}`] = variable(`locale.key${i}`, { type: 'string' })
    const items = {
      locale: variable('locale', { type: 'Object', properties }),
    }
    expect(renderTemplate('@locale', items)).toContain('`: {…}`')
  })
})

describe('checkTemplate', () => {
  const items = {
    a: variable('a', {}),
    b: variable('b', {}),
  }

  it('finds no problem in a complete template', () => {
    expect(checkTemplate('@a\n@b', items)).toEqual([])
  })

  it('finds a missing, a duplicate and an unknown item', () => {
    expect(checkTemplate('@a\n@a\n@c', items)).toEqual([
      'Item a is included in doc template twice',
      'Unknown item c included in doc template',
      'Item b is missing from the doc template',
    ])
  })
})
