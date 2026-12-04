// @vitest-environment node
import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  editorViewCtx,
  parserCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it } from 'vitest'

import { gfm } from '..'

const markdown = `# Title

Some **strong**, *emphasis*, \`code\` and ~~deleted~~ text.

* [ ] todo
* [x] done

| a |  b  |
| - | :-: |
| 1 |  2  |
`

describe('commonmark and gfm without a view', () => {
  it('round-trips a document with no DOM', async () => {
    expect(typeof document).toBe('undefined')

    const editor = await Editor.make()
      .enableView(false)
      .config((ctx) => {
        ctx.set(defaultValueCtx, markdown)
      })
      .use(commonmark)
      .use(gfm)
      .create()

    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)

      const schema = ctx.get(schemaCtx)
      expect(schema.nodes.table).toBeDefined()
      expect(schema.marks.strike_through).toBeDefined()

      const { doc } = ctx.get(editorStateCtx)
      const types: string[] = []
      doc.descendants((node) => {
        types.push(node.type.name)
      })
      expect(types).toEqual(
        expect.arrayContaining(['heading', 'list_item', 'table', 'table_cell'])
      )
      const tasks: unknown[] = []
      doc.descendants((node) => {
        if (node.type.name === 'list_item') tasks.push(node.attrs.checked)
      })
      expect(tasks).toEqual([false, true])

      const serializer = ctx.get(serializerCtx)
      expect(serializer(doc)).toBe(markdown)

      const parsed = ctx.get(parserCtx)(markdown)
      expect(parsed.eq(doc)).toBe(true)
    })

    await editor.destroy()
  })
})
