import { afterEach, describe, expect, it } from 'vitest'

import { withParagraphs } from '../__test__/paragraph-schema'
import {
  editorStateCtx,
  editorViewCtx,
  rootCtx,
  rootDOMCtx,
  serializerCtx,
} from '../internal-plugin'
import { Editor } from './editor'

const markdown = 'First paragraph\n\nSecond paragraph\n'

describe('editor view', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('creates a view in the body by default', async () => {
    const editor = await Editor.make().config(withParagraphs(markdown)).create()

    editor.action((ctx) => {
      expect(ctx.get(rootCtx)).toBeNull()

      const view = ctx.get(editorViewCtx)
      expect(view.state).toBe(ctx.get(editorStateCtx))
      expect(view.dom.classList.contains('editor')).toBe(true)

      const container = ctx.get(rootDOMCtx)
      expect(container.className).toBe('milkdown')
      expect(container.parentElement).toBe(document.body)
      expect(container.contains(view.dom)).toBe(true)
    })
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await editor.destroy()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('creates a view in the root', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)

    const editor = await Editor.make()
      .config(withParagraphs(markdown))
      .config((ctx) => {
        ctx.set(rootCtx, root)
      })
      .create()

    expect(root.querySelector('.milkdown .editor')).not.toBeNull()
    await editor.destroy()
  })

  it('creates no view and no element when the view is disabled', async () => {
    const editor = await Editor.make()
      .enableView(false)
      .config(withParagraphs(markdown))
      .create()

    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.body.childElementCount).toBe(0)
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.get(serializerCtx)(ctx.get(editorStateCtx).doc)).toBe(markdown)
    })

    await editor.destroy()
  })

  it('reads the flag when the editor is created', async () => {
    const editor = Editor.make().config(withParagraphs(markdown))
    editor.enableView(false)
    await editor.create()
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
    })

    editor.enableView()
    await editor.create()
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(true)
    })
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await editor.destroy()
  })
})
