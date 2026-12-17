import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark, linkSchema } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { linkTooltipAPI, linkTooltipConfig, linkTooltipPlugin } from '..'
import { LinkPreviewTooltip } from '../preview/preview-view'

const editors: Editor[] = []

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  document.body.replaceChildren()
})

async function createPreview(labels?: { editLabel: string }) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, '[link](https://example.com)')
      if (labels)
        ctx.update(linkTooltipConfig.key, (prev) => ({ ...prev, ...labels }))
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

  it('names its buttons', async () => {
    const { preview, content, mark } = await createPreview()
    preview.show(mark, 1, 5, new DOMRect())

    const names = ['.link-icon', '.link-edit-button', '.link-remove-button']
      .map((selector) => content.querySelector(selector)!)
      .map((button) => [
        button.getAttribute('role'),
        button.getAttribute('aria-label'),
        button.getAttribute('title'),
      ])
    expect(names).toEqual([
      ['button', 'Copy link', 'Copy link'],
      ['button', 'Edit link', 'Edit link'],
      ['button', 'Remove link', 'Remove link'],
    ])

    preview.destroy()
  })

  it('runs a button on a click that no pointer made, and not on a pointer click', async () => {
    const { preview, content, mark } = await createPreview()
    const removeLink = vi.fn()
    editors[0]!.ctx.update(linkTooltipAPI.key, (api) => ({
      ...api,
      removeLink,
    }))
    preview.show(mark, 1, 5, new DOMRect())
    const remove = content.querySelector('.link-remove-button')!

    // The click that follows `pointerdown`, which has run the button.
    remove.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(removeLink).not.toHaveBeenCalled()

    remove.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    expect(removeLink).toHaveBeenCalledTimes(1)

    preview.destroy()
  })

  it('takes the names of its buttons from the config', async () => {
    const { preview, content, mark } = await createPreview({
      editLabel: 'Custom edit label',
    })
    preview.show(mark, 1, 5, new DOMRect())

    expect(
      content.querySelector('.link-edit-button')?.getAttribute('aria-label')
    ).toBe('Custom edit label')
    expect(
      content.querySelector('.link-remove-button')?.getAttribute('aria-label')
    ).toBe('Remove link')

    preview.destroy()
  })

  it('hides when the document changes, and stays when it does not', async () => {
    const { preview, content, mark } = await createPreview()
    const view = editors[0]!.ctx.get(editorViewCtx)
    preview.show(mark, 1, 5, new DOMRect())

    const selectionOnly = view.state
    view.dispatch(view.state.tr.setMeta('test', true))
    preview.update(view, selectionOnly)
    expect(content.dataset.show).toBe('true')

    // The text moves the link, so the range of the preview is stale.
    const beforeInsert = view.state
    view.dispatch(view.state.tr.insertText('XY', 1))
    preview.update(view, beforeInsert)
    expect(content.dataset.show).toBe('false')

    preview.destroy()
  })

  it('takes a change of the config while it is open', async () => {
    const { preview, content, mark } = await createPreview()
    preview.show(mark, 1, 5, new DOMRect())
    const edit = () =>
      content.querySelector('.link-edit-button')?.getAttribute('aria-label')
    expect(edit()).toBe('Edit link')

    editors[0]!.ctx.update(linkTooltipConfig.key, (prev) => ({
      ...prev,
      editLabel: 'Custom edit label',
    }))
    await nextTick()

    expect(edit()).toBe('Custom edit label')
    expect(content.dataset.show).toBe('true')

    preview.destroy()
  })

  it('can be destroyed before it is ever shown', async () => {
    const { preview, content } = await createPreview()

    expect(() => preview.destroy()).not.toThrow()
    expect(content.isConnected).toBe(false)
  })
})
