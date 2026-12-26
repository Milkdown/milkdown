import { editorViewCtx, schemaCtx } from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { callCommand } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { insertHardbreakCommand } from '..'
import { withEditor } from './test-utils'

async function insertBreakAt(pos: number, text: string, withMidBreak = false) {
  return withEditor('x\n', (editor) =>
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const schema = ctx.get(schemaCtx)
      const hardbreak = schema.nodes.hardbreak!.create()
      const content = withMidBreak
        ? [schema.text('foo'), hardbreak, schema.text(text), hardbreak]
        : [schema.text(text), hardbreak]
      const paragraph = schema.nodes.paragraph!.create(null, content)
      const tr = view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        paragraph
      )
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)))
      callCommand(insertHardbreakCommand.key)(ctx)
      return view.state.doc.toString()
    })
  )
}

// A paragraph that ends with a hard break must only split when the caret
// sits after that trailing break.
describe('insertHardbreakCommand', () => {
  it('inserts a break inside a paragraph that ends with a hard break', async () => {
    expect(await insertBreakAt(3, 'foo')).toBe(
      'doc(paragraph("fo", hardbreak, "o", hardbreak))'
    )
  })

  it('inserts a break at the start of a paragraph that ends with a hard break', async () => {
    expect(await insertBreakAt(1, 'foo')).toBe(
      'doc(paragraph(hardbreak, "foo", hardbreak))'
    )
  })

  it('keeps the existing behavior after a mid-paragraph break when another break ends the block', async () => {
    expect(await insertBreakAt(5, 'bar', true)).toBe(
      'doc(paragraph("foo", hardbreak, hardbreak, "bar", hardbreak))'
    )
  })

  it('splits into a new paragraph after a trailing hard break', async () => {
    expect(await insertBreakAt(5, 'foo')).toBe(
      'doc(paragraph("foo"), paragraph)'
    )
  })
})
