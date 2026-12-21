import { editorViewCtx } from '@milkdown/kit/core'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { describe, expect, test } from 'vitest'

import type { CrepeConfig } from '../crepe'

import { createCrepe } from '../../__test__/create-crepe'

const markdown =
  'a[^1] b[^2]\n\n[^1]: first note\n\n[^2]: second\n\n[^3]: unused\n'

async function setup(config?: CrepeConfig) {
  const crepe = createCrepe({ defaultValue: markdown, ...config })
  await crepe.create()
  const view = crepe.editor.ctx.get(editorViewCtx)
  const root = view.dom.parentElement!
  const tooltip = () =>
    root.querySelector<HTMLElement>('.milkdown-footnote-tooltip')
  const buttons = (scope: Element | null) =>
    [...(scope?.querySelectorAll('button') ?? [])].map((button) => button.title)
  const click = (scope: Element | null, title: string) =>
    scope?.querySelector<HTMLElement>(`button[title="${title}"]`)?.click()
  const select = (index: number) => {
    const positions: number[] = []
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'footnote_reference') positions.push(pos)
    })
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, positions[index]!)
      )
    )
  }
  // Markdown has no reference without a definition, so the definition is
  // removed from the document.
  const removeDefinition = (label: string) => {
    view.state.doc.forEach((node, pos) => {
      if (
        node.type.name === 'footnote_definition' &&
        node.attrs.label === label
      )
        view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
    })
  }
  return {
    crepe,
    view,
    root,
    tooltip,
    buttons,
    click,
    select,
    removeDefinition,
  }
}

describe('footnote tooltip', () => {
  test('shows the definition of a selected reference', async () => {
    const { tooltip, buttons, select } = await setup()
    expect(tooltip()?.dataset.show).not.toBe('true')

    select(0)
    expect(tooltip()?.dataset.show).toBe('true')
    expect(tooltip()?.querySelector('.footnote-preview')?.textContent).toBe(
      'first note'
    )
    expect(buttons(tooltip())).toEqual(['Go to footnote', 'Remove footnote'])
  })

  test('shows the definition of a hovered reference', async () => {
    const { view, tooltip } = await setup()
    view.dom
      .querySelector('sup')!
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))

    expect(tooltip()?.dataset.show).toBe('true')
    expect(tooltip()?.querySelector('.footnote-preview')?.textContent).toBe(
      'first note'
    )
  })

  test('goes away when the reference is not selected any more', async () => {
    const { view, tooltip, select } = await setup()
    select(0)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )

    expect(tooltip()?.dataset.show).toBe('false')
  })

  test('goes to the definition', async () => {
    const { view, tooltip, click, select } = await setup()
    select(0)
    click(tooltip(), 'Go to footnote')

    const { $from } = view.state.selection
    expect($from.node(1).type.name).toBe('footnote_definition')
    expect($from.node(1).attrs.label).toBe('1')
    expect(tooltip()?.dataset.show).toBe('false')
  })

  test('removes the reference and keeps the definition', async () => {
    const { crepe, tooltip, click, select } = await setup()
    select(0)
    click(tooltip(), 'Remove footnote')

    expect(crepe.getMarkdown()).toBe(
      'a b[^2]\n\n[^1]: first note\n\n[^2]: second\n\n[^3]: unused\n'
    )
  })

  test('adds the definition that a reference does not have', async () => {
    const { view, tooltip, buttons, click, select, removeDefinition } =
      await setup()
    removeDefinition('2')
    select(1)
    expect(tooltip()?.querySelector('.footnote-preview')?.textContent).toBe(
      'This footnote has no text'
    )
    expect(buttons(tooltip())).toEqual(['Add footnote text', 'Remove footnote'])

    click(tooltip(), 'Add footnote text')
    const definition = view.state.selection.$from.node(1)
    expect(definition.type.name).toBe('footnote_definition')
    expect(definition.attrs.label).toBe('2')
  })

  test('has no button that changes a readonly document', async () => {
    const { crepe, tooltip, buttons, select, removeDefinition } = await setup()
    removeDefinition('2')
    crepe.setReadonly(true)
    select(0)
    expect(buttons(tooltip())).toEqual(['Go to footnote'])

    select(1)
    expect(tooltip()?.dataset.show).toBe('true')
    expect(tooltip()?.querySelector('.footnote-preview')?.textContent).toBe(
      'This footnote has no text'
    )
    expect(buttons(tooltip())).toEqual([])
  })

  test('shows the text of an image and does not load the image', async () => {
    const { tooltip, select } = await setup({
      defaultValue:
        'a[^1]\n\n[^1]: see ![the alt text](https://example.com/a.png)\n',
    })
    select(0)

    const preview = tooltip()?.querySelector('.footnote-preview')
    expect(preview?.querySelector('img')).toBeNull()
    expect(preview?.textContent).toBe('see the alt text')
  })

  test('is worded by the locale', async () => {
    const { tooltip, buttons, select } = await setup({
      locale: { 'footnote.goToDefinition': 'Open note' },
    })
    select(0)

    expect(buttons(tooltip())).toEqual(['Open note', 'Remove footnote'])
  })

  test('stays on its reference when the document changes before it', async () => {
    const { view, tooltip } = await setup()
    view.dom
      .querySelectorAll('sup[data-type="footnote_reference"]')[1]!
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const preview = () =>
      tooltip()?.querySelector('.footnote-preview')?.textContent
    expect(preview()).toBe('second')

    view.dispatch(view.state.tr.insertText('more ', 1))
    expect(tooltip()?.dataset.show).toBe('true')
    expect(preview()).toBe('second')
  })

  test('stays when its reference is selected after the pointer left', async () => {
    const { view, tooltip, select } = await setup()
    const reference = view.dom.querySelector(
      'sup[data-type="footnote_reference"]'
    )!
    reference.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    reference.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    select(0)
    await new Promise((resolve) => setTimeout(resolve, 400))

    expect(tooltip()?.dataset.show).toBe('true')
  })

  test('is not there when the footnote format is excluded', async () => {
    const { crepe, view, root, tooltip } = await setup({
      exclude: ['Footnote'],
    })

    expect(tooltip()).toBeNull()
    expect(root.querySelector('.milkdown-footnote-actions')).toBeNull()
    expect(view.state.schema.nodes['footnote_reference']).toBeUndefined()
    expect(view.state.schema.nodes['footnote_definition']).toBeUndefined()
    // The footnotes are text.
    expect(crepe.getMarkdown()).toContain('a\\[^1]')
  })
})

