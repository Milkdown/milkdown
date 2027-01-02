import '@testing-library/jest-dom/vitest'
import { linkTooltipAPI } from '@milkdown/kit/component/link-tooltip'
import { editorViewCtx } from '@milkdown/kit/core'
import { linkSchema } from '@milkdown/kit/preset/commonmark'
import { AllSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test } from 'vitest'

import { createCrepe } from '../../__test__/create-crepe'

function waitForAsync() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function getEditTooltip() {
  return document.body.querySelector<HTMLElement>('.milkdown-link-edit')
}

describe('link tooltip edit', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('inserts URL as linked text when selection is empty', async () => {
    const crepe = createCrepe({ defaultValue: 'hello' })

    await crepe.create()
    await waitForAsync()

    // The cursor sits between "h" and "ello", so the selection is empty.
    const cursorPos = 2
    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(cursorPos, cursorPos)
    await waitForAsync()

    const tooltip = getEditTooltip()
    expect(tooltip).toHaveAttribute('data-show', 'true')

    const input = tooltip!.querySelector('input') as HTMLInputElement
    input.value = 'https://example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    const linkType = linkSchema.type(crepe.editor.ctx)
    const updated = crepe.editor.ctx.get(editorViewCtx).state.doc
    let foundHref: string | null = null
    let linkedText = ''
    updated.descendants((node) => {
      const linkMark = node.marks.find((m) => m.type === linkType)
      if (linkMark) {
        foundHref = linkMark.attrs.href
        linkedText = node.text ?? ''
      }
      return true
    })

    expect(foundHref).toBe('https://example.com')
    expect(linkedText).toBe('https://example.com')
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('does nothing when confirming an empty URL on empty selection', async () => {
    const crepe = createCrepe({ defaultValue: 'hello' })

    await crepe.create()
    await waitForAsync()

    const before = crepe.editor.ctx.get(editorViewCtx).state.doc.toJSON()
    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(2, 2)
    await waitForAsync()

    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    const after = crepe.editor.ctx.get(editorViewCtx).state.doc.toJSON()
    expect(after).toEqual(before)
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('links only the edited range when another kind of selection replaced it', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world\n\nsecond' })

    await crepe.create()
    await waitForAsync()

    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(1, 6)
    await waitForAsync()

    const view = crepe.editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    await waitForAsync()
    expect(getEditTooltip()).toHaveAttribute('data-show', 'true')

    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.value = 'https://example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    expect(crepe.getMarkdown()).toBe(
      '[hello](https://example.com) world\n\nsecond\n'
    )
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('changes nothing when the edited range cannot be selected again', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world\n\nsecond' })

    await crepe.create()
    await waitForAsync()

    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(1, 6)
    await waitForAsync()

    const view = crepe.editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    await waitForAsync()
    // A host that refuses a transaction that only moves the selection.
    view.setProps({
      dispatchTransaction: (tr) => {
        if (tr.docChanged) view.updateState(view.state.apply(tr))
      },
    })

    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.value = 'https://example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    expect(crepe.getMarkdown()).toBe('hello world\n\nsecond\n')
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('adds a link of its own at a caret next to a link', async () => {
    const crepe = createCrepe({ defaultValue: '[docs](https://a.dev "A")' })

    await crepe.create()
    await waitForAsync()

    // The caret is right after the link.
    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(5, 5)
    await waitForAsync()

    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.value = 'https://b.dev'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    const ctx = crepe.editor.ctx
    const linkType = linkSchema.type(ctx)
    const links: [string, string, string | null][] = []
    ctx.get(editorViewCtx).state.doc.descendants((node) => {
      const mark = node.marks.find((m) => m.type === linkType)
      if (mark) links.push([node.text ?? '', mark.attrs.href, mark.attrs.title])
    })
    expect(links).toEqual([
      ['docs', 'https://a.dev', 'A'],
      ['https://b.dev', 'https://b.dev', null],
    ])
  })

  test('closes the edit tooltip when clicking outside', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world' })

    await crepe.create()
    await waitForAsync()

    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(1, 6)
    await waitForAsync()

    expect(getEditTooltip()).toHaveAttribute('data-show', 'true')

    const outside = document.createElement('div')
    document.body.appendChild(outside)
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await waitForAsync()

    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('keeps the edit tooltip open when clicking inside it', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world' })

    await crepe.create()
    await waitForAsync()

    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(1, 6)
    await waitForAsync()

    const tooltip = getEditTooltip()!
    expect(tooltip).toHaveAttribute('data-show', 'true')

    const input = tooltip.querySelector('input') as HTMLInputElement
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await waitForAsync()

    expect(getEditTooltip()).toHaveAttribute('data-show', 'true')
  })

  test('keeps the edit tooltip open when clicking inside it in a shadow root', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const root = document.createElement('div')
    shadow.appendChild(root)
    const crepe = createCrepe({ root, defaultValue: 'hello world' })

    await crepe.create()
    await waitForAsync()

    crepe.editor.ctx.get(linkTooltipAPI.key).addLink(1, 6)
    await waitForAsync()

    const tooltip = shadow.querySelector('.milkdown-link-edit')!
    tooltip
      .querySelector('input')!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, composed: true })
      )
    await waitForAsync()

    expect(tooltip).toHaveAttribute('data-show', 'true')
  })
})

