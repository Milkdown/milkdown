import type { Editor } from '@milkdown/core'

import { editorViewCtx } from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { createTable } from '..'
import { roundTrip, withEditor } from './test-utils'

// A list item read from markdown is tight only when no blank line
// separates its children. So the table is added to the document: an edit
// keeps the item tight.
function addTableAtEndOfFirstItem(editor: Editor) {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx)
    const item = view.state.doc.firstChild!.firstChild!
    expect(item.attrs.spread).toBe(false)
    // The list is at 0 and the item at 1: this is the end of the item.
    view.dispatch(view.state.tr.insert(item.nodeSize, createTable(ctx, 2, 2)))
  })
  return editor.action(getMarkdown())
}

describe('table in a tight list item', () => {
  const table = '  |    |    |\n  | :- | :- |\n  |    |    |\n'

  // The markdown of the item, then what is written after the table is
  // added, then what is written after that is read back. The blank line
  // before the table makes the item loose when it is read back.
  const cases = [
    ['a paragraph', '- a\n', `- a\n${table}`, `- a\n${table}`],
    [
      'a nested list',
      '- a\n  - b\n',
      `- a\n  - b\n\n${table}`,
      `- a\n\n  - b\n\n${table}`,
    ],
    [
      'a nested block quote',
      '- a\n  > b\n',
      `- a\n  > b\n\n${table}`,
      `- a\n\n  > b\n\n${table}`,
    ],
    [
      'a list in a block quote',
      '- a\n  > - b\n',
      `- a\n  > - b\n\n${table}`,
      `- a\n\n  > - b\n\n${table}`,
    ],
  ] as const

  cases.forEach(([name, markdown, written, readBack]) => {
    it(`is read back after ${name}`, async () => {
      const output = await withEditor(markdown, addTableAtEndOfFirstItem)
      expect(output).toBe(written)

      const again = await withEditor(output, (editor) => {
        const doc = editor.ctx.get(editorViewCtx).state.doc
        const item = doc.firstChild!.firstChild!
        expect(item.lastChild!.type.name).toBe('table')
        return editor.action(getMarkdown())
      })
      expect(again).toBe(readBack)
      expect(await roundTrip(again)).toBe(again)
    })
  })
})
