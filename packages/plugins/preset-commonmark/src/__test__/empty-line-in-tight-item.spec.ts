import type { Node } from '@milkdown/prose/model'

import {
  editorViewCtx,
  parserCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, remarkPreserveEmptyLinePlugin } from '..'
import { roundTrip, withEditor } from './test-utils'

type Json = {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  content?: Json[]
}

const paragraph = (text?: string): Json => ({
  type: 'paragraph',
  content: text ? [{ type: 'text', text }] : undefined,
})
const code: Json = {
  type: 'code_block',
  content: [{ type: 'text', text: 'c' }],
}
const tightItem = (...content: Json[]): Json => ({
  type: 'doc',
  content: [
    {
      type: 'bullet_list',
      attrs: { spread: false, marker: '*' },
      content: [{ type: 'list_item', attrs: { spread: false }, content }],
    },
  ],
})

// Markdown has no tight item with a blank line in it, so an item that
// needs one reads back as a loose item.
const loosened = (json: Json): Json => ({
  ...json,
  attrs:
    json.type === 'list_item' ? { ...json.attrs, spread: true } : json.attrs,
  content: json.content?.map(loosened),
})

// The `<br />` placeholder of an empty paragraph starts an HTML block
// when it is alone on a line. That block ends at a blank line only, so
// in a tight item it takes the block on the next line with it.
describe('empty paragraph before a block in a tight list item', () => {
  const cases = [
    '* ```js\n  code\n  ```\n',
    '1. ```\n   code\n   ```\n2. b\n',
    '- ***\n',
    '* * a\n',
    '* > a\n',
    '> * ```\n>   code\n>   ```\n',
  ]

  cases.forEach((markdown) => {
    it(`should write ${JSON.stringify(markdown)} without a placeholder`, async () => {
      expect(await roundTrip(markdown)).toBe(markdown)
    })

    it(`should keep the document stable for ${JSON.stringify(markdown)}`, async () => {
      await withEditor(markdown, (editor) => {
        const doc = editor.ctx.get(editorViewCtx).state.doc
        const output = editor.action(getMarkdown())
        const reparsed = editor.ctx.get(parserCtx)(output)
        expect(
          reparsed.eq(doc),
          `serialized to ${JSON.stringify(output)}`
        ).toBe(true)
      })
    })
  })

  // The parser gives a heading no id, so compare the text only.
  it('should write an item that starts with a heading without a placeholder', async () => {
    expect(await roundTrip('* # h\n')).toBe('* # h\n')
  })

  it.each([
    '* <br />\n',
    '* <br />\n\n  b\n',
    '* <br />\n\n  * <br />\n',
    '* a\n  ```\n  c\n  ```\n',
  ])('should not change %j', async (markdown) => {
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  const serialized = (
    json: Json,
    check: (output: string, doc: Node, reparsed: Node) => void
  ) =>
    withEditor('', (editor) => {
      const schema = editor.ctx.get(schemaCtx)
      const output = editor.ctx.get(serializerCtx)(schema.nodeFromJSON(json))
      check(
        output,
        schema.nodeFromJSON(loosened(json)),
        editor.ctx.get(parserCtx)(output)
      )
    })

  it.each([
    [
      'after the first paragraph',
      [paragraph('a'), paragraph(), code],
      '* a\n\n  <br />\n\n  ```\n  c\n  ```\n',
    ],
    [
      'after another empty paragraph',
      [paragraph(), paragraph(), code],
      '* <br />\n\n  <br />\n\n  ```\n  c\n  ```\n',
    ],
    [
      'between two blocks',
      [paragraph('a'), code, paragraph(), code],
      '* a\n  ```\n  c\n  ```\n  <br />\n\n  ```\n  c\n  ```\n',
    ],
  ])('should keep the block %s', async (_, content, expected) => {
    await serialized(tightItem(...content), (output, loose, reparsed) => {
      expect(output).toBe(expected)
      expect(reparsed.eq(loose), reparsed.toString()).toBe(true)
    })
  })

  it('should keep an empty paragraph before a paragraph', async () => {
    await serialized(
      tightItem(paragraph(), paragraph('b')),
      (output, loose, reparsed) => {
        expect(output).toBe('* <br />\n\n  b\n')
        expect(reparsed.eq(loose), reparsed.toString()).toBe(true)
      }
    )
  })
})

// Without the plugin an empty paragraph writes no node, so there is no
// placeholder to keep away from the next block.
describe('empty paragraph before a block, without remarkPreserveEmptyLinePlugin', () => {
  const preset = commonmark.filter(
    (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
  )

  it.each(['* ```js\n  code\n  ```\n', '- ***\n', '* * a\n'])(
    'should write %j unchanged',
    async (markdown) => {
      await withEditor(
        markdown,
        (editor) => {
          const doc = editor.ctx.get(editorViewCtx).state.doc
          const output = editor.action(getMarkdown())
          expect(output).toBe(markdown)
          expect(editor.ctx.get(parserCtx)(output).eq(doc)).toBe(true)
        },
        preset
      )
    }
  )

  it('should still write the item unchanged once the plugin is removed', async () => {
    await withEditor('* ```js\n  code\n  ```\n', async (editor) => {
      expect(editor.action(getMarkdown())).toBe('* ```js\n  code\n  ```\n')
      await editor.remove(remarkPreserveEmptyLinePlugin)
      expect(editor.action(getMarkdown())).toBe('* ```js\n  code\n  ```\n')
    })
  })

  // An empty paragraph at the start of an item used to write `1.` and a
  // blank line. A list item that starts with a blank line followed by
  // another blank line is empty, so the rest of the list became a
  // paragraph after a reload.
  it.each(['1. a\n2. b\n', '* a\n* b\n'])(
    'should keep the list of %j after Enter at the start of an item',
    async (markdown) => {
      await withEditor(
        markdown,
        (editor) => {
          const view = editor.ctx.get(editorViewCtx)
          const { paragraph } = view.state.schema.nodes
          // Position 2 is the start of the first paragraph in the first item.
          view.dispatch(view.state.tr.insert(2, paragraph!.create()))
          const doc = view.state.doc
          expect(doc.firstChild!.firstChild!.childCount).toBe(2)

          const output = editor.action(getMarkdown())
          expect(output).toBe(markdown)
          const reparsed = editor.ctx.get(parserCtx)(output)
          expect(reparsed.childCount).toBe(1)
          expect(reparsed.firstChild!.childCount).toBe(2)
          expect(reparsed.textContent).toBe('ab')
        },
        preset
      )
    }
  )
})
