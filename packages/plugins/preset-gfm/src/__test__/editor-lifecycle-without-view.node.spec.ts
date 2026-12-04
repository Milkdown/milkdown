// @vitest-environment node
import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  EditorStatus,
  editorViewCtx,
  parserCtx,
  rootDOMCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it } from 'vitest'

const markdown = 'First paragraph\n\nSecond paragraph\n'

function createEditor() {
  return Editor.make()
    .enableView(false)
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    .use(commonmark)
}

describe('editor without a view', () => {
  it('creates an editor with no DOM', async () => {
    expect(typeof document).toBe('undefined')

    const editor = await createEditor().create()
    expect(editor.status).toBe(EditorStatus.Created)

    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.isInjected(rootDOMCtx)).toBe(false)

      const state = ctx.get(editorStateCtx)
      expect(state.doc.childCount).toBe(2)
      expect(state.doc.firstChild?.textContent).toBe('First paragraph')

      const serializer = ctx.get(serializerCtx)
      expect(serializer(state.doc)).toBe(markdown)

      const doc = ctx.get(parserCtx)('Another paragraph')
      expect(doc.textContent).toBe('Another paragraph')
      expect(serializer(doc)).toBe('Another paragraph\n')

      expect(() => ctx.get(editorViewCtx)).toThrow(
        'Context "editorView" not found'
      )
    })

    await editor.destroy()
    expect(editor.status).toBe(EditorStatus.Destroyed)

    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.get(serializerCtx)(ctx.get(editorStateCtx).doc)).toBe(markdown)
    })

    // Creating an editor that is created creates it again.
    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)

    await editor.destroy()
  })
})
