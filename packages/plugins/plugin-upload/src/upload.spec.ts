import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { upload, uploadConfig, type Uploader } from '.'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function dropFile(uploader: Uploader) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, 'text')
      ctx.update(uploadConfig.key, (prev) => ({ ...prev, uploader }))
    })
    .use(commonmark)
    .use(upload)
  await editor.create()
  const view = editor.ctx.get(editorViewCtx)

  // jsdom has no layout and no DragEvent.
  view.posAtCoords = () => null
  vi.stubGlobal('DragEvent', class extends MouseEvent {})
  const event = new DragEvent('drop')
  Object.defineProperty(event, 'dataTransfer', {
    value: { files: [new File([''], 'a.png', { type: 'image/png' })] },
  })
  view.someProp('handleDrop', (handle) =>
    handle(view, event, view.state.selection.content(), false)
  )

  return { editor, view }
}

describe('upload', () => {
  it('removes the placeholder when the upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail!: (reason: Error) => void
    const { editor, view } = await dropFile(
      () => new Promise((_, reject) => (fail = reject))
    )
    expect(view.dom.textContent).toContain('Upload in progress...')

    fail(new Error('network'))
    await vi.waitFor(() =>
      expect(view.dom.textContent).not.toContain('Upload in progress...')
    )
    expect(view.dom.textContent).toBe('text')

    await editor.destroy()
  })

  it('skips the cleanup when the editor is destroyed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail!: (e: Error) => void
    const { editor, view } = await dropFile(
      () => new Promise((_, reject) => (fail = reject))
    )
    await editor.destroy()
    const dispatch = vi.spyOn(view, 'dispatch')

    fail(new Error('network'))
    await new Promise((resolve) => setTimeout(resolve))
    expect(dispatch).not.toHaveBeenCalled()
  })
})