describe('link tooltip edit of a link', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('changes the target and keeps the title', async () => {
    const crepe = createCrepe({
      defaultValue: '[docs](https://a.dev "A")',
    })

    await crepe.create()
    await waitForAsync()

    const ctx = crepe.editor.ctx
    const linkType = linkSchema.type(ctx)
    const mark = ctx
      .get(editorViewCtx)
      .state.doc.nodeAt(1)!
      .marks.find((m) => m.type === linkType)!
    ctx.get(linkTooltipAPI.key).editLink(mark, 1, 5)
    await waitForAsync()

    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.value = 'https://b.dev'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await waitForAsync()

    expect(crepe.getMarkdown()).toBe('[docs](https://b.dev "A")\n')
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  const open = async (markdown = '[docs](https://a.dev "A")') => {
    const crepe = createCrepe({ defaultValue: markdown })
    await crepe.create()
    await waitForAsync()

    const ctx = crepe.editor.ctx
    const linkType = linkSchema.type(ctx)
    const view = ctx.get(editorViewCtx)
    const mark = view.state.doc
      .nodeAt(1)!
      .marks.find((m) => m.type === linkType)!
    ctx.get(linkTooltipAPI.key).editLink(mark, 1, 5)
    await waitForAsync()
    return { crepe, view }
  }

  const type = (value: string) => {
    const input = getEditTooltip()!.querySelector('input') as HTMLInputElement
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return input
  }

  const clickOutside = async () => {
    document.body.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    )
    await waitForAsync()
  }

  test('saves the target on a click outside, without a scroll', async () => {
    const { crepe, view } = await open()
    const scrolled: boolean[] = []
    view.setProps({
      dispatchTransaction: (tr) => {
        if (tr.docChanged) scrolled.push(tr.scrolledIntoView)
        view.updateState(view.state.apply(tr))
      },
    })

    type('https://b.dev')
    await clickOutside()

    expect(crepe.getMarkdown()).toBe('[docs](https://b.dev "A")\n')
    expect(scrolled).toEqual([false])
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test.each(['', '  ', 'https://a.dev', 'javascript:alert(1)'])(
    'writes nothing on a click outside with %j',
    async (value) => {
      const { view } = await open()
      const before = view.state.doc

      type(value)
      await clickOutside()

      expect(view.state.doc).toBe(before)
      expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
    }
  )

  test('discards the target on Escape, also with a click after it', async () => {
    const { view } = await open()
    const before = view.state.doc

    type('https://b.dev').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    await clickOutside()

    expect(view.state.doc).toBe(before)
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })

  test('writes nothing on a click outside in a read-only editor', async () => {
    const { crepe, view } = await open()
    const before = view.state.doc

    type('https://b.dev')
    crepe.setReadonly(true)
    await clickOutside()

    expect(view.state.doc).toBe(before)
    expect(getEditTooltip()).toHaveAttribute('data-show', 'false')
  })
})
