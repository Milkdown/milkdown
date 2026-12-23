import type { Editor } from '@milkdown/core'

import { editorViewOptionsCtx } from '@milkdown/core'
import { clipboard } from '@milkdown/plugin-clipboard'
import { commonmark } from '@milkdown/preset-commonmark'
import { AllSelection, NodeSelection, Plugin } from '@milkdown/prose/state'
import { $prose, setMarkdown } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import { frontmatter } from '..'
import {
  docOf,
  drop,
  historyPlugin,
  markdownOf,
  paste,
  press,
  redoIn,
  select,
  selectionOf,
  type,
  undoIn,
  viewOf,
  withEditor,
} from './test-utils'

const plugins = [commonmark, frontmatter, historyPlugin, clipboard]
const options = { plugins }
const cursor = (pos: number) => ({ type: 'text', anchor: pos, head: pos })

const source = '---\na: 1\n---\n\nbody\n\nnext\n'
const original =
  'doc(frontmatter("a: 1"), paragraph("body"), paragraph("next"))'
// From after `a:` in the frontmatter to after `bo` in the body.
const FROM = 3
const TO = 9

function cut(editor: Editor) {
  const view = viewOf(editor)
  const event = new Event('cut', { bubbles: true, cancelable: true })
  const clipboardData = { clearData: () => {}, setData: () => {} }
  Object.defineProperty(event, 'clipboardData', { value: clipboardData })
  view.dom.dispatchEvent(event)
}

