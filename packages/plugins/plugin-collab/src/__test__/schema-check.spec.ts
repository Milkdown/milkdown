import type { Editor } from '@milkdown/core'

import { ErrorCode } from '@milkdown/exception'
import { gfm } from '@milkdown/preset-gfm'
import { expect, it, onTestFinished } from 'vitest'
import { Doc, encodeStateAsUpdate } from 'yjs'

import { docToMarkdown, markdownToFragment } from '..'
import { createEditor, serviceOf, textOf, viewOf } from './test-utils'

const table = 'text\n\n| a  |\n| :- |\n| 1  |\n'

async function setup(plugins: Parameters<typeof createEditor>[1] = []) {
  const editor = await createEditor('', plugins)
  onTestFinished(async () => {
    await editor.destroy()
  })
  return editor
}

/// A document that an editor with gfm wrote.
async function createDoc(markdown: string) {
  const writer = await setup(gfm)
  const doc = new Doc()
  onTestFinished(() => doc.destroy())
  const fragment = doc.getXmlFragment('prosemirror')
  writer.action(markdownToFragment(markdown, fragment))
  return { doc, read: () => writer.action(docToMarkdown(doc)) }
}

function errorOf(fn: () => unknown) {
  try {
    fn()
  } catch (error) {
    return error as Error & { code?: ErrorCode }
  }
  throw new Error('It did not throw.')
}

const pluginsOf = (editor: Editor) => viewOf(editor).state.plugins

it('does not connect to a document with unknown nodes', async () => {
  const { doc, read } = await createDoc(table)
  const editor = await setup()
  const before = encodeStateAsUpdate(doc)
  const plugins = pluginsOf(editor)

  const service = serviceOf(editor).bindDoc(doc)
  const error = errorOf(() => service.connect())
  expect(error.code).toBe(ErrorCode.collabSchemaMismatch)
  for (const name of ['table', 'table_header_row', 'table_cell'])
    expect(error.message).toContain(name)
  expect(error.message).not.toContain('paragraph')

  expect(encodeStateAsUpdate(doc)).toEqual(before)
  expect(read()).toBe(table)
  expect(pluginsOf(editor)).toBe(plugins)
})

it('does not connect to a document with unknown marks', async () => {
  const { doc, read } = await createDoc('a ~~b~~ c\n')
  const editor = await setup()
  const service = serviceOf(editor).bindDoc(doc)
  expect(errorOf(() => service.connect()).message).toContain('strike_through')
  expect(read()).toBe('a ~~b~~ c\n')
})

it('connects when the schema has all nodes and marks', async () => {
  const markdown = 'a **b *c*** [d](x) `e`\n'
  const { doc } = await createDoc(markdown)
  const editor = await setup()
  serviceOf(editor).bindDoc(doc).connect()
  expect(textOf(editor)).toBe('a b c d e')
})

it('does not apply a template over unknown content', async () => {
  const { doc, read } = await createDoc('| a  |\n| :- |\n| 1  |\n')
  const editor = await setup()
  const service = serviceOf(editor).bindDoc(doc)
  const error = errorOf(() => service.applyTemplate('template'))
  expect(error.code).toBe(ErrorCode.collabSchemaMismatch)
  expect(read()).toContain('| a  |')
})

it('stays connected to the old document when the new one does not fit', async () => {
  const { doc } = await createDoc('first\n')
  const { doc: other, read } = await createDoc(table)
  const editor = await setup()
  const service = serviceOf(editor).bindDoc(doc).connect()
  expect(errorOf(() => service.bindDoc(other)).code).toBe(
    ErrorCode.collabSchemaMismatch
  )
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText('!', 1))
  expect(editor.action(docToMarkdown(doc))).toBe('!first\n')
  expect(read()).toBe(table)
  // A reconnect uses the old document too.
  service.mergeOptions({ ySyncOpts: {} })
  expect(textOf(editor)).toBe('!first')
})
