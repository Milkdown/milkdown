// @vitest-environment node
import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  editorViewCtx,
  parserCtx,
  preserveSourceCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown, outline } from '@milkdown/utils'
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

// The heading ids come from a plugin view, which never runs without an
// editor view, so the outline has empty ids.
describe('macros without a view', () => {
  function createEditor(defaultValue: string, preserveSource = false) {
    return Editor.make()
      .enableView(false)
      .config((ctx) => {
        ctx.set(defaultValueCtx, defaultValue)
        ctx.set(preserveSourceCtx, preserveSource)
      })
      .use(commonmark)
      .use(gfm)
      .create()
  }

  it('reads the markdown and the outline', async () => {
    const editor = await createEditor(markdown)

    expect(editor.action(getMarkdown())).toBe(markdown)
    expect(editor.action(getMarkdown({ from: 0, to: 7 }))).toBe('# Title\n')
    expect(editor.action(outline())).toEqual([
      { text: 'Title', level: 1, id: '' },
    ])

    await editor.destroy()
  })

  it('gives the source back byte for byte', async () => {
    const source = `Title
=====

Some __strong__ and _emphasis_.

- [ ] todo
+ [x] done

|a|b|
|-|:-:|
|1|2|

## Second ##
`
    const editor = await createEditor(source, true)

    expect(editor.action(getMarkdown())).toBe(source)
    expect(editor.action(outline())).toEqual([
      { text: 'Title', level: 1, id: '' },
      { text: 'Second', level: 2, id: '' },
    ])

    await editor.destroy()
  })
})
