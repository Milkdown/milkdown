// @vitest-environment node
import type { MilkdownPlugin } from '@milkdown/ctx'

import { defaultValueCtx, Editor, editorStateCtx } from '@milkdown/core'
import * as commonmark from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import * as gfm from '..'

const markdown = `# Title

Some **strong**, _emphasis_, \`code\`, [a link](https://example.com) and ~~deleted~~ text.

- [ ] todo
- [x] done

1) one
2) two

| a |  b  |
| - | :-: |
| 1 |  2  |
`

const sameMembers = (
  a: readonly MilkdownPlugin[],
  b: readonly MilkdownPlugin[]
) => a.length === b.length && new Set([...a, ...b]).size === a.length

describe('the parts of a preset', () => {
  it('make up the commonmark preset', () => {
    const { schema, inputRules, markInputRules, commands, keymap } = commonmark
    const { remarkPlugins, prosePlugins, plugins } = commonmark
    expect(sameMembers(plugins, [...remarkPlugins, ...prosePlugins])).toBe(true)
    expect(
      sameMembers(
        commonmark.commonmark,
        [schema, inputRules, markInputRules, commands, keymap, plugins].flat()
      )
    ).toBe(true)
  })

  it('make up the gfm preset', () => {
    const { schema, inputRules, markInputRules, pasteRules } = gfm
    const { commands, keymap, remarkPlugins, prosePlugins, plugins } = gfm
    expect(sameMembers(plugins, [...remarkPlugins, ...prosePlugins])).toBe(true)
    expect(
      sameMembers(
        gfm.gfm,
        [
          schema,
          inputRules,
          markInputRules,
          pasteRules,
          commands,
          keymap,
          plugins,
        ].flat()
      )
    ).toBe(true)
  })

  it('have frozen lists for the two kinds of plugins', () => {
    for (const part of [
      commonmark.remarkPlugins,
      commonmark.prosePlugins,
      gfm.remarkPlugins,
      gfm.prosePlugins,
    ])
      expect(Object.isFrozen(part)).toBe(true)
  })

  it('read and write markdown with the schema and the remark plugins only', async () => {
    const editor = await Editor.make()
      .enableView(false)
      .config((ctx) => {
        ctx.set(defaultValueCtx, markdown)
      })
      .use(commonmark.schema)
      .use(commonmark.remarkPlugins)
      .use(gfm.schema)
      .use(gfm.remarkPlugins)
      .create()

    try {
      const types = new Set<string>()
      editor.ctx.get(editorStateCtx).doc.descendants((node) => {
        types.add(node.type.name)
      })
      expect([...types]).toEqual(
        expect.arrayContaining(['heading', 'ordered_list', 'table_cell'])
      )
      expect(editor.action(getMarkdown())).toBe(markdown)
    } finally {
      await editor.destroy()
    }
  })
})
