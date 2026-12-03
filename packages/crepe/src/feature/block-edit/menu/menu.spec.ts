import '@testing-library/jest-dom/vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SlashMenuRenderContext, SlashMenuState } from '../index'

import { Crepe } from '../../../core'
import { CrepeFeature } from '../../index'

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function getMenu() {
  return document.body.querySelector<HTMLElement>('.milkdown-slash-menu')
}

describe('slash menu', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  // The slash provider debounces updates by 20ms. Escape inside that window
  // must not be undone by the update for the last keystroke.
  test('stays closed when Escape follows a keystroke', async () => {
    const crepe = new Crepe()
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // jsdom cannot focus the contenteditable element.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    expect(getMenu()).toHaveAttribute('data-show', 'true')

    view.dispatch(view.state.tr.insertText('h'))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(getMenu()).toHaveAttribute('data-show', 'false')

    await wait(50)
    expect(getMenu()).toHaveAttribute('data-show', 'false')

    await crepe.destroy()
  })
})

describe('slash menu that the host renders', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  async function createWithRenderer() {
    const states: SlashMenuState[] = []
    let context: SlashMenuRenderContext | undefined
    const destroy = vi.fn()
    const crepe = new Crepe({
      featureConfigs: {
        [CrepeFeature.BlockEdit]: {
          renderMenu: (ctx) => {
            context = ctx
            return { update: (state) => states.push(state), destroy }
          },
        },
      },
    })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // jsdom cannot focus the contenteditable element.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    return { crepe, view, states, destroy, context: context! }
  }

  test('gets the container and no menu of Crepe', async () => {
    const { crepe, states, context } = await createWithRenderer()

    expect(context.container).toHaveClass('milkdown-slash-menu')
    expect(context.container).toBeEmptyDOMElement()
    expect(states).toHaveLength(1)
    expect(states[0]).toMatchObject({ show: false, filter: '' })
    expect(states[0]!.size).toBeGreaterThan(0)

    await crepe.destroy()
  })

  test('gets the open state and the filtered items', async () => {
    const { crepe, view, states } = await createWithRenderer()

    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    expect(states.at(-1)).toMatchObject({ show: true, filter: '' })
    expect(getMenu()).toHaveAttribute('data-show', 'true')

    view.dispatch(view.state.tr.insertText('quo'))
    await wait(50)
    const state = states.at(-1)!
    expect(state).toMatchObject({ show: true, filter: 'quo', size: 1 })
    expect(state.groups.flatMap((group) => group.items)).toMatchObject([
      { key: 'quote', label: 'Quote', index: 0 },
    ])

    await crepe.destroy()
  })

  test('runs an item and closes', async () => {
    const { crepe, view, states, context } = await createWithRenderer()

    view.dispatch(view.state.tr.insertText('/quo'))
    await wait(50)
    context.run(states.at(-1)!.groups[0]!.items[0]!)

    expect(view.state.doc.firstChild?.type.name).toBe('blockquote')
    expect(view.state.doc.textContent).toBe('')
    expect(states.at(-1)).toMatchObject({ show: false })
    expect(getMenu()).toHaveAttribute('data-show', 'false')

    await crepe.destroy()
  })

  test('closes when nothing matches the filter', async () => {
    const { crepe, view, states } = await createWithRenderer()

    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    view.dispatch(view.state.tr.insertText('zzz'))
    await wait(50)

    expect(states.at(-1)).toMatchObject({ show: false })
    expect(states.every((state) => !state.show || state.size > 0)).toBe(true)

    await crepe.destroy()
  })

  test('is destroyed with the editor', async () => {
    const { crepe, destroy } = await createWithRenderer()

    await crepe.destroy()

    expect(destroy).toHaveBeenCalledOnce()
  })
})
