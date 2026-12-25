import type { $NodeSchema } from '@milkdown/utils'

import { commandsCtx, Editor, editorViewCtx } from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, describe, expect, it } from 'vitest'

import {
  commonmark,
  downgradeHeadingCommand,
  headingSchema,
  paragraphSchema,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from '..'

const withAlign = (schema: $NodeSchema<string>) =>
  schema.extendSchema((prev) => (ctx) => {
    const spec = prev(ctx)
    return { ...spec, attrs: { ...spec.attrs, align: { default: null } } }
  })

describe('block type change keeps shared attributes', () => {
  const editors: Editor[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
  })

  async function createEditor(type: 'heading' | 'paragraph') {
    const editor = Editor.make()
      .use(commonmark)
      .use(withAlign(headingSchema))
      .use(withAlign(paragraphSchema))
    editors.push(editor)
    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    const node =
      type === 'heading'
        ? schema.nodes.heading!.create(
            { level: 1, align: 'center' },
            schema.text('Head')
          )
        : schema.nodes.paragraph!.create(
            { align: 'center' },
            schema.text('Head')
          )
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, node)
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)))
    return editor
  }

  function first(editor: Editor) {
    return editor.ctx.get(editorViewCtx).state.doc.firstChild!
  }

  function typeText(editor: Editor, text: string) {
    const view = editor.ctx.get(editorViewCtx)
    for (const char of text) {
      const { from } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, from, char, () => view.state.tr.insertText(char))
      )
      if (!handled) view.dispatch(view.state.tr.insertText(char))
    }
  }

  it('keeps the attribute when wrapInHeadingCommand changes the level', async () => {
    const editor = await createEditor('heading')
    editor.ctx.get(commandsCtx).call(wrapInHeadingCommand.key, 2)
    expect(first(editor).type.name).toBe('heading')
    expect(first(editor).attrs).toMatchObject({ level: 2, align: 'center' })
  })

  it('keeps the attribute when wrapInHeadingCommand makes a paragraph', async () => {
    const editor = await createEditor('heading')
    editor.ctx.get(commandsCtx).call(wrapInHeadingCommand.key, 0)
    expect(first(editor).type.name).toBe('paragraph')
    expect(first(editor).attrs).toEqual({ align: 'center' })
  })

  it('keeps the attribute when a paragraph becomes a heading', async () => {
    const editor = await createEditor('paragraph')
    editor.ctx.get(commandsCtx).call(wrapInHeadingCommand.key, 3)
    expect(first(editor).type.name).toBe('heading')
    expect(first(editor).attrs).toMatchObject({ level: 3, align: 'center' })
  })

  it('keeps the attribute when downgradeHeadingCommand makes a paragraph', async () => {
    const editor = await createEditor('heading')
    editor.ctx.get(commandsCtx).call(downgradeHeadingCommand.key)
    expect(first(editor).type.name).toBe('paragraph')
    expect(first(editor).attrs).toEqual({ align: 'center' })
  })

  it('keeps the attribute when turnIntoTextCommand makes a paragraph', async () => {
    const editor = await createEditor('heading')
    editor.ctx.get(commandsCtx).call(turnIntoTextCommand.key)
    expect(first(editor).type.name).toBe('paragraph')
    expect(first(editor).attrs).toEqual({ align: 'center' })
  })

  it('keeps the attribute when the heading input rule runs', async () => {
    const editor = await createEditor('paragraph')
    typeText(editor, '## ')
    expect(first(editor).type.name).toBe('heading')
    expect(first(editor).attrs).toMatchObject({ level: 2, align: 'center' })
  })

  it('adds to the level when the heading input rule runs in a heading', async () => {
    const editor = await createEditor('heading')
    typeText(editor, '# ')
    expect(first(editor).attrs).toMatchObject({ level: 2, align: 'center' })
  })
})
