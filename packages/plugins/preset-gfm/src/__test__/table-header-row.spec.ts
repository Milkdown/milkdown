import '@testing-library/jest-dom/vitest'
import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { expect, it } from 'vitest'

import { addRowBeforeCommand, gfm } from '..'
import { withEditor } from './test-utils'

function createEditor() {
  const editor = Editor.make()
  editor.use(commonmark)
  editor.use(gfm)
  return editor
}

it('should not crash when serializing a table with empty header row', async () => {
  const markdown = `| head |\n| --- |\n| cell |\n`
  const editor = createEditor()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, markdown)
  })

  await editor.create()

  const schema = editor.ctx.get(schemaCtx)
  const serializer = editor.ctx.get(serializerCtx)

  // An empty header row has a content size of 0.
  const tableHeaderRow = schema.nodes.table_header_row!.create()
  const tableRow = schema.nodes.table_row!.create(null, [
    schema.nodes.table_cell!.create(
      null,
      schema.nodes.paragraph!.create(null, schema.text('cell'))
    ),
  ])
  const table = schema.nodes.table!.create(null, [tableHeaderRow, tableRow])
  const doc = schema.topNodeType.createAndFill(null, [table])!

  expect(() => serializer(doc)).not.toThrow()
})

it('should serialize a normal table correctly', async () => {
  const markdown = `| head |\n| --- |\n| cell |\n`
  const editor = createEditor()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, markdown)
  })

  await editor.create()

  const view = editor.ctx.get(editorViewCtx)
  const serializer = editor.ctx.get(serializerCtx)

  // Serializing the current doc (which has a normal table) should work
  const result = serializer(view.state.doc)
  expect(result).toContain('head')
  expect(result).toContain('cell')
})

it('adds a row before a body row, but not before the header row', async () => {
  const markdown = '| a |\n| - |\n| b |\n'
  await withEditor(markdown, (editor) => {
    const view = editor.ctx.get(editorViewCtx)
    const commands = editor.ctx.get(commandsCtx)
    const setCaretIn = (type: string) => {
      const { doc, tr } = view.state
      doc.descendants((node, pos) => {
        if (node.type.name === type)
          tr.setSelection(TextSelection.create(doc, pos + 2))
      })
      view.dispatch(tr)
    }

    setCaretIn('table_header')
    expect(commands.get(addRowBeforeCommand.key)()(view.state)).toBe(false)
    expect(commands.call(addRowBeforeCommand.key)).toBe(false)
    expect(editor.action(getMarkdown())).toBe(markdown)

    setCaretIn('table_cell')
    expect(commands.get(addRowBeforeCommand.key)()(view.state)).toBe(true)
    expect(commands.call(addRowBeforeCommand.key)).toBe(true)
    expect(editor.action(getMarkdown())).toBe('| a |\n| - |\n|   |\n| b |\n')
  })
})
