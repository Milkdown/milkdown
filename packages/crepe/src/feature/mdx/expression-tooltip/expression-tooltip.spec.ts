import '@testing-library/jest-dom/vitest'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import { editorViewCtx, parserCtx, serializerCtx } from '@milkdown/kit/core'
import { undo, undoDepth } from '@milkdown/kit/prose/history'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nextTick, type ShallowRef } from 'vue'

import type { MdxExpressionTooltipConfig } from './index'

import { CrepeBuilder } from '../../../core'
import { mdx } from '../index'

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async (
    markdown: string,
    options: {
      readonly?: boolean
      expressionTooltip?: Partial<MdxExpressionTooltipConfig>
    } = {}
  ) => {
    const root = document.createElement('div')
    document.body.append(root)
    const builder = new CrepeBuilder({ root, defaultValue: markdown })
    builder.addFeature(mdx, {
      components: {
        Kbd: { content: 'inline', props: { title: { type: 'string' } } },
      },
      expressionTooltip: options.expressionTooltip,
    })
    if (options.readonly) builder.setReadonly(true)
    editors.push(builder)
    await builder.create()
    const view = builder.editor.ctx.get(editorViewCtx)
    const markdownOf = () => builder.getMarkdown()
    return { builder, view, markdownOf }
  }
}

function expressionPos(doc: Node, nth = 0) {
  let pos = -1
  let seen = 0
  doc.descendants((node, at) => {
    if (pos >= 0) return false
    if (node.type.name === 'mdx_text_expression' && seen++ === nth) pos = at
    return pos < 0
  })
  if (pos < 0) throw new Error('No expression')
  return pos
}

function waitForAsync() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function tooltip() {
  return document.body.querySelector<HTMLElement>(
    '.milkdown-mdx-expression-edit'
  )!
}

// The inner editor of the tooltip, from the props of its Vue app.
function innerView(): EditorView | null {
  const app = (tooltip() as unknown as Record<string, unknown>).__vue_app__ as {
    _instance: { props: { innerView: ShallowRef<EditorView | null> } }
  }
  return app._instance.props.innerView.value
}

async function selectExpression(view: EditorView, nth = 0) {
  const pos = expressionPos(view.state.doc, nth)
  view.dispatch(
    view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
  )
  await waitForAsync()
  await nextTick()
  return pos
}

function setInnerText(text: string) {
  const inner = innerView()!
  const { tr } = inner.state
  // The doc of the inner editor is a paragraph.
  tr.insertText(text, 0, inner.state.doc.content.size)
  inner.dispatch(tr)
}

function pressKey(key: string) {
  const inner = innerView()!
  inner.dom.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  )
}

