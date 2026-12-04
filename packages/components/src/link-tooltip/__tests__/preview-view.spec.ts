import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark, linkSchema } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it } from 'vitest'

import { linkTooltipPlugin } from '..'
import { LinkPreviewTooltip } from '../preview/preview-view'

const editors: Editor[] = []

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  document.body.replaceChildren()
})

async function createPreview() {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, '[link](https://example.com)')
    })
    .use(commonmark)
    .use(linkTooltipPlugin)
  await editor.create()
  editors.push(editor)
  const view = editor.ctx.get(editorViewCtx)
  const before = new Set(document.querySelectorAll('.milkdown-link-preview'))
  const preview = new LinkPreviewTooltip(editor.ctx, view)
  const content = Array.from(
    document.querySelectorAll<HTMLElement>('.milkdown-link-preview')
  ).find((element) => !before.has(element))!
  const mark = view.state.doc.firstChild!.firstChild!.marks.find(
    (mark) => mark.type === linkSchema.type(editor.ctx)
  )!
  return { preview, content, mark }
}

describe('LinkPreviewTooltip', () => {
  it('is mounted when it is first shown', async () => {
    const { preview, content, mark } = await createPreview()

    expect(content.childElementCount).toBe(0)

    preview.show(mark, 1, 5, new DOMRect())

    expect(content.dataset.show).toBe('true')
    expect(content.querySelector('.link-display')?.textContent).toBe(
      'https://example.com'
    )

    preview.destroy()
    expect(content.isConnected).toBe(false)
  })

  it('can be destroyed before it is ever shown', async () => {
    const { preview, content } = await createPreview()

    expect(() => preview.destroy()).not.toThrow()
    expect(content.isConnected).toBe(false)
  })
})