describe('frontmatterBoundaryPlugin', () => {
  const deleted = 'doc(frontmatter("a:"), paragraph("dy"), paragraph("next"))'
  const deletedMarkdown = '---\na:\n---\n\ndy\n\nnext\n'

  it.each([
    ['Backspace', (editor: Editor) => press(editor, 'Backspace')],
    ['Delete', (editor: Editor) => press(editor, 'Delete')],
    ['a cut', cut],
  ])('keeps the two sides apart on %s', async (_name, run) => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        run(editor)
        expect(docOf(editor)).toBe(deleted)
        expect(selectionOf(editor)).toEqual(cursor(5))
        expect(markdownOf(editor)).toBe(deletedMarkdown)

        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
        expect(markdownOf(editor)).toBe(source)
        expect(redoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(deleted)
      },
      options
    )
  })

  it('needs no empty block when the joined block was the last one', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        select(editor, FROM, TO)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(frontmatter("a:"), paragraph("dy"))')
        expect(selectionOf(editor)).toEqual(cursor(5))
        expect(markdownOf(editor)).toBe('---\na:\n---\n\ndy\n')
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), paragraph("body"))'
        )
      },
      options
    )
  })

  it('puts typed text in the body', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        type(editor, 'XY')
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("XYdy"), paragraph("next"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(7))
        expect(markdownOf(editor)).toBe('---\na:\n---\n\nXYdy\n\nnext\n')

        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
      },
      options
    )
  })

  it('puts the text of a plain insert in the body', async () => {
    await withEditor(
      source,
      (editor) => {
        // One replace of the selection, as the view makes it from a
        // change of the DOM outside a composition.
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText('OK', FROM, TO))
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("OKdy"), paragraph("next"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(7))
      },
      options
    )
  })

  it('deletes the selection when a composition starts', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        const view = viewOf(editor)
        view.dom.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        expect(docOf(editor)).toBe(deleted)
        expect(selectionOf(editor)).toEqual(cursor(5))
      },
      options
    )
  })

  // The selection ends at the end of a block of the body. The delete
  // leaves no text of the body to hold the cursor.
  it('puts the cursor in the body when a composition starts', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, 11)
        const view = viewOf(editor)
        view.dom.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph, paragraph("next"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(5))

        // The delete and the move of the cursor are one step.
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
      },
      options
    )
  })

  // Another plugin can refuse the delete. The selection then stays.
  it('keeps the selection when the delete of a composition is refused', async () => {
    const frozen = $prose(
      () => new Plugin({ filterTransaction: (tr) => !tr.docChanged })
    )
    await withEditor(
      '---\na: 1\n---\n\n\n\nnext\n',
      (editor) => {
        select(editor, FROM, 7)
        const before = { doc: docOf(editor), selection: selectionOf(editor) }
        const view = viewOf(editor)
        view.dom.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        expect({ doc: docOf(editor), selection: selectionOf(editor) }).toEqual(
          before
        )
      },
      { plugins: [...plugins, frozen] }
    )
  })

  it('deletes nothing when a composition starts in a read-only editor', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        const view = viewOf(editor)
        expect(view.editable).toBe(false)
        view.dom.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        expect(docOf(editor)).toBe(original)
      },
      {
        ...options,
        config: (ctx) =>
          ctx.update(editorViewOptionsCtx, (prev) => ({
            ...prev,
            editable: () => false,
          })),
      }
    )
  })

  it('keeps the selection when a composition starts in one block', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, 1, 3)
        const view = viewOf(editor)
        view.dom.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        expect(docOf(editor)).toBe(original)
        expect(selectionOf(editor)).toEqual({
          type: 'text',
          anchor: 1,
          head: 3,
        })
      },
      options
    )
  })

  // A fix during a composition moves the text under it, and the input
  // method breaks. So a change of a composition stays as it is.
  it('does not fix a change of a composition', async () => {
    await withEditor(
      source,
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.insertText('OK', FROM, TO).setMeta('composition', 1)
        )
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:OKdy"), paragraph("next"))'
        )
      },
      options
    )
  })

  it('puts pasted text in the body', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        paste(editor, { 'text/plain': 'P' })
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("Pdy"), paragraph("next"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(6))
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(deleted)
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
      },
      options
    )
  })

  it.each([
    ['the clipboard plugin after frontmatter', plugins],
    [
      'the clipboard plugin before frontmatter',
      [commonmark, clipboard, frontmatter, historyPlugin],
    ],
    ['no clipboard plugin', [commonmark, frontmatter, historyPlugin]],
  ])('pastes lines into the body with %s', async (_name, used) => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        paste(editor, { 'text/plain': 'P\n\nQ' })
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("P"), paragraph("Qdy"), paragraph("next"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(9))
        expect(markdownOf(editor)).toBe('---\na:\n---\n\nP\n\nQdy\n\nnext\n')

        // The delete and the paste are two steps of the history.
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(deleted)
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
      },
      { plugins: used }
    )
  })

  // The selection ends at the end of a block of the body. The delete
  // leaves no text of the body to hold the cursor.
  it.each([
    ['plain text', { 'text/plain': 'P' }],
    ['HTML', { 'text/html': '<p>P</p>', 'text/plain': 'P' }],
  ])(
    'pastes into the body when the selection ends a block: %s',
    async (_, data) => {
      await withEditor(
        source,
        (editor) => {
          select(editor, FROM, 11)
          paste(editor, data)
          expect(docOf(editor)).toBe(
            'doc(frontmatter("a:"), paragraph("P"), paragraph("next"))'
          )
          expect(selectionOf(editor)).toEqual(cursor(6))

          // The paste goes into the block that the delete made, so the
          // history keeps the two as one step.
          expect(undoIn(editor)).toBe(true)
          expect(docOf(editor)).toBe(original)
        },
        options
      )
    }
  )

  it('pastes into the empty block that the delete leaves', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        select(editor, FROM, 11)
        paste(editor, { 'text/plain': 'P' })
        expect(docOf(editor)).toBe('doc(frontmatter("a:"), paragraph("P"))')
        expect(selectionOf(editor)).toEqual(cursor(6))
      },
      options
    )
  })

  it('pastes HTML into the body', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        paste(editor, { 'text/html': '<p>P</p><p>Q</p>', 'text/plain': 'P' })
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("P"), paragraph("Qdy"), paragraph("next"))'
        )
      },
      options
    )
  })

  it('pastes a document with a frontmatter into the body', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        paste(editor, { 'text/plain': '---\nb: 2\n---\n\nhello\n' })
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), code_block("b: 2"), paragraph("hellody"), paragraph("next"))'
        )
      },
      options
    )
  })

  // Another plugin can refuse the change that deletes the selection, as
  // the streaming plugin does during a stream. The paste then stops.
  it.each([
    ['plain text', { 'text/plain': 'P' }],
    ['HTML', { 'text/html': '<p>P</p>', 'text/plain': 'P' }],
  ])('pastes nothing when the deletion is refused: %s', async (_, data) => {
    const frozen = $prose(
      () => new Plugin({ filterTransaction: (tr) => !tr.docChanged })
    )
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        const before = docOf(editor)
        // JSDOM does not throw the error of an event handler. A second
        // paste shows that the handler did not stop.
        const view = viewOf(editor)
        const again = [vi.spyOn(view, 'pasteText'), vi.spyOn(view, 'pasteHTML')]
        try {
          paste(editor, data)
          again.forEach((spy) => expect(spy).not.toHaveBeenCalled())
          expect(docOf(editor)).toBe(before)
        } finally {
          again.forEach((spy) => spy.mockRestore())
        }
      },
      { plugins: [...plugins, frozen] }
    )
  })

  it('keeps the two sides apart when a drag moves the selection', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, TO)
        const view = viewOf(editor)
        const slice = view.state.selection.content()
        view.dragging = { slice, move: true } as typeof view.dragging
        drop(editor, {}, view.state.doc.content.size - 1)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("dy"), paragraph("next 1"), paragraph("bo"))'
        )
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(original)
      },
      options
    )
  })

  it('moves the text of a list item out of its list', async () => {
    await withEditor(
      '---\na: 1\n---\n\n- item\n- two\n',
      (editor) => {
        select(editor, FROM, 11)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("em"), bullet_list(list_item(paragraph("two"))))'
        )
        expect(markdownOf(editor)).toBe('---\na:\n---\n\nem\n\n- two\n')
      },
      options
    )
  })

  it('keeps the type of the joined textblock', async () => {
    await withEditor(
      '---\na: 1\n---\n\n## head\n',
      (editor) => {
        select(editor, FROM, 9)
        press(editor, 'Backspace')
        expect(markdownOf(editor)).toBe('---\na:\n---\n\n## ad\n')
      },
      options
    )
  })

  it('keeps the marks of the joined text', async () => {
    await withEditor(
      '---\na: 1\n---\n\n**bold** x\n',
      (editor) => {
        select(editor, FROM, 9)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph(strong("ld"), " x"))'
        )
        expect(markdownOf(editor)).toBe('---\na:\n---\n\n**ld** x\n')
      },
      options
    )
  })

  it('deletes the body to its end when the selection starts in the frontmatter', async () => {
    await withEditor(
      source,
      (editor) => {
        select(editor, FROM, viewOf(editor).state.doc.content.size - 1)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(frontmatter("a:"), paragraph)')
        expect(markdownOf(editor)).toBe('---\na:\n---\n')
      },
      options
    )
  })

  it('removes the frontmatter with a selection of all', async () => {
    await withEditor(
      source,
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(new AllSelection(view.state.doc))
        )
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(paragraph)')
        expect(markdownOf(editor)).toBe('')
      },
      options
    )
  })

  it('removes the frontmatter when the node is selected', async () => {
    await withEditor(
      source,
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
        )
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(paragraph("body"), paragraph("next"))')
      },
      options
    )
  })

  it('keeps a change of setMarkdown as it is', async () => {
    await withEditor(
      source,
      (editor) => {
        const next = '---\na: 2\n---\n\nBody\n\nnext\n'
        editor.action(setMarkdown(next))
        expect(markdownOf(editor)).toBe(next)
        editor.action(setMarkdown('---\na: 2\nBody\n---\n\nnext\n'))
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 2\\nBody"), paragraph("next"))'
        )
      },
      options
    )
  })

  it('also fixes a change in a read-only editor', async () => {
    await withEditor(
      source,
      (editor) => {
        const view = viewOf(editor)
        expect(view.editable).toBe(false)
        view.dispatch(view.state.tr.delete(FROM, TO))
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("dy"), paragraph("next"))'
        )
      },
      {
        ...options,
        config: (ctx) =>
          ctx.update(editorViewOptionsCtx, (prev) => ({
            ...prev,
            editable: () => false,
          })),
      }
    )
  })
})
