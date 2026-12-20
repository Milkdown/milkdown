import type { Editor } from '@milkdown/core'
import type { EditorView } from '@milkdown/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { getFootnoteState, insertFootnoteCommand } from '..'
import { roundTrip, withEditor } from './test-utils'

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

// Type `text` at the selection. The last character goes through the
// input rules, as it does in a browser.
function type(view: EditorView, text: string) {
  const head = text.slice(0, -1)
  const last = text.slice(-1)
  if (head) view.dispatch(view.state.tr.insertText(head))
  const { from } = view.state.selection
  const handled = view.someProp('handleTextInput', (f) =>
    f(view, from, from, last, () => view.state.tr.insertText(last))
  )
  if (!handled) view.dispatch(view.state.tr.insertText(last))
}

// Put the cursor at the end of the block with the index `index`.
function cursorToEndOf(view: EditorView, index: number) {
  let pos = 0
  for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize
  const end = pos + view.state.doc.child(index).nodeSize - 1
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
  )
}

const shape = (view: EditorView) =>
  view.state.doc.content.content.map((node) =>
    node.type.name === 'footnote_definition'
      ? `def:${node.attrs.label}:${node.textContent}`
      : node.type.name
  )

const references = (view: EditorView) => {
  const labels: string[] = []
  view.state.doc.descendants((node) => {
    if (node.type.name === 'footnote_reference') labels.push(node.attrs.label)
  })
  return labels
}

describe('footnote reference input rule', () => {
  it('makes a reference and an empty definition', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, '[^note]')

      expect(references(view)).toEqual(['note'])
      expect(shape(view)).toEqual(['paragraph', 'def:note:'])
      // The cursor stays after the reference.
      expect(view.state.selection.$from.parent.type.name).toBe('paragraph')
      expect(view.state.selection.$from.nodeBefore?.type.name).toBe(
        'footnote_reference'
      )
      // An empty paragraph is `<br />` in markdown, in a definition too.
      expect(editor.action(getMarkdown())).toBe(
        'Hello[^note]\n\n[^note]: <br />\n'
      )
    }))

  it('adds no definition when the label has one', () =>
    withEditor('a[^1]\n\nb\n\n[^1]: note\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 1)
      type(view, '[^1]')

      expect(references(view)).toEqual(['1', '1'])
      expect(shape(view)).toEqual(['paragraph', 'paragraph', 'def:1:note'])
    }))

  it('keeps the new definition with the other definitions', () =>
    withEditor('a[^1]\n\n[^1]: note\n\nb\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 2)
      type(view, '[^2]')

      expect(shape(view)).toEqual([
        'paragraph',
        'def:1:note',
        'def:2:',
        'paragraph',
      ])
    }))

  it('puts the new definition in the order of the numbers', () =>
    withEditor(
      'first\n\nsecond[^b]\n\nthird[^c]\n\n[^b]: b\n\n[^c]: c\n',
      (editor) => {
        const view = viewOf(editor)
        // Before the two references: the new footnote has the number 1.
        cursorToEndOf(view, 0)
        type(view, '[^a]')
        expect(shape(view).slice(3)).toEqual(['def:a:', 'def:b:b', 'def:c:c'])

        // Between them: the number 3 of 4.
        cursorToEndOf(view, 1)
        type(view, '[^d]')
        expect(shape(view).slice(3)).toEqual([
          'def:a:',
          'def:b:b',
          'def:d:',
          'def:c:c',
        ])
        expect([...getFootnoteState(view.state)!.numbers]).toEqual([
          ['a', 1],
          ['b', 2],
          ['d', 3],
          ['c', 4],
        ])
      }
    ))

  it('keeps the text at the start of a text block', () =>
    withEditor('', (editor) => {
      const view = viewOf(editor)
      type(view, '[^1]')

      expect(references(view)).toEqual([])
      expect(view.state.doc.textContent).toBe('[^1]')
    }))

  it.each(['[^]', '[^a b]', '[^a[b]'])('keeps %s as text', (text) =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, text)

      expect(references(view)).toEqual([])
    })
  )
})

describe('footnote definition input rule', () => {
  it('wraps the text block in a definition', () =>
    withEditor('', (editor) => {
      const view = viewOf(editor)
      type(view, '[^1]: ')
      type(view, 'note')

      expect(shape(view)).toEqual(['def:1:note'])
      expect(editor.action(getMarkdown())).toBe('[^1]: note\n')
    }))

  it('does not join the definition before it', () =>
    withEditor('a[^1]\n\n[^1]: one\n\nb\n', (editor) => {
      const view = viewOf(editor)
      const { doc } = view.state
      // The start of the last paragraph.
      const pos = doc.content.size - doc.lastChild!.nodeSize + 1
      view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, pos)))
      type(view, '[^2]: ')

      expect(shape(view)).toEqual(['paragraph', 'def:1:one', 'def:2:b'])
    }))

  it('removes the empty definition with the same label', () =>
    withEditor('Hello\n\nnote\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, '[^1]')
      expect(shape(view)).toEqual(['paragraph', 'paragraph', 'def:1:'])

      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(
            view.state.doc,
            view.state.doc.child(0).nodeSize + 1
          )
        )
      )
      type(view, '[^1]: ')

      expect(shape(view)).toEqual(['paragraph', 'def:1:note'])
    }))
})

