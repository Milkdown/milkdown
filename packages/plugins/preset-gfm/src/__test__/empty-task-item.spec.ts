import type { MilkdownPlugin } from '@milkdown/ctx'

import { defaultValueCtx, Editor, editorStateCtx } from '@milkdown/core'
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

// Remove the text of the first paragraph in the first item, and get the
// markdown of the result.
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
    return getMarkdown()(ctx)
  })
}

// remark-gfm writes the checkbox only in front of a paragraph. Without
// remarkPreserveEmptyLinePlugin, an empty paragraph writes no node, so
// the task item must put one back for its checkbox.
describe('empty task item, without remarkPreserveEmptyLinePlugin', () => {
  it.each([
    ['* [ ] a\n', '* [ ]  \n'],
    ['* [x] a\n* [ ] b\n', '* [x]  \n* [ ] b\n'],
    ['* [ ] a\n  ```js\n  c\n  ```\n', '* [ ]  \n  ```js\n  c\n  ```\n'],
  ])('should keep the checkbox of %j', async (markdown, expected) => {
    expect(await emptyFirstParagraph(markdown, withoutPlaceholder)).toBe(
      expected
    )
  })

  it('should put the checkbox in front of the next paragraph', async () => {
    expect(
      await emptyFirstParagraph('* [ ] a\n\n  b\n', withoutPlaceholder)
    ).toBe('* [ ] b\n')
  })

  it('should not change the output with the plugin', async () => {
    expect(await emptyFirstParagraph('* [ ] a\n', commonmark)).toBe(
      '* [ ] <br />\n'
    )
  })
})