describe('mdx expression tooltip', () => {
  const create = useEditors()

  test('shows for a node-selected expression with its source', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    expect(tooltip()).toHaveAttribute('data-show', 'false')

    await selectExpression(view)

    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('1 + 1')
    expect(tooltip().querySelector('.ProseMirror')).toHaveTextContent('1 + 1')
    const button = tooltip().querySelector('button')!
    expect(button).toHaveAttribute('aria-label', 'Confirm')
    expect(tooltip().querySelector('.invalid-message')).toHaveTextContent('')
  })

  test('does not show for a text selection', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    const pos = expressionPos(view.state.doc)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
    )
    await waitForAsync()
    expect(tooltip()).toHaveAttribute('data-show', 'false')

    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, 1, pos + 1)
      )
    )
    await waitForAsync()
    expect(tooltip()).toHaveAttribute('data-show', 'false')
  })

  test('does not show in a readonly editor', async () => {
    const { view } = await create('One plus one is {1 + 1}.', {
      readonly: true,
    })
    await selectExpression(view)
    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect(tooltip()).toHaveAttribute('data-show', 'false')
  })

  test('shows for an expression in an inline element', async () => {
    const { view } = await create('Press <Kbd>{key}</Kbd> now.')
    await selectExpression(view)
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('key')
  })

  test('writes a valid expression with Enter as one step', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)
    const depth = undoDepth(view.state)

    setInnerText('a + b')
    pressKey('Enter')

    expect(view.state.doc.nodeAt(pos)!.attrs.value).toBe('a + b')
    expect(markdownOf()).toBe('One plus one is {a + b}.\n')
    expect(undoDepth(view.state)).toBe(depth + 1)
    // The node is still selected, and the tooltip holds the new value.
    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    await waitForAsync()
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('a + b')

    undo(view.state, view.dispatch)
    expect(markdownOf()).toBe('One plus one is {1 + 1}.\n')
  })

  test('writes with the confirm button', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    setInnerText('2')

    tooltip()
      .querySelector('button')!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
      )

    expect(markdownOf()).toBe('One plus one is {2}.\n')
  })

  test('the markdown after an edit reads back as the same document', async () => {
    const { builder, view } = await create('Sum: {1 + 1} and {x}.')
    await selectExpression(view, 1)
    setInnerText('items.map((item) => item.name)')
    pressKey('Enter')

    const { ctx } = builder.editor
    const markdown = ctx.get(serializerCtx)(view.state.doc)
    expect(markdown).toBe(
      'Sum: {1 + 1} and {items.map((item) => item.name)}.\n'
    )
    expect(ctx.get(parserCtx)(markdown).eq(view.state.doc)).toBe(true)
  })

  test('does not write an invalid expression', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    const dispatch = vi.spyOn(view, 'dispatch')

    setInnerText('a +')
    pressKey('Enter')
    await nextTick()

    expect(dispatch).not.toHaveBeenCalled()
    expect(markdownOf()).toBe('One plus one is {1 + 1}.\n')
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(tooltip()).toHaveAttribute('data-invalid', 'true')
    expect(innerView()!.state.doc.textContent).toBe('a +')
    expect(innerView()!.dom).toHaveAttribute('aria-invalid', 'true')
    const message = tooltip().querySelector('.invalid-message')!
    expect(message).toHaveAttribute('role', 'alert')
    expect(message).toHaveTextContent('This expression is not valid.')

    // Typing again clears the mark.
    setInnerText('a + 1')
    await nextTick()
    expect(tooltip()).not.toHaveAttribute('data-invalid')
    expect(innerView()!.dom).not.toHaveAttribute('aria-invalid')
    expect(message).toHaveTextContent('')

    pressKey('Enter')
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(markdownOf()).toBe('One plus one is {a + 1}.\n')
  })

  test('the texts can be set', async () => {
    const { view } = await create('One plus one is {1 + 1}.', {
      expressionTooltip: { invalidText: 'Bad', confirmLabel: 'Apply' },
    })
    await selectExpression(view)
    expect(tooltip().querySelector('button')).toHaveAttribute(
      'aria-label',
      'Apply'
    )
    setInnerText('a +')
    pressKey('Enter')
    await nextTick()
    expect(tooltip().querySelector('.invalid-message')).toHaveTextContent('Bad')
  })

  test.each([
    ['b + 1', '{b + 1}'],
    ['a +', '{a}'],
    ['', '{a}'],
  ])('a click outside with %j leaves %j', async (text, expected) => {
    const { view, markdownOf } = await create('x {a} y')
    await selectExpression(view)

    setInnerText(text)
    document.body.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    )
    await waitForAsync()

    expect(markdownOf()).toBe(`x ${expected} y\n`)
    expect(tooltip().dataset.show).toBe('false')
  })

  test('dispatches nothing for an unchanged value', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    const dispatch = vi.spyOn(view, 'dispatch')

    pressKey('Enter')

    expect(dispatch).not.toHaveBeenCalled()
    expect(tooltip()).not.toHaveAttribute('data-invalid')
  })

  test('writes an empty expression and keeps the node', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)

    setInnerText('')
    pressKey('Enter')

    const node = view.state.doc.nodeAt(pos)!
    expect(node.type.name).toBe('mdx_text_expression')
    expect(node.attrs.value).toBe('')
    expect(markdownOf()).toBe('One plus one is {}.\n')
    // The tooltip opens again on the empty expression.
    await waitForAsync()
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('')
  })

  test('checks braces as they are typed', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)

    setInnerText('{a}')
    pressKey('Enter')

    expect(view.state.doc.nodeAt(pos)!.attrs.value).toBe('{a}')
    expect(markdownOf()).toBe('One plus one is {{a}}.\n')
  })

  test('Escape closes without writing and keeps the node selected', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)
    const dispatch = vi.spyOn(view, 'dispatch')
    const focus = vi.spyOn(view, 'focus')

    setInnerText('a + b')
    pressKey('Escape')

    expect(tooltip()).toHaveAttribute('data-show', 'false')
    expect(innerView()).toBeNull()
    expect(dispatch).not.toHaveBeenCalled()
    expect(focus).toHaveBeenCalled()
    expect(markdownOf()).toBe('One plus one is {1 + 1}.\n')
    const { selection } = view.state
    expect(selection).toBeInstanceOf(NodeSelection)
    expect(selection.from).toBe(pos)
  })

  test('Escape in the editor closes the open tooltip', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)

    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    view.dom.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(tooltip()).toHaveAttribute('data-show', 'false')
    expect(view.state.selection).toBeInstanceOf(NodeSelection)

    // With the tooltip closed, Escape is left to the editor.
    const again = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    view.dom.dispatchEvent(again)
    expect(again.defaultPrevented).toBe(false)
  })

  test('shows again when another expression is selected', async () => {
    const { view } = await create('Sum: {a} and {b}.')
    await selectExpression(view)
    pressKey('Escape')
    expect(tooltip()).toHaveAttribute('data-show', 'false')

    await selectExpression(view, 1)
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('b')
  })

  test('keeps what is typed while the document changes around the node', async () => {
    const { view, markdownOf } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    setInnerText('a + b')
    const inner = innerView()

    // A change from elsewhere, before the expression.
    view.dispatch(view.state.tr.insertText('X', 1))
    await waitForAsync()

    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()).toBe(inner)
    expect(innerView()!.state.doc.textContent).toBe('a + b')

    // The value is written to the node where it is now.
    pressKey('Enter')
    expect(markdownOf()).toBe('XOne plus one is {a + b}.\n')
  })

  test('shows the new value when the node is changed from elsewhere', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)
    setInnerText('a + b')

    view.dispatch(view.state.tr.setNodeAttribute(pos, 'value', 'c'))
    await waitForAsync()

    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('c')
  })

  test('closes and writes nothing when the editor is made read-only', async () => {
    const { builder, view, markdownOf } = await create(
      'One plus one is {1 + 1}.'
    )
    await selectExpression(view)
    setInnerText('a + b')
    const inner = innerView()!
    const dispatch = vi.spyOn(view, 'dispatch')

    builder.setReadonly(true)
    expect(tooltip()).toHaveAttribute('data-show', 'false')
    expect(innerView()).toBeNull()
    inner.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    tooltip()
      .querySelector('button')
      ?.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
      )
    expect(dispatch).not.toHaveBeenCalled()
    expect(markdownOf()).toBe('One plus one is {1 + 1}.\n')

    // It shows again for the selected node in an editable editor.
    builder.setReadonly(false)
    expect(tooltip()).toHaveAttribute('data-show', 'true')
    expect(innerView()!.state.doc.textContent).toBe('1 + 1')
  })

  test('stays closed after Escape while the document changes', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    pressKey('Escape')

    view.dispatch(view.state.tr.insertText('X', 1))
    await waitForAsync()
    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect(tooltip()).toHaveAttribute('data-show', 'false')
  })

  test('opens again after Escape with a click on the selected node', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    const pos = await selectExpression(view)
    pressKey('Escape')
    expect(tooltip()).toHaveAttribute('data-show', 'false')

    const node = view.state.doc.nodeAt(pos)!
    const event = new MouseEvent('mouseup')
    view.someProp('handleClickOn', (f) => f(view, pos, node, pos, event, true))
    expect(tooltip()).toHaveAttribute('data-show', 'true')
  })

  // The editor puts the cursor next to the node on the second press of
  // a double click, before the handler runs.
  test.each(['handleDoubleClickOn', 'handleTripleClickOn'] as const)(
    'selects the node and opens with %s',
    async (prop) => {
      const { view } = await create('One plus one is {1 + 1}.')
      const pos = await selectExpression(view)
      pressKey('Escape')
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
      )
      await waitForAsync()
      expect(tooltip()).toHaveAttribute('data-show', 'false')

      const node = view.state.doc.nodeAt(pos)!
      const event = new MouseEvent('mouseup')
      const handled = view.someProp(prop, (f) =>
        f(view, pos, node, pos, event, true)
      )
      await waitForAsync()
      expect(handled).toBe(true)
      expect(view.state.selection).toBeInstanceOf(NodeSelection)
      expect(view.state.selection.from).toBe(pos)
      expect(tooltip()).toHaveAttribute('data-show', 'true')
    }
  )

  test('keeps only the text of what is pasted', async () => {
    const { view } = await create('One plus one is {1 + 1}.')
    await selectExpression(view)
    const inner = innerView()!
    expect(Object.keys(inner.state.schema.nodes)).toEqual([
      'doc',
      'paragraph',
      'text',
    ])
    expect(Object.keys(inner.state.schema.marks)).toEqual([])
  })

  test('Escape closes the tooltip before the form of the props panel', async () => {
    const { view } = await create('Press <Kbd>{key}</Kbd> now.')
    // The panel shows only while the editor has the focus.
    view.focus()
    await selectExpression(view)
    const panel = document.body.querySelector<HTMLElement>(
      '.milkdown-mdx-props-panel'
    )!
    await new Promise((resolve) => requestAnimationFrame(resolve))
    panel.querySelector<HTMLButtonElement>('.mdx-props-edit')!.click()
    await nextTick()
    expect(panel.querySelector('form')).not.toBeNull()
    expect(tooltip()).toHaveAttribute('data-show', 'true')

    const escape = () =>
      view.dom.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        })
      )
    escape()
    await nextTick()
    expect(tooltip()).toHaveAttribute('data-show', 'false')
    expect(panel.querySelector('form')).not.toBeNull()

    escape()
    await nextTick()
    expect(panel.querySelector('form')).toBeNull()
  })
})
