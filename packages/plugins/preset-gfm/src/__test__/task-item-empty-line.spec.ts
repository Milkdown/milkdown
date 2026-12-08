import { editorViewCtx, parserCtx } from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { withEditor } from './test-utils'

// The placeholder of an empty paragraph that starts a task item comes
// after the checkbox on the same line. It starts no HTML block there, so
// the block on the next line is safe and the item stays tight. The task
// item needs that paragraph: the checkbox is written in front of it.
describe('task item that starts with a block', () => {
  it.each([
    '* [ ] <br />\n  ```js\n  code\n  ```\n',
    '* [x] <br />\n  * a\n',
    '* [ ] <br />\n  > a\n',
  ])('should keep %j', async (markdown) => {
    await withEditor(markdown, (editor) => {
      const doc = editor.ctx.get(editorViewCtx).state.doc
      expect(doc.firstChild?.firstChild?.attrs.checked).not.toBeNull()
      expect(doc.firstChild?.firstChild?.childCount).toBe(2)

      const output = editor.action(getMarkdown())
      expect(output).toBe(markdown)
      expect(editor.ctx.get(parserCtx)(output).eq(doc)).toBe(true)
    })
  })

  // An item that is not a task has no checkbox before the placeholder.
  it('should write a plain item in a task list without a placeholder', async () => {
    const markdown = '* [ ] a\n* ```js\n  code\n  ```\n'
    await withEditor(markdown, (editor) => {
      const doc = editor.ctx.get(editorViewCtx).state.doc
      const output = editor.action(getMarkdown())
      expect(output).toBe(markdown)
      expect(editor.ctx.get(parserCtx)(output).eq(doc)).toBe(true)
    })
  })
})
