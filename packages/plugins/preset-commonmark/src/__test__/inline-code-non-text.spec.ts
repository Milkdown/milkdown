import type { Editor } from '@milkdown/core'

import { editorViewCtx, parserCtx, serializerCtx } from '@milkdown/core'
import { AllSelection, TextSelection } from '@milkdown/prose/state'
import { callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  inlineCodeSchema,
  insertImageCommand,
  toggleInlineCodeCommand,
} from '..'
import { withEditor } from './test-utils'

function saveAndReopen(editor: Editor) {
  const markdown = editor.action(getMarkdown())
  const doc = editor.ctx.get(parserCtx)(markdown)
  return {
    markdown,
    reopened: doc.toString(),
    savedAgain: editor.ctx.get(serializerCtx)(doc),
  }
}

// A code span holds text only, so it cannot hold an image or a break.
describe('an inline code mark on a node that is not text', () => {
  it.each([
    [
      'a soft break',
      'a\nb\n',
      '`a`\n`b`\n',
      'doc(paragraph(inlineCode("a"), hardbreak, inlineCode("b")))',
    ],
    [
      'an image',
      'a ![alt](x.png "title") b\n',
      '`a `![alt](x.png "title")` b`\n',
      'doc(paragraph(inlineCode("a "), image, inlineCode(" b")))',
    ],
    [
      'an html tag',
      'a <b>b</b> c\n',
      '`a `<b>`b`</b>` c`\n',
      'doc(paragraph(inlineCode("a "), html, inlineCode("b"), html, inlineCode(" c")))',
    ],
    [
      'the first and the last node',
      '![a](a.png)b![c](c.png)\n',
      '![a](a.png)`b`![c](c.png)\n',
      'doc(paragraph(image, inlineCode("b"), image))',
    ],
    [
      'the only node',
      '![alt](x.png)\n',
      '![alt](x.png)\n',
      'doc(paragraph(image))',
    ],
  ])('keeps %s', async (_, before, after, structure) => {
    const { markdown, reopened, savedAgain } = await withEditor(
      before,
      (editor) => {
        const view = editor.ctx.get(editorViewCtx)
        view.dispatch(
          view.state.tr.setSelection(new AllSelection(view.state.doc))
        )
        editor.action(callCommand(toggleInlineCodeCommand.key))
        return saveAndReopen(editor)
      }
    )
    expect(markdown).toBe(after)
    expect(reopened).toBe(structure)
    expect(savedAgain).toBe(after)
  })

  it('keeps the other marks of the node', async () => {
    const { markdown, savedAgain } = await withEditor(
      '**a [![alt](x.png)](y) b**\n',
      (editor) => {
        const view = editor.ctx.get(editorViewCtx)
        const { doc, tr } = view.state
        const inlineCode = inlineCodeSchema.type(editor.ctx).create()
        view.dispatch(tr.addMark(1, doc.content.size - 1, inlineCode))
        return saveAndReopen(editor)
      }
    )
    expect(markdown).toBe('**`a `[![alt](x.png)](y)` b`**\n')
    expect(savedAgain).toBe(markdown)
  })

  it('keeps an image that a command inserts in inline code', async () => {
    const { markdown, savedAgain } = await withEditor('`ab`\n', (editor) => {
      const view = editor.ctx.get(editorViewCtx)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 2))
      )
      editor.action(callCommand(insertImageCommand.key, { src: 'x.png' }))
      return saveAndReopen(editor)
    })
    expect(markdown).toBe('`a`![](x.png)`b`\n')
    expect(savedAgain).toBe(markdown)
  })

  it('keeps a hard break in pasted inline code', async () => {
    const { markdown, savedAgain } = await withEditor('', (editor) => {
      const view = editor.ctx.get(editorViewCtx)
      // jsdom has no `ClipboardEvent`, and `pasteHTML` makes one without
      // an event.
      const event = new Event('paste') as ClipboardEvent
      view.pasteHTML('<p><code>a<br>b</code></p>', event)
      return saveAndReopen(editor)
    })
    expect(markdown).toBe('`a`\\\n`b`\n')
    expect(savedAgain).toBe(markdown)
  })
})
