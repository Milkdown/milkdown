// @vitest-environment node
import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  EditorStatus,
  EditorViewReady,
  editorViewCtx,
  parserCtx,
  rootDOMCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it, vi } from 'vitest'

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

  it('can be created again after a plugin that needs a view failed', async () => {
    let cleaned = false
    const loaded: MilkdownPlugin = () => async () => () => {
      cleaned = true
    }
    const needsView: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(EditorViewReady)
      ctx.get(editorViewCtx)
    }
    const editor = createEditor().use(loaded).use(needsView)

    await expect(editor.create()).rejects.toThrow(
      'Context "editorView" not found'
    )
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(cleaned).toBe(true)
    expect(editor.ctx.isInjected(editorStateCtx)).toBe(false)

    await editor.remove(needsView)
    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)

    await editor.destroy()
    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('can be created again after a plugin failed when it was prepared', async () => {
    const needsView: MilkdownPlugin = (ctx) => {
      ctx.get(editorViewCtx)
      return () => undefined
    }
    const editor = createEditor().use(needsView)

    await expect(editor.create()).rejects.toThrow(
      'Context "editorView" not found'
    )
    expect(editor.status).toBe(EditorStatus.Destroyed)

    await editor.remove(needsView)
    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)

    await editor.destroy()
  })

  it('reports the error of a config, not a later timeout', async () => {
    vi.useFakeTimers()
    try {
      const editor = createEditor().config(() => {
        throw new Error('config failed')
      })

      const created = expect(editor.create()).rejects.toThrow('config failed')
      await vi.runAllTimersAsync()
      await created
      expect(editor.status).toBe(EditorStatus.Destroyed)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets every config end before a failed create rejects', async () => {
    vi.useFakeTimers()
    try {
      const order: string[] = []
      const editor = createEditor()
        .config(() => {
          throw new Error('config failed')
        })
        .config(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5000))
          order.push('config ended')
        })

      const created = editor.create().catch((error: Error) => {
        order.push(error.message)
      })
      await vi.runAllTimersAsync()
      await created

      expect(order).toEqual(['config ended', 'config failed'])
    } finally {
      vi.useRealTimers()
    }
  })
})
