import '@testing-library/jest-dom/vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SlashMenuRenderContext, SlashMenuState } from '../index'

import { Crepe } from '../../../core'
import { CrepeFeature } from '../../index'
import { menuAPI } from './index'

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

  test('is mounted when it is first shown', async () => {
    const crepe = new Crepe()
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    view.dispatch(view.state.tr.insertText('hello'))
    await wait(50)
    expect(getMenu()).toBeEmptyDOMElement()

    view.dispatch(view.state.tr.insertText('/', 1, 6))
    await wait(50)
    expect(getMenu()).toHaveAttribute('data-show', 'true')
    expect(
      getMenu()?.querySelectorAll('.menu-group li').length
    ).toBeGreaterThan(0)

    await crepe.destroy()
  })

  test('is mounted when it is shown by the API', async () => {
    const crepe = new Crepe()
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    crepe.editor.ctx.get(menuAPI.key).show(view.state.selection.from)

    expect(getMenu()).toHaveAttribute('data-show', 'true')
    expect(
      getMenu()?.querySelectorAll('.menu-group li').length
    ).toBeGreaterThan(0)

    await crepe.destroy()
  })

  // The add button puts a block in a list item when it adds after a nested
  // block. The menu it opens has to outlive the debounced update.
  test('opens in a list item for the API, not for a typed slash', async () => {
    const crepe = new Crepe({ defaultValue: '- a\n' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    // An empty paragraph after the text of the item.
    const end = view.state.doc.firstChild!.firstChild!.nodeSize
    const tr = view.state.tr.insert(
      end,
      view.state.schema.nodes.paragraph!.create()
    )
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)))
    expect(view.state.selection.$from.node(-1).type.name).toBe('list_item')

    const api = crepe.editor.ctx.get(menuAPI.key)
    api.show(view.state.selection.from)
    await wait(50)
    expect(getMenu()).toHaveAttribute('data-show', 'true')

    api.hide()
    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    expect(getMenu()).toHaveAttribute('data-show', 'false')

    await crepe.destroy()
  })

  test('can be destroyed before it is ever shown', async () => {
    const crepe = new Crepe()
    await crepe.create()
    await wait(50)
    expect(getMenu()).toBeEmptyDOMElement()

    await crepe.destroy()
    expect(getMenu()).toBeNull()
  })
})

describe('slash menu that the host renders', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  async function createWithRenderer(
    onUpdate?: (state: SlashMenuState, context: SlashMenuRenderContext) => void
  ) {
    const states: SlashMenuState[] = []
    let context: SlashMenuRenderContext | undefined
    const destroy = vi.fn()
    const crepe = new Crepe({
      featureConfigs: {
        [CrepeFeature.BlockEdit]: {
          renderMenu: (ctx) => {
            context = ctx
            return {
              update: (state) => {
                states.push(state)
                onUpdate?.(state, ctx)
              },
              destroy,
            }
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
    expect(getMenu()).toBeEmptyDOMElement()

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

  test('can close the menu from the first update', async () => {
    const { crepe, states } = await createWithRenderer((_, context) =>
      context.hide()
    )

    // The editor was created, and the menu is still closed.
    expect(states).toHaveLength(1)
    expect(states[0]).toMatchObject({ show: false })

    await crepe.destroy()
  })

  test('gets no text while the menu is closed', async () => {
    const { crepe, view, states } = await createWithRenderer()

    view.dispatch(view.state.tr.insertText('secret'))
    await wait(50)

    expect(states).toHaveLength(1)

    await crepe.destroy()
  })

  test('stays closed when the host closes it for a filter', async () => {
    const { crepe, view, states } = await createWithRenderer(
      (state, context) => {
        if (state.show && state.filter === 'q') context.hide()
      }
    )

    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    view.dispatch(view.state.tr.insertText('q'))
    await wait(50)

    expect(states.map((state) => state.show)).toEqual([
      false,
      true,
      true,
      false,
    ])
    expect(getMenu()).toHaveAttribute('data-show', 'false')

    await crepe.destroy()
  })

  test('gets no text of a block that has no slash', async () => {
    const { crepe, view, states } = await createWithRenderer()

    // Two paragraphs: `quote` and `/h`, with the caret in the second.
    view.dispatch(view.state.tr.insertText('quote'))
    view.dispatch(view.state.tr.split(view.state.selection.from))
    view.dispatch(view.state.tr.insertText('/h'))
    await wait(50)
    expect(states.at(-1)).toMatchObject({ show: true, filter: 'h' })

    // To the end of the first paragraph.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 6))
    )
    await wait(50)

    expect(states.at(-1)).toMatchObject({ show: false, filter: '' })
    expect(states.some((state) => state.filter === 'quote')).toBe(false)

    await crepe.destroy()
  })

  test('removes the container when the renderer throws on destroy', async () => {
    const { crepe, view, destroy } = await createWithRenderer()
    destroy.mockImplementation(() => {
      throw new Error('host')
    })
    // The container is in the document once the menu was open.
    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    expect(getMenu()).not.toBeNull()

    await crepe.destroy().catch(() => {})

    expect(getMenu()).toBeNull()
  })

  test('does not run an item after the editor is destroyed', async () => {
    const { crepe, view, states, context } = await createWithRenderer()

    view.dispatch(view.state.tr.insertText('/quo'))
    await wait(50)
    const item = states.at(-1)!.groups[0]!.items[0]!
    const onRun = vi.spyOn(item, 'onRun')
    await crepe.destroy()

    context.run(item)
    expect(onRun).not.toHaveBeenCalled()
  })

  test('is destroyed with the editor', async () => {
    const { crepe, destroy } = await createWithRenderer()

    await crepe.destroy()

    expect(destroy).toHaveBeenCalledOnce()
  })
})
