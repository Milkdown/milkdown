import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { expect, it } from 'vitest'

import { automd } from '..'

// The code block has `\r\n`. A plugin of the preset makes it `\n` with a
// transaction that it dispatches while the view is made. The view is not
// in the ctx at that time.
const doc = {
  type: 'doc',
  content: [
    {
      type: 'code_block',
      attrs: { language: '' },
      content: [{ type: 'text', text: 'a\r\nb' }],
    },
  ],
}

it('lets a transaction through that comes while the view is made', async () => {
  const editor = await Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, { type: 'json', value: doc }))
    .use(commonmark)
    .use(automd)
    .create()

  const view = editor.ctx.get(editorViewCtx)
  expect(view.state.doc.firstChild?.textContent).toBe('a\nb')
  await editor.destroy()
})
