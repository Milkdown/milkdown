import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { replaceAll } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import { agent, getBlockRefs, resolveBlockRef } from '..'

const editors: Editor[] = []

async function createEditor(value: string) {
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, value))
    .use(commonmark)
    .use(agent)
  await editor.create()
  editors.push(editor)
  return editor.ctx.get(editorViewCtx)
}

async function createEditorWithAction(value: string) {
  const view = await createEditor(value)
  return { view, editor: editors[editors.length - 1]! }
}

function refs(view: EditorView) {
  return getBlockRefs(view.state).map(({ ref, rev }) => `${ref}@${rev}`)
}

/// Add text at the end of the top-level block at `index`.
function append(view: EditorView, index: number, text: string) {
  const { doc } = view.state
  let pos = 0
  for (let i = 0; i <= index; i++) pos += doc.child(i).nodeSize
  view.dispatch(view.state.tr.insertText(text, pos - 1))
}

afterEach(async () => {
  await Promise.all(editors.map((editor) => editor.destroy()))
  editors.length = 0
})

describe('agent plugin in an editor', () => {
  it('gives refs to the blocks of the editor', async () => {
    const view = await createEditor('# Title\n\nText\n\n- item')
    expect(getBlockRefs(view.state).map(({ ref }) => ref)).toEqual([
      'b1',
      'b2',
      'b3',
    ])

    const text = resolveBlockRef(view.state, 'b2')!
    expect(text.node.type.name).toBe('paragraph')
    view.dispatch(view.state.tr.insertText('!', text.pos + 1))
    expect(resolveBlockRef(view.state, 'b2')).toMatchObject({
      index: 1,
      rev: text.rev + 1,
    })
  })

  it('does not add attrs to the nodes', async () => {
    const view = await createEditor('Text')
    const json = view.state.doc.toJSON()
    expect(JSON.stringify(json)).not.toContain('b1')
  })

  it('keeps a counter for each editor', async () => {
    const one = await createEditor('A\n\nB')
    const two = await createEditor('C')
    one.dispatch(
      one.state.tr.insert(0, one.state.schema.nodes.paragraph!.create())
    )
    expect(getBlockRefs(one.state).map(({ ref }) => ref)).toEqual([
      'b3',
      'b1',
      'b2',
    ])
    expect(getBlockRefs(two.state).map(({ ref }) => ref)).toEqual(['b1'])
  })

  it('gives new refs after the editor state is made again', async () => {
    const { view, editor } = await createEditorWithAction('A\n\nB')
    expect(refs(view)).toEqual(['b1@0', 'b2@0'])
    editor.action(replaceAll('A\n\nB\n\nC', true))
    expect(refs(view)).toEqual(['b3@0', 'b4@0', 'b5@0'])
    expect(resolveBlockRef(view.state, 'b1')).toBeUndefined()
    expect(resolveBlockRef(view.state, 'b2')).toBeUndefined()
  })
})

describe('headings with ids', () => {
  it('starts a heading at rev 0', async () => {
    const view = await createEditor('# Intro\n\nText')
    expect(view.state.doc.child(0).attrs.id).toBe('intro')
    expect(refs(view)).toEqual(['b1@0', 'b2@0'])
  })

  it('increases the rev of a heading by 1 for one edit', async () => {
    const view = await createEditor('# Intro\n\nText')
    append(view, 0, 'X')
    expect(view.state.doc.child(0).attrs.id).toBe('introx')
    expect(refs(view)).toEqual(['b1@1', 'b2@0'])
  })

  it('does not change the rev of a heading when another one changes', async () => {
    const view = await createEditor('# Intro\n\nText\n\n# Intro')
    const before = view.state.doc.child(2).attrs.id
    expect(before).not.toBe('intro')
    append(view, 0, 'X')
    // The heading plugin gives the free id to the second heading.
    expect(view.state.doc.child(2).attrs.id).toBe('intro')
    expect(refs(view)).toEqual(['b1@1', 'b2@0', 'b3@0'])
  })

  it('gives a new ref to a new heading with the same text', async () => {
    const view = await createEditor('# IntroX\n\nText')
    const { schema } = view.state
    const heading = schema.nodes.heading!.create(
      { level: 1 },
      schema.text('IntroX')
    )
    view.dispatch(view.state.tr.insert(0, heading))
    const ids = view.state.doc.children.map((node) => node.attrs.id)
    // The new heading takes the id of the old one.
    expect(ids[0]).toBe('introx')
    expect(ids[1]).not.toBe('introx')
    expect(refs(view)).toEqual(['b3@0', 'b1@0', 'b2@0'])
  })
})