describe('insertFootnoteCommand', () => {
  const insert = (editor: Editor, label?: string) =>
    editor.ctx.get(commandsCtx).call(insertFootnoteCommand.key, label)

  it('inserts a reference and moves the cursor into a new definition', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)

      expect(insert(editor)).toBe(true)
      expect(references(view)).toEqual(['1'])
      expect(shape(view)).toEqual(['paragraph', 'def:1:'])
      expect(view.state.selection.$from.node(1).type.name).toBe(
        'footnote_definition'
      )

      type(view, 'note')
      expect(editor.action(getMarkdown())).toBe('Hello[^1]\n\n[^1]: note\n')
    }))

  it('keeps the selected text and inserts after it', () =>
    withEditor('Hello world', (editor) => {
      const view = viewOf(editor)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
      )
      insert(editor)

      expect(editor.action(getMarkdown())).toBe(
        'Hello[^1] world\n\n[^1]: <br />\n'
      )
    }))

  it('uses the number after the largest numeric label', () =>
    withEditor('a[^3] b[^x]\n\n[^3]: three\n\n[^x]: x\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      insert(editor)

      expect(references(view)).toEqual(['3', 'x', '4'])
      expect(shape(view)).toEqual([
        'paragraph',
        'def:3:three',
        'def:x:x',
        'def:4:',
      ])
    }))

  it('puts the definition of a footnote before the first one before it', () =>
    withEditor('Hello world', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      insert(editor)
      type(view, 'old')
      // After `Hello`, before the first reference.
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 6))
      )
      insert(editor)
      type(view, 'new')

      expect(editor.action(getMarkdown())).toBe(
        'Hello[^2] world[^1]\n\n[^2]: new\n\n[^1]: old\n'
      )
    }))

  it('keeps the cursor after the reference when the label has a definition', () =>
    withEditor('a[^1]\n\n[^1]: note\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      insert(editor, '1')

      expect(references(view)).toEqual(['1', '1'])
      expect(shape(view)).toEqual(['paragraph', 'def:1:note'])
      expect(view.state.selection.$from.parent.type.name).toBe('paragraph')
    }))

  it('does nothing in a code block', () =>
    withEditor('```\ncode\n```\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 2))
      )

      expect(insert(editor)).toBe(false)
      expect(references(view)).toEqual([])
    }))
})

describe('footnote plugin', () => {
  const markdown = `x[^b] y[^A] z[^b]

[^a]: first

[^b]: second

[^c]: third
`

  it('numbers the footnotes in the order of their first reference', () =>
    withEditor(markdown, (editor) => {
      const state = getFootnoteState(viewOf(editor).state)!

      expect([...state.numbers]).toEqual([
        ['b', 1],
        ['a', 2],
      ])
      expect([...state.unreferenced]).toEqual(['c'])
    }))

  it('writes the numbers to the DOM and keeps the labels', () =>
    withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const attr = (selector: string, name: string) =>
        [...view.dom.querySelectorAll(selector)].map((el) =>
          el.getAttribute(name)
        )

      expect(attr('sup', 'data-footnote-number')).toEqual(['1', '2', '1'])
      expect(attr('dl', 'data-footnote-number')).toEqual(['2', '1', null])
      expect(attr('dl', 'data-footnote-unreferenced')).toEqual([
        null,
        null,
        'true',
      ])
      expect(editor.action(getMarkdown())).toBe(markdown)
    }))

  it('marks a reference whose definition is deleted', () =>
    withEditor('a[^1]\n\n[^1]: note\n', (editor) => {
      const view = viewOf(editor)
      const { doc } = view.state
      const from = doc.child(0).nodeSize
      view.dispatch(view.state.tr.delete(from, doc.content.size))

      const state = getFootnoteState(view.state)!
      expect([...state.orphans]).toEqual(['1'])
      expect(state.numbers.size).toBe(0)
      expect(
        view.dom.querySelector('sup')?.getAttribute('data-footnote-orphan')
      ).toBe('true')
    }))
})

describe('a reference without a definition', () => {
  // Markdown has no footnote reference without a definition: the same
  // characters are text.
  it('is text after a round trip', async () => {
    const markdown = await withEditor('a[^1]\n\n[^1]: note\n', (editor) => {
      const view = viewOf(editor)
      const { doc } = view.state
      view.dispatch(
        view.state.tr.delete(doc.child(0).nodeSize, doc.content.size)
      )
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('a[^1]\n')

    await withEditor(markdown, (editor) => {
      expect(references(viewOf(editor))).toEqual([])
      expect(viewOf(editor).state.doc.textContent).toBe('a[^1]')
    })
    expect(await roundTrip(markdown)).toBe('a\\[^1]\n')
  })
})
