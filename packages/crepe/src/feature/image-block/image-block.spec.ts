import { imageBlockConfig } from '@milkdown/kit/component/image-block'
import { editorViewCtx, schemaCtx } from '@milkdown/kit/core'
import { defaultUploader, uploadConfig } from '@milkdown/kit/plugin/upload'
import { describe, expect, it, vi } from 'vitest'

import { createCrepe } from '../../__test__/create-crepe'
import { Crepe } from '../../core'
import { CrepeFeature } from '../index'

describe('image block Markdown', () => {
  it.each(['A red barn', '', '2024', '1e+21', '1.00'])(
    'preserves %j on create and getMarkdown without edits',
    async (alt) => {
      const markdown = `Text.\n\n![${alt}](a.webp)\n\nMore.\n`
      const crepe = new Crepe({ defaultValue: markdown })
      await crepe.create()
      try {
        expect(crepe.getMarkdown()).toBe(markdown)
        crepe.editor.action((ctx) => {
          expect(
            ctx.get(editorViewCtx).dom.querySelector('img')?.getAttribute('alt')
          ).toBe(alt === '1.00' ? '' : alt)
        })
      } finally {
        await crepe.destroy()
      }
    }
  )

  it('keeps the ratio encoding for an uploaded block', async () => {
    const crepe = new Crepe()
    crepe.editor.config((ctx) => {
      ctx.update(imageBlockConfig.key, (config) => ({
        ...config,
        onUpload: async () => 'a.png',
      }))
    })
    await crepe.create()
    try {
      await crepe.editor.action(async (ctx) => {
        const file = new File(['image'], 'A red barn.png', {
          type: 'image/png',
        })
        const files = { length: 1, item: () => file } as unknown as FileList
        const nodes = await ctx
          .get(uploadConfig.key)
          .uploader(files, ctx.get(schemaCtx), ctx, 0)
        const view = ctx.get(editorViewCtx)
        view.dispatch(
          view.state.tr.replaceWith(0, view.state.doc.content.size, nodes)
        )
      })
      expect(crepe.getMarkdown().trim()).toBe('![1.00](a.png)')
    } finally {
      await crepe.destroy()
    }
  })

  it('keeps the filename alt of the default uploader when the image reopens as a block', async () => {
    const markdown = '![A red barn.png](data:image/png;base64,aW1hZ2U=)\n'
    const crepe = new Crepe()
    await crepe.create()
    try {
      await crepe.editor.action(async (ctx) => {
        const file = new File(['image'], 'A red barn.png', {
          type: 'image/png',
        })
        const files = { length: 1, item: () => file } as unknown as FileList
        const nodes = await defaultUploader(files, ctx.get(schemaCtx), ctx, 1)
        const view = ctx.get(editorViewCtx)
        view.dispatch(view.state.tr.replaceWith(1, 1, nodes))
      })
      expect(crepe.getMarkdown()).toBe(markdown)
    } finally {
      await crepe.destroy()
    }

    const reopened = new Crepe({ defaultValue: markdown })
    await reopened.create()
    try {
      reopened.editor.action((ctx) => {
        const node = ctx.get(editorViewCtx).state.doc.firstChild
        expect(node?.type.name).toBe('image-block')
        expect(node?.attrs.alt).toBe('A red barn.png')
      })
      expect(reopened.getMarkdown()).toBe(markdown)
    } finally {
      await reopened.destroy()
    }
  })
})

describe('pasting an image file', () => {
  // jsdom has no ClipboardEvent and no DragEvent, and the upload plugin
  // checks for both.
  class TestClipboardEvent extends Event {
    clipboardData: DataTransfer | null = null
  }
  globalThis.ClipboardEvent ??=
    TestClipboardEvent as unknown as typeof ClipboardEvent
  globalThis.DragEvent ??= class extends Event {} as unknown as typeof DragEvent

  // Paste an image file and give back whether a plugin took the paste.
  function pasteImage(crepe: Crepe) {
    const file = new File(['image'], 'photo.png', { type: 'image/png' })
    const files = { length: 1, item: () => file } as unknown as FileList
    const event = new ClipboardEvent('paste')
    Object.defineProperty(event, 'clipboardData', {
      value: { files, getData: () => '' },
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    return Boolean(
      view.someProp('handlePaste', (handle) =>
        handle(view, event, view.state.doc.slice(0, 0), false)
      )
    )
  }

  it('uploads the file into an image block', async () => {
    const crepe = createCrepe()
    crepe.editor.config((ctx) => {
      ctx.update(imageBlockConfig.key, (config) => ({
        ...config,
        onUpload: async () => 'a.png',
      }))
    })
    await crepe.create()

    expect(pasteImage(crepe)).toBe(true)
    await vi.waitFor(() => {
      expect(crepe.getMarkdown()).toContain('](a.png)')
    })
  })

  it('leaves the file to the editor without the ImageBlock feature', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.ImageBlock]: false },
    })
    await crepe.create()
    const before = crepe.getMarkdown()

    expect(pasteImage(crepe)).toBe(false)
    expect(crepe.getMarkdown()).toBe(before)
    expect(crepe.getMarkdown()).not.toContain('blob:')
  })

  it('keeps the upload config without the ImageBlock feature', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.ImageBlock]: false },
    })
    crepe.editor.config((ctx) => {
      ctx.update(uploadConfig.key, (config) => ({
        ...config,
        uploader: async () => [],
      }))
    })
    await expect(crepe.create()).resolves.toBeDefined()
  })
})
