import type { EditorView } from '@milkdown/kit/prose/view'

import { editorViewCtx } from '@milkdown/kit/core'
import { closeHistory, undo } from '@milkdown/kit/prose/history'
import { TextSelection, type Transaction } from '@milkdown/kit/prose/state'
import { describe, expect, test, vi } from 'vitest'

import type { EmojiFeatureConfig } from './index'

import { createCrepe } from '../../__test__/create-crepe'
import { CrepeFeature } from '../index'

/// The provider waits 20ms before it shows the menu.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 40))

async function setup(defaultValue = '', config?: EmojiFeatureConfig) {
  const crepe = createCrepe({
    defaultValue,
    features: { [CrepeFeature.Emoji]: true },
    featureConfigs: { [CrepeFeature.Emoji]: config },
  })
  await crepe.create()
  const view = crepe.editor.ctx.get(editorViewCtx)
  // jsdom cannot focus the contenteditable element.
  vi.spyOn(view, 'hasFocus').mockReturnValue(true)

  const moveTo = (pos: number) =>
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
    )
  moveTo(TextSelection.atEnd(view.state.doc).from)

  const menu = () =>
    view.dom.parentElement!.querySelector<HTMLElement>('.milkdown-emoji-menu')
  const isOpen = () => menu()?.dataset.show === 'true'
  const names = () =>
    [...(menu()?.querySelectorAll('.emoji-menu-name') ?? [])].map(
      (name) => name.textContent
    )
  const active = () => menu()?.querySelector('.active')?.textContent
  const type = async (text: string) => {
    for (const char of text) {
      const { from, to } = view.state.selection
      const insert = () => view.state.tr.insertText(char, from, to)
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, to, char, insert)
      )
      if (!handled) view.dispatch(insert())
    }
    await settle()
  }
  const press = (key: string, init?: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    view.dom.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { crepe, view, moveTo, menu, isOpen, names, active, type, press }
}

describe('opening the emoji menu', () => {
  test('opens after a colon and two characters', async () => {
    const { isOpen, names, active, type, view } = await setup('a')
    await type(' :s')
    expect(isOpen()).toBe(false)

    await type('m')
    expect(isOpen()).toBe(true)
    expect(names()).toHaveLength(8)
    expect(active()).toBe('😃smiley')
    expect(view.dom.getAttribute('aria-activedescendant')).toMatch(/-0$/)

    await type('ile_c')
    expect(names()).toEqual(['smile_cat'])
  })

  test.each([
    ['', ':smile'],
    ['', '(:smile'],
    ['', '\u4e2d\u6587:smile'],
    ['# a', ' :smile'],
    ['- a', ' :smile'],
    ['| a |\n| - |\n| b |', ' :smile'],
  ])('opens in %j for %j', async (markdown, text) => {
    const { isOpen, type } = await setup(markdown)
    await type(text)
    expect(isOpen()).toBe(true)
  })

  test.each([
    ['', '10:30'],
    ['', 'a:smile'],
    ['', 'std::move'],
    ['', '/ :smile'],
    ['', ':zzzz'],
    ['`a`', ':smile'],
  ])('stays closed in %j for %j', async (markdown, text) => {
    const { isOpen, type } = await setup(markdown)
    await type(text)
    expect(isOpen()).toBe(false)
  })

  test('does not open in a read-only editor', async () => {
    const { crepe, isOpen, type } = await setup()
    crepe.setReadonly(true)
    await type(':smile')
    expect(isOpen()).toBe(false)
  })

  test('does not open for a text that the cursor comes to', async () => {
    const { isOpen, moveTo } = await setup('a :smile b')
    moveTo(9)
    await settle()
    expect(isOpen()).toBe(false)
  })
})

