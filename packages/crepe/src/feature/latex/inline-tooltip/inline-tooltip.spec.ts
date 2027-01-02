import '@testing-library/jest-dom/vitest'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { ShallowRef } from 'vue'

import { editorViewCtx } from '@milkdown/kit/core'
import { undoDepth } from '@milkdown/kit/prose/history'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test } from 'vitest'

import { createCrepe } from '../../../__test__/create-crepe'
import { mathInlineId } from '../inline-latex'

function waitForAsync() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function findMathInlinePos(doc: Node) {
  let pos: number | undefined
  doc.descendants((node, currentPos) => {
    if (node.type.name === mathInlineId) {
      pos = currentPos
      return false
    }
    return true
  })
  return pos
}

describe('latex inline tooltip', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('should show in edit mode', async () => {
    const crepe = createCrepe({
      defaultValue: '$x$',
    })

    await crepe.create()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const pos = findMathInlinePos(view.state.doc)
    expect(pos).toBeTypeOf('number')

    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos!))
    )
    await waitForAsync()

    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect((view.state.selection as NodeSelection).node.type.name).toBe(
      mathInlineId
    )
    expect(
      document.body.querySelector('.milkdown-latex-inline-edit')
    ).toHaveAttribute('data-show', 'true')
  })

  test('should not show in readonly editor', async () => {
    const crepe = createCrepe({
      defaultValue: '$x$',
    }).setReadonly(true)

    await crepe.create()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const pos = findMathInlinePos(view.state.doc)
    expect(pos).toBeTypeOf('number')

    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos!))
    )
    await waitForAsync()

    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect((view.state.selection as NodeSelection).node.type.name).toBe(
      mathInlineId
    )
    expect(
      document.body.querySelector('.milkdown-latex-inline-edit')
    ).toHaveAttribute('data-show', 'false')
  })

  const open = async () => {
    const crepe = createCrepe({ defaultValue: 'a $x$ b' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    const pos = findMathInlinePos(view.state.doc)!
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
    )
    await waitForAsync()
    const tooltip = document.body.querySelector<HTMLElement>(
      '.milkdown-latex-inline-edit'
    )!
    const type = (text: string) => {
      const app = (tooltip as unknown as Record<string, unknown>)
        .__vue_app__ as {
        _instance: { props: { innerView: ShallowRef<EditorView> } }
      }
      const inner = app._instance.props.innerView.value
      inner.dispatch(
        inner.state.tr.insertText(text, 0, inner.state.doc.content.size)
      )
      return inner
    }
    const press = async (target: Element) => {
      target.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, composed: true })
      )
      await waitForAsync()
    }
    return { crepe, view, pos, tooltip, type, press }
  }

  test('writes the value on a click outside, as one step', async () => {
    const { crepe, view, tooltip, type, press } = await open()
    const depth = undoDepth(view.state)

    type('y')
    await press(document.body)

    expect(crepe.getMarkdown()).toBe('a $y$ b\n')
    expect(undoDepth(view.state)).toBe(depth + 1)
    expect(tooltip).toHaveAttribute('data-show', 'false')
  })

  test.each(['', ' ', 'x'])(
    'writes nothing on a click outside with %j',
    async (value) => {
      const { view, tooltip, type, press } = await open()
      const before = view.state.doc

      type(value)
      await press(document.body)

      expect(view.state.doc).toBe(before)
      expect(tooltip).toHaveAttribute('data-show', 'false')
    }
  )

  test('stays open on a click in it and on the math', async () => {
    const { view, pos, tooltip, type, press } = await open()
    const before = view.state.doc

    type('y')
    await press(tooltip.querySelector('.ProseMirror')!)
    await press(view.nodeDOM(pos) as Element)

    expect(view.state.doc).toBe(before)
    expect(tooltip).toHaveAttribute('data-show', 'true')
  })

  test('Escape drops the value and keeps the math selected', async () => {
    const { view, tooltip, type, press } = await open()
    const before = view.state.doc

    type('y').dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    )
    await press(document.body)

    expect(view.state.doc).toBe(before)
    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect(tooltip).toHaveAttribute('data-show', 'false')
  })
})