describe('footnote definition buttons', () => {
  const definitions = (view: { dom: HTMLElement }) => [
    ...view.dom.querySelectorAll('dl[data-type="footnote_definition"]'),
  ]

  test('a definition with a reference goes back to it', async () => {
    const { view, buttons, click } = await setup()
    const [first] = definitions(view)
    expect(buttons(first!)).toEqual(['Back to text'])

    click(first!, 'Back to text')
    // After the first reference: `a` and the reference.
    expect(view.state.selection.from).toBe(3)
  })

  test('the remove button does nothing in a read-only document', async () => {
    const { crepe, view, buttons, click } = await setup()
    crepe.setReadonly(true)
    const [, , unused] = definitions(view)

    expect(buttons(unused!)).toEqual(['Remove unused footnote'])
    click(unused!, 'Remove unused footnote')
    expect(crepe.getMarkdown()).toBe(markdown)
  })

  test('a definition without a reference can be removed', async () => {
    const { crepe, view, buttons, click } = await setup()
    const [, , unused] = definitions(view)
    expect(buttons(unused!)).toEqual(['Remove unused footnote'])
    // The styles hide a button with this class in a read-only document.
    expect(
      unused!.querySelector('.milkdown-footnote-actions')?.className
    ).toContain('footnote-remove')

    click(unused!, 'Remove unused footnote')
    expect(crepe.getMarkdown()).toBe(
      'a[^1] b[^2]\n\n[^1]: first note\n\n[^2]: second\n'
    )
  })

  test('the definition around the selection is marked', async () => {
    const { view, tooltip, click, select } = await setup()
    select(0)
    click(tooltip(), 'Go to footnote')

    const [first, , unused] = definitions(view)
    expect(first!.classList.contains('footnote-active')).toBe(true)
    expect(unused!.classList.contains('footnote-active')).toBe(false)
  })
})