describe('using the emoji menu', () => {
  test.each(['Enter', 'Tab'])('%s takes the active emoji', async (key) => {
    const { crepe, isOpen, type, press } = await setup('**a**')
    await type(' :smile')
    expect(press(key)).toBe(true)
    await settle()

    expect(crepe.getMarkdown()).toBe('**a 😄**\n')
    expect(isOpen()).toBe(false)
  })

  test('the arrow keys move, and go around at the ends', async () => {
    const { active, type, press, crepe } = await setup()
    await type(':sm')
    const first = active()
    expect(press('ArrowUp')).toBe(true)
    expect(active()).not.toBe(first)
    expect(press('ArrowDown')).toBe(true)
    expect(active()).toBe(first)
    press('ArrowDown')
    const second = active()!
    press('Enter')
    expect(second).toContain(crepe.getMarkdown().trim())
  })

  test('a click takes an emoji in the middle of a line', async () => {
    const { crepe, menu, moveTo, type } = await setup('a  b')
    moveTo(3)
    await type(':tada')
    menu()!.querySelector('li')!.click()
    expect(crepe.getMarkdown()).toBe('a 🎉 b\n')
  })

  test('takes the emoji of the text, not of the drawn list', async () => {
    const { crepe, view, type, press } = await setup()
    await type(':sm')
    // Enter comes before the provider shows the change.
    view.dispatch(view.state.tr.insertText('irk'))
    press('Enter')
    expect(crepe.getMarkdown()).toBe('😏\n')
  })

  test('Escape closes it until another shortcode starts', async () => {
    const { isOpen, type, press } = await setup()
    await type(':sm')
    expect(press('Escape')).toBe(true)
    expect(isOpen()).toBe(false)

    await type('i')
    expect(isOpen()).toBe(false)
    expect(press('ArrowDown')).toBe(false)

    await type(' :sm')
    expect(isOpen()).toBe(true)
  })

  test('Escape is kept for each colon', async () => {
    const { isOpen, moveTo, type, press } = await setup()
    await type(':sm')
    press('Escape')
    await type(' :he')
    press('Escape')

    moveTo(4)
    await type('i')
    expect(isOpen()).toBe(false)
  })

  test('an undo does not open it again', async () => {
    const { crepe, view, isOpen, type, press } = await setup()
    await type(':smile')
    view.dispatch(closeHistory(view.state.tr))
    press('Enter')
    expect(crepe.getMarkdown()).toBe('😄\n')

    undo(view.state, view.dispatch)
    await settle()
    expect(crepe.getMarkdown()).toBe(':smile\n')
    expect(isOpen()).toBe(false)
  })

  test('a change of a collaborator does not open it', async () => {
    const { view, isOpen } = await setup()
    view.dispatch(
      view.state.tr
        .insertText(':smile')
        .setMeta('y-sync$', { isChangeOrigin: true })
    )
    await settle()
    expect(isOpen()).toBe(false)
  })

  // As `y-prosemirror` does it: it replaces the whole document, and then
  // sets the selection again.
  const collaborate = (
    { state, dispatch }: EditorView,
    change: (tr: Transaction) => Transaction
  ) => {
    const { doc, selection } = change(state.tr)
    const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content)
    dispatch(
      tr
        .setSelection(TextSelection.create(tr.doc, selection.from))
        .setMeta('y-sync$', { isChangeOrigin: true })
    )
  }

  test('stays open while a collaborator types before it', async () => {
    const { crepe, view, isOpen, moveTo, type, press } = await setup('a\n\nb')
    moveTo(5)
    await type(' :smile')
    collaborate(view, (tr) => tr.insertText('xy', 1))
    await settle()
    expect(isOpen()).toBe(true)

    press('Enter')
    expect(crepe.getMarkdown()).toBe('xya\n\nb 😄\n')
  })

  test('Escape is kept when a collaborator types', async () => {
    const { view, isOpen, moveTo, type, press } = await setup('a\n\nb')
    moveTo(5)
    await type(' :sm')
    press('Escape')
    collaborate(view, (tr) => tr.insertText('xy', 1))
    await type('i')
    expect(isOpen()).toBe(false)

    // A colon that a collaborator deletes is forgotten.
    collaborate(view, (tr) => tr.delete(8, 12))
    await type(':sm')
    expect(isOpen()).toBe(true)
  })

  test('closes when the editor loses the focus', async () => {
    const { view, isOpen, type } = await setup()
    await type(':smile')
    expect(isOpen()).toBe(true)
    view.dom.dispatchEvent(new FocusEvent('blur'))
    expect(isOpen()).toBe(false)
    expect(view.dom.hasAttribute('aria-controls')).toBe(false)
  })

  test('closes when the shortcode is typed to its end', async () => {
    const { crepe, isOpen, type } = await setup()
    await type(':smile')
    await type(':')
    expect(isOpen()).toBe(false)
    expect(crepe.getMarkdown()).toBe('😄\n')
  })

  test('leaves a key with a modifier to the editor', async () => {
    const { crepe, type, press } = await setup()
    await type(':smile')
    press('Enter', { shiftKey: true })
    expect(crepe.getMarkdown()).toContain(':smile')
  })
})

describe('the options of the emoji menu', () => {
  test('`suggestion: false` adds no menu', async () => {
    const { crepe, menu, type } = await setup('', { suggestion: false })
    await type(':sm')
    expect(menu()).toBeNull()
    await type('ile:')
    expect(crepe.getMarkdown()).toBe('😄\n')
  })

  test('`search` finds the emoji, also for a word that is not ASCII', async () => {
    const search = vi.fn((_: string) =>
      Array.from({ length: 10 }, (_, i) => ({ emoji: '😄', name: `n${i}` }))
    )
    const { crepe, names, type, press } = await setup('', { search })
    // The Chinese word for `happy`.
    await type(':\u5f00\u5fc3')
    expect(search).toHaveBeenLastCalledWith('\u5f00\u5fc3')
    expect(names()).toHaveLength(8)
    press('Enter')
    expect(crepe.getMarkdown()).toBe('😄\n')
  })
})
