import type { Editor } from '@milkdown/core'

import { TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import { mdxComponentsConfig } from '..'
import { viewOf, withEditor } from './test-utils'

const guard = 'img.ProseMirror-separator'

const setCaret = (editor: Editor, pos: number) => {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

const press = (editor: Editor, key: string, init: KeyboardEventInit = {}) => {
  const view = viewOf(editor)
  const event = new KeyboardEvent('keydown', { key, ...init })
  const handled = !!view.someProp('handleKeyDown', (f) => f(view, event))
  return { handled, head: view.state.selection.head }
}

// The places of `a <Kbd>k</Kbd> b`: 1 `a ` 3, 4 `k` 5 in the element,
// 6 ` b` 8.
const markdown = 'a <Kbd>k</Kbd> b\n'

describe('mdx caret', () => {
  it('guards the caret right after an element', async () => {
    await withEditor(markdown, (editor) => {
      const { dom } = viewOf(editor)
      setCaret(editor, 6)

      const element = dom.querySelector('[data-type="mdx-jsx-text"]')!
      expect(dom.querySelectorAll(guard)).toHaveLength(1)
      expect(element.nextElementSibling?.matches(guard)).toBe(true)
    })
  })

  it('guards the caret at the start of an element', async () => {
    await withEditor(markdown, (editor) => {
      const { dom } = viewOf(editor)
      setCaret(editor, 4)

      const content = dom.querySelector('.milkdown-mdx-jsx-content')!
      expect(dom.querySelectorAll(guard)).toHaveLength(1)
      expect(content.firstElementChild?.matches(guard)).toBe(true)
    })
  })

  it('guards the caret at the start of a line that starts with an element', async () => {
    await withEditor('<Kbd>k</Kbd> b\n', (editor) => {
      const { dom } = viewOf(editor)
      setCaret(editor, 1)

      expect(dom.querySelectorAll(guard)).toHaveLength(1)
      expect(dom.querySelector('p')!.firstElementChild?.matches(guard)).toBe(
        true
      )
    })
  })

  it('has no guard where the browser has the caret right', async () => {
    await withEditor(markdown, (editor) => {
      const { dom } = viewOf(editor)

      // In text, before the element after text, and at the end of the
      // text of the element.
      for (const pos of [2, 3, 5, 7]) {
        setCaret(editor, pos)
        expect(dom.querySelectorAll(guard)).toHaveLength(0)
      }
    })
  })

  it('has no guard for a range', async () => {
    await withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 6, 8))
      )

      expect(view.dom.querySelectorAll(guard)).toHaveLength(0)
    })
  })

  it('does not write the guard', async () => {
    await withEditor(markdown, (editor) => {
      setCaret(editor, 6)
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('!'))

      expect(view.state.doc.textContent).toBe('a k! b')
      expect(view.dom.querySelectorAll('img')).toHaveLength(0)
    })
  })

  it('goes in and out of an element one place at a time', async () => {
    await withEditor(markdown, (editor) => {
      setCaret(editor, 3)
      expect(press(editor, 'ArrowRight')).toEqual({ handled: true, head: 4 })

      setCaret(editor, 5)
      expect(press(editor, 'ArrowRight')).toEqual({ handled: true, head: 6 })
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 5 })

      setCaret(editor, 4)
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 3 })
    })
  })

  it('stops at an edge one character after it, going back', async () => {
    await withEditor(markdown, (editor) => {
      // The browser goes from 7 to the end of the text in the element.
      setCaret(editor, 7)
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 6 })

      // And from 5 to the end of the text before the element.
      setCaret(editor, 5)
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 4 })
    })
  })

  it('takes a character of two code units as one', async () => {
    await withEditor('<Kbd>k</Kbd>😀b\n', (editor) => {
      // The places: 2 `k` 3 in the element, 4 `😀` 6 `b` 7.
      setCaret(editor, 6)
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 4 })

      setCaret(editor, 7)
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: false, head: 7 })
    })
  })

  it('leaves other moves to the browser', async () => {
    await withEditor(markdown, (editor) => {
      setCaret(editor, 2)
      expect(press(editor, 'ArrowRight')).toEqual({ handled: false, head: 2 })
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: false, head: 2 })

      // A range is made by the browser.
      setCaret(editor, 5)
      expect(press(editor, 'ArrowRight', { shiftKey: true })).toEqual({
        handled: false,
        head: 5,
      })
      expect(press(editor, 'ArrowUp')).toEqual({ handled: false, head: 5 })
    })
  })

  it('goes back with the right arrow in text from right to left', async () => {
    await withEditor(markdown, (editor) => {
      viewOf(editor).dom.style.direction = 'rtl'

      setCaret(editor, 6)
      expect(press(editor, 'ArrowRight')).toEqual({ handled: true, head: 5 })
      expect(press(editor, 'ArrowLeft')).toEqual({ handled: true, head: 6 })
    })
  })

  it('leaves an element whose view shows no content to the editor', async () => {
    await withEditor(
      'a <Badge /> b\n',
      (editor) => {
        // The places: 1 `a ` 3, the element, 5 ` b` 7. The place in the
        // element is not on the screen.
        setCaret(editor, 3)
        expect(press(editor, 'ArrowRight')).toEqual({ handled: false, head: 3 })

        setCaret(editor, 5)
        expect(press(editor, 'ArrowLeft')).toEqual({ handled: false, head: 5 })
      },
      {
        config: (ctx) => {
          ctx.set(mdxComponentsConfig.key, {
            components: {
              Badge: {
                content: 'none',
                render: () => ({ dom: document.createElement('span') }),
              },
            },
          })
        },
      }
    )
  })

  it('goes from an element to the one it is in', async () => {
    await withEditor('<A><B>b</B></A>\n', (editor) => {
      // The places: 1 `<A>` 2 `<B>` 3 `b` 4 `</B>` 5 `</A>` 6.
      setCaret(editor, 1)
      const heads = [1, 2, 3, 4, 5].map((pos) => {
        setCaret(editor, pos)
        return press(editor, 'ArrowRight').head
      })
      expect(heads).toEqual([2, 3, 3, 5, 6])
    })
  })
})
