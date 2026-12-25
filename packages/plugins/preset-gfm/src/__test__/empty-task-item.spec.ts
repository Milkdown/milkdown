import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  parserCtx,
} from '@milkdown/core'
import {
  commonmark,
  remarkPreserveEmptyLinePlugin,
} from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { gfm } from '..'

const withoutPlaceholder = commonmark.filter(
  (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
)

// Remove the text of the first paragraph in the first item. Get the
// markdown of the result, and the `checked` attribute of each item after
// the markdown is read back.
async function emptyFirstParagraph(markdown: string, preset: MilkdownPlugin[]) {
  const editor = await Editor.make()
    .enableView(false)
    .config((ctx) => ctx.set(defaultValueCtx, markdown))
    .use(preset)
    .use(gfm)
    .create()

  return editor.action((ctx) => {
    let state = ctx.get(editorStateCtx)
    const $pos = state.doc.resolve(3)
    expect($pos.parent.type.name).toBe('paragraph')
    state = state.apply(state.tr.delete($pos.start(), $pos.end()))
    ctx.set(editorStateCtx, state)
    const output = getMarkdown()(ctx)
    const items: unknown[] = []
    ctx
      .get(parserCtx)(output)
      .firstChild!.forEach((item) => {
        items.push(item.attrs.checked)
      })
    return { output, items }
  })
}

// remark-gfm writes the checkbox only in front of a paragraph. Without
// remarkPreserveEmptyLinePlugin, an empty paragraph writes no node, so
// the task item must put one back for its checkbox.
//
// GFM reads a checkbox only when text comes after it on the same line.
// So an empty task item reads back as a plain item. This is a limit of
// GFM. Only the placeholder of remarkPreserveEmptyLinePlugin keeps the
// checkbox after a reload.
describe('empty task item, without remarkPreserveEmptyLinePlugin', () => {
  it.each([
    ['* [ ] a\n', '* [ ]  \n', [null]],
    ['* [x] a\n* [ ] b\n', '* [x]  \n* [ ] b\n', [null, false]],
    [
      '* [ ] a\n  ```js\n  c\n  ```\n',
      '* [ ]  \n  ```js\n  c\n  ```\n',
      [null],
    ],
  ])('should write the checkbox of %j', async (markdown, expected, items) => {
    const result = await emptyFirstParagraph(markdown, withoutPlaceholder)
    expect(result.output).toBe(expected)
    expect(result.items).toEqual(items)
  })

  it('should put the checkbox in front of the next paragraph', async () => {
    const result = await emptyFirstParagraph(
      '* [ ] a\n\n  b\n',
      withoutPlaceholder
    )
    expect(result.output).toBe('* [ ] b\n')
    expect(result.items).toEqual([false])
  })

  it('should keep the checkbox after a reload with the plugin', async () => {
    const result = await emptyFirstParagraph('* [ ] a\n', commonmark)
    expect(result.output).toBe('* [ ] <br />\n')
    expect(result.items).toEqual([false])
  })
})
