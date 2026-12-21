import { editorViewCtx } from '@milkdown/kit/core'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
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
    expect(preview?.querySelector('img[src]')).toBeNull()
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

describe('footnote tooltip editor', () => {
  const innerOf = (tooltip: HTMLElement | null) =>
    tooltip?.querySelector<HTMLElement>('.footnote-preview .ProseMirror') ??
    null

  // The editor of the tooltip, by its DOM.
  async function open() {
    const context = await setup()
    context.select(0)
    const dom = innerOf(context.tooltip())!
    return { ...context, dom }
  }

  // Type `text` in an editor, at its selection, as the keyboard does.
  const typeIn = (dom: HTMLElement, text: string) => {
    dom.focus()
    const selection = dom.ownerDocument.getSelection()!
    const range = dom.ownerDocument.createRange()
    range.selectNodeContents(dom.querySelector('p')!)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)
    dom.querySelector('p')!.append(text)
    dom.dispatchEvent(new Event('input', { bubbles: true }))
  }

  // Paste `html` in an editor, at the end of its first paragraph.
  const pasteHTML = (dom: HTMLElement, html: string) => {
    dom.focus()
    const selection = dom.ownerDocument.getSelection()!
    const range = dom.ownerDocument.createRange()
    range.selectNodeContents(dom.querySelector('p')!)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)
    dom.ownerDocument.dispatchEvent(new Event('selectionchange'))
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => (type === 'text/html' ? html : ''),
      },
    })
    dom.dispatchEvent(event)
  }

  test('is editable, and readonly with the document', async () => {
    const { crepe, select, tooltip, dom } = await open()
    expect(dom.getAttribute('contenteditable')).toBe('true')
    expect(dom.getAttribute('aria-label')).toBe('Footnote text')

    crepe.setReadonly(true)
    select(0)
    expect(innerOf(tooltip())?.getAttribute('contenteditable')).toBe('false')
  })

  test('shows a change of the definition in the document', async () => {
    const { view, tooltip, dom } = await open()
    let pos = 0
    view.state.doc.forEach((node, offset) => {
      if (node.type.name === 'footnote_definition' && node.attrs.label === '1')
        pos = offset
    })
    // After `first`, in the paragraph of the definition.
    view.dispatch(view.state.tr.insertText(' and second', pos + 2 + 5))

    expect(dom.textContent).toBe('first and second note')
    // The same editor: it was not made again.
    expect(innerOf(tooltip())).toBe(dom)
    expect(tooltip()?.dataset.show).toBe('true')
  })

  test('goes away with its definition', async () => {
    const { tooltip, removeDefinition } = await open()
    removeDefinition('1')

    expect(innerOf(tooltip())).toBeNull()
    expect(tooltip()?.querySelector('.footnote-preview')?.textContent).toBe(
      'This footnote has no text'
    )
  })

  test('writes what is typed to the definition', async () => {
    const { crepe, dom } = await open()
    typeIn(dom, '!')
    // The DOM observer of the editor reads the change after this turn.
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(crepe.getMarkdown()).toContain('[^1]: first note!')
  })

  test('shows the document again when the document refuses a change', async () => {
    const { crepe, view, dom } = await open()
    const dispatch = view.dispatch
    // As a `filterTransaction` that refuses each change.
    view.dispatch = () => {}
    typeIn(dom, '!')
    await new Promise((resolve) => setTimeout(resolve, 50))
    view.dispatch = dispatch

    expect(crepe.getMarkdown()).toContain('[^1]: first note\n')
    expect(dom.textContent).toBe('first note')
  })

  test('pastes the text of a definition, not the definition', async () => {
    const { crepe, view, dom } = await open()
    const html =
      '<p>more</p><dl data-type="footnote_definition" data-label="2">' +
      '<dt>2</dt><dd><p>pasted</p></dd></dl>'
    pasteHTML(dom, html)

    const labels: string[] = []
    view.state.doc.descendants((node) => {
      if (node.type.name === 'footnote_definition')
        labels.push(node.attrs.label)
    })
    expect(labels).toEqual(['1', '2', '3'])
    expect(crepe.getMarkdown()).toContain('pasted')
    expect(() => view.state.doc.check()).not.toThrow()
  })

  test('keeps how open a pasted slice is, without the definition', async () => {
    const { view, dom } = await open()
    // A full paragraph, then a part of the paragraph of a definition:
    // the slice is closed at its start, and open at its end.
    pasteHTML(
      dom,
      '<p data-pm-slice="0 2 []">more</p>' +
        '<dl data-type="footnote_definition" data-label="9">' +
        '<dt>9</dt><dd><p>pasted</p></dd></dl>'
    )

    const blocks: string[] = []
    view.state.doc.forEach((node) => {
      if (node.type.name === 'footnote_definition' && node.attrs.label === '1')
        node.forEach((child) => blocks.push(child.textContent))
    })
    expect(blocks).toEqual(['first note', 'more', 'pasted'])
  })

  test('stays while one of its buttons has the focus', async () => {
    const context = await setup()
    // The tooltip of a reference that the pointer is on: it is not pinned.
    const reference = context.view.dom.querySelector('sup')!
    reference.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const tooltip = context.tooltip()!
    expect(tooltip.dataset.show).toBe('true')

    const dom = innerOf(tooltip)!
    dom.focus()
    const button = tooltip.querySelector('button')!
    button.focus()
    dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 300))

    expect(tooltip.dataset.show).toBe('true')
  })

  test('uses the HTML paste transform of the document', async () => {
    const { crepe, view, dom } = await open()
    view.setProps({
      transformPastedHTML: (html) => html.replace('secret', 'public'),
    })
    pasteHTML(dom, '<p>a secret word</p>')

    expect(crepe.getMarkdown()).toContain('a public word')
    expect(crepe.getMarkdown()).not.toContain('secret')
  })

  test('uses the paste rules of the document', async () => {
    const { crepe, view, dom } = await open()
    const { schema } = view.state
    view.setProps({
      transformPasted: (slice) =>
        new Slice(
          Fragment.from(
            schema.text(slice.content.textBetween(0, slice.content.size) + '!')
          ),
          0,
          0
        ),
    })
    pasteHTML(dom, '<p>word</p>')

    expect(crepe.getMarkdown()).toContain('[^1]: first noteword!')
  })

  test('keeps the text of a pasted definition that the document has', async () => {
    const { crepe, dom } = await open()
    // The definition `2` of the document, as a full node.
    pasteHTML(
      dom,
      '<dl data-pm-slice="0 0 []" data-type="footnote_definition" ' +
        'data-label="2"><dt>2</dt><dd><p>second</p></dd></dl>'
    )

    expect(crepe.getMarkdown()).toContain('[^1]: first note\n\n    second')
  })

  test('keeps its editor when the definition is before the reference', async () => {
    const { crepe, tooltip, select } = await setup({
      defaultValue: '[^1]: first note\n\ntext[^1]\n',
    })
    select(0)
    const dom = innerOf(tooltip())!
    typeIn(dom, '!')
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(crepe.getMarkdown()).toBe('[^1]: first note!\n\ntext[^1]\n')
    // The reference moved, and the tooltip is still on it.
    expect(innerOf(tooltip())).toBe(dom)
    expect(tooltip()?.dataset.show).toBe('true')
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

describe('footnote menu', () => {
  async function open(text: string) {
    const context = await setup()
    const { view, root } = context
    const menu = () =>
      root.querySelector<HTMLElement>('.milkdown-footnote-menu')
    const options = () =>
      [...(menu()?.querySelectorAll('li') ?? [])].map((option) => [
        option.querySelector('.footnote-menu-label')?.textContent,
        option.querySelector('.footnote-menu-text')?.textContent,
        option.getAttribute('aria-selected'),
      ])
    const press = (key: string) =>
      view.someProp('handleKeyDown', (f) =>
        f(view, new KeyboardEvent('keydown', { key }))
      ) ?? false
    const type = (value: string) =>
      view.dispatch(view.state.tr.insertText(value))
    // After `a` and the first reference.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    if (text) type(text)
    return { ...context, menu, options, press, type }
  }

  test('opens with the footnotes when `[^` is typed', async () => {
    const { menu, options } = await open(' x[^')

    expect(menu()?.dataset.show).toBe('true')
    expect(options()).toEqual([
      ['1', 'first note', 'true'],
      ['2', 'second', 'false'],
      ['3', 'unused', 'false'],
    ])
  })

  test('filters by the label and by the content', async () => {
    const { menu, options, type } = await open(' x[^')
    type('sec')
    expect(options()).toEqual([['2', 'second', 'true']])

    type('x')
    expect(menu()?.dataset.show).toBe('false')
  })

  test('adds a reference to the chosen footnote', async () => {
    const { crepe, menu, press } = await open(' x[^')
    expect(press('ArrowDown')).toBe(true)
    expect(press('ArrowDown')).toBe(true)
    expect(press('Enter')).toBe(true)

    expect(crepe.getMarkdown()).toContain('a[^1] x[^3] b[^2]')
    expect(menu()?.dataset.show).toBe('false')
    // No definition is added.
    expect(crepe.getMarkdown().match(/^\[\^3\]:/gm)).toHaveLength(1)
  })

  test('adds a reference on a click', async () => {
    const { crepe, menu } = await open(' x[^')
    menu()?.querySelectorAll('li')[1]?.click()

    expect(crepe.getMarkdown()).toContain('a[^1] x[^2] b[^2]')
  })

  test('stays closed after Escape', async () => {
    const { menu, press, type } = await open(' x[^')
    expect(press('Escape')).toBe(true)
    expect(menu()?.dataset.show).toBe('false')

    type('1')
    expect(menu()?.dataset.show).toBe('false')
  })

  test('leaves the keys to the editor when it is closed', async () => {
    const { crepe, press } = await open(' x[^')
    press('Escape')
    // Enter splits the paragraph. It does not add a reference.
    press('Enter')

    expect(crepe.getMarkdown()).toContain('a[^1] x\\[^\n\n&#x20;b[^2]')
  })

  test('finds a label as markdown compares it', async () => {
    const { view, root } = await setup({
      defaultValue: 'a[^SS]\n\n[^SS]: note\n',
    })
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    view.dispatch(view.state.tr.insertText(' x[^ß'))

    const menu = root.querySelector<HTMLElement>('.milkdown-footnote-menu')
    expect(menu?.dataset.show).toBe('true')
    expect(menu?.querySelector('.footnote-menu-label')?.textContent).toBe('SS')
  })

  test('tells the editor which option is active', async () => {
    const { view, menu, press } = await open(' x[^')
    const active = () => view.dom.getAttribute('aria-activedescendant')
    const selected = () => menu()?.querySelector('[aria-selected="true"]')?.id

    expect(view.dom.getAttribute('aria-controls')).toBe(
      menu()?.querySelector('ul')?.id
    )
    expect(active()).toBeTruthy()
    expect(active()).toBe(selected())
    press('ArrowDown')
    expect(active()).toBe(selected())
    expect(menu()?.querySelectorAll('li')[1]?.id).toBe(active())

    press('Escape')
    expect(view.dom.hasAttribute('aria-controls')).toBe(false)
    expect(view.dom.hasAttribute('aria-activedescendant')).toBe(false)
  })

  test('leaves a key with a modifier to the editor', async () => {
    const { view } = await open(' x[^')
    const count = () => {
      let references = 0
      view.state.doc.descendants((node) => {
        if (node.type.name === 'footnote_reference') references += 1
      })
      return references
    }
    for (const key of ['Enter', 'Tab'])
      view.someProp('handleKeyDown', (f) =>
        f(view, new KeyboardEvent('keydown', { key, shiftKey: true }))
      )

    expect(count()).toBe(2)
  })

  test('stays closed after Escape when the text before it changes', async () => {
    const { view, menu, press } = await open(' x[^')
    press('Escape')
    // At the start of the document. The cursor stays after `[^`.
    view.dispatch(view.state.tr.insertText('zz', 1))

    expect(menu()?.dataset.show).toBe('false')
  })

  test('opens again when the closed `[^` is typed again', async () => {
    const { view, menu, press, type } = await open(' x[^')
    press('Escape')
    const { from } = view.state.selection
    view.dispatch(view.state.tr.delete(from - 1, from))
    expect(menu()?.dataset.show).toBe('false')

    type('^')
    expect(menu()?.dataset.show).toBe('true')
  })

  test('does not open for a change in another part of the document', async () => {
    const { view, menu } = await open(' x[^')
    // The menu closes, and the cursor comes back to the `[^`.
    const { from } = view.state.selection
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from))
    )
    expect(menu()?.dataset.show).toBe('false')

    // A change at the end of the document.
    view.dispatch(
      view.state.tr.insertText('z', view.state.doc.content.size - 1)
    )
    expect(menu()?.dataset.show).toBe('false')
  })

  test('does not open when a selection after the `[^` is deleted', async () => {
    const { view, menu } = await open(' x[^1 bc')
    const { from } = view.state.selection
    // The menu closes: no footnote fits `1 bc`. Then ` bc` is selected.
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, from - 3, from)
      )
    )
    view.dispatch(view.state.tr.deleteSelection())

    expect(menu()?.dataset.show).not.toBe('true')
  })

  test('takes its attributes from the editor when it goes away', async () => {
    const { crepe, view } = await open(' x[^')
    const { dom } = view
    expect(dom.hasAttribute('aria-activedescendant')).toBe(true)
    await crepe.destroy()

    expect(dom.hasAttribute('aria-controls')).toBe(false)
    expect(dom.hasAttribute('aria-activedescendant')).toBe(false)
  })

  test('closes when the cursor goes to another `[^`', async () => {
    const { view, menu } = await open(' x[^ y[^')
    expect(menu()?.dataset.show).toBe('true')
    // After the first `[^`.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 7))
    )

    expect(menu()?.dataset.show).toBe('false')
  })

  test('does not open at the start of a text block', async () => {
    const { view, menu, type } = await open('')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    type('[^')

    expect(menu()?.dataset.show).not.toBe('true')
  })

  test('is not there when the footnote format is excluded', async () => {
    const { root } = await setup({ exclude: ['Footnote'] })

    expect(root.querySelector('.milkdown-footnote-menu')).toBeNull()
  })
})
