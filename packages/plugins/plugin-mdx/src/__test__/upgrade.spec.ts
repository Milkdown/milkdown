import type { Editor } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Node as ProseNode } from '@milkdown/prose/model'

import { remoteOrigin, transactionOriginMeta } from '@milkdown/core'
import { history, redo, undo } from '@milkdown/prose/history'
import { Selection, TextSelection } from '@milkdown/prose/state'
import { $node, $prose } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { mdxInvalidConfig } from '..'
import { markdownOf, viewOf, withEditor } from './test-utils'

// A block with content of its own.
const boxOf = (content: string) =>
  $node('box', () => ({
    group: 'block',
    content,
    parseDOM: [{ tag: 'div[data-type="box"]' }],
    toDOM: () => ['div', { 'data-type': 'box' }, 0],
    parseMarkdown: { match: () => false, runner: () => {} },
    toMarkdown: {
      match: (node) => node.type.name === 'box',
      runner: (state, node) => {
        state.next(node.content)
      },
    },
  }))

// Put a box with two tags around a paragraph first in the document, type
// the end of the closing tag and leave it.
function closeTagInBox(editor: Editor) {
  const view = viewOf(editor)
  const { schema } = view.state
  const invalid = (text: string) =>
    schema.nodes.mdx_invalid!.create(null, schema.text(text))
  const node = schema.nodes.box!.create(null, [
    invalid('<Callout>'),
    schema.nodes.paragraph!.create(null, schema.text('a')),
    invalid('</Callout'),
  ])
  view.dispatch(view.state.tr.insert(0, node))
  const at = view.state.doc.child(0).nodeSize - 2
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, at))
  )
  view.dispatch(view.state.tr.insertText('>'))
  leave(editor)
}

const docOf = (editor: Editor) => viewOf(editor).state.doc.toString()

// Put the cursor in a top-level block and replace `search` in its text.
function edit(editor: Editor, index: number, search: string, text: string) {
  const view = viewOf(editor)
  const { doc } = view.state
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  const from = pos + 1 + doc.child(index).textContent.indexOf(search)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from)))
  view.dispatch(view.state.tr.insertText(text, from, from + search.length))
}

// Put the cursor after `search` in a top-level block and type `text`.
function typeAfter(
  editor: Editor,
  index: number,
  search: string,
  text: string,
  meta?: string,
  addToHistory = true
) {
  const view = viewOf(editor)
  const { doc } = view.state
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  const at = doc.child(index).textContent.indexOf(search) + search.length
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(doc, pos + 1 + at))
  )
  const tr = view.state.tr.insertText(text)
  if (!addToHistory) tr.setMeta('addToHistory', false)
  view.dispatch(meta ? tr.setMeta(meta, 1) : tr)
}

const cursorOf = (editor: Editor) => viewOf(editor).state.selection.$head

// Move the cursor to the end of the document.
function leave(editor: Editor) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)))
}

describe('mdx invalid upgrade', () => {
  it('reads a node again as soon as its text is valid', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      typeAfter(editor, 0, '<br', ' ')
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("a <br > b"), paragraph("c"))'
      )

      typeAfter(editor, 0, '<br ', '/')
      expect(docOf(editor)).toBe(
        'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
      )
      expect(markdownOf(editor)).toBe('a <br /> b\n\nc\n')
    })
  })

  it('keeps the cursor where it is in the text', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /')

      const $head = cursorOf(editor)
      expect($head.nodeBefore?.type.name).toBe('mdx_jsx_text')
      expect($head.nodeAfter?.text).toBe(' b')
    })

    await withEditor('a { b\n\nc\n', (editor) => {
      edit(editor, 0, ' {', '')
      typeAfter(editor, 0, 'a b', '!')

      const $head = cursorOf(editor)
      expect($head.parent.textContent).toBe('a b!')
      expect($head.parentOffset).toBe(4)
    })

    await withEditor('**a** <br> b\n\nc\n', (editor) => {
      edit(editor, 0, '<br> ', '')

      const $head = cursorOf(editor)
      expect($head.parent.textContent).toBe('a b')
      expect($head.parentOffset).toBe(2)
    })
  })

  it('keeps the cursor before markdown syntax that follows it', async () => {
    await withEditor('a <br> **b** c\n\nd\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /')

      const $head = cursorOf(editor)
      expect($head.nodeBefore?.type.name).toBe('mdx_jsx_text')
      expect($head.nodeAfter?.text).toBe(' ')
    })

    await withEditor('a { b [c](d)\n\ne\n', (editor) => {
      edit(editor, 0, '{ ', '')

      const $head = cursorOf(editor)
      expect($head.parent.textContent).toBe('a b c')
      expect($head.parentOffset).toBe(2)
    })
  })

  it('undoes the edit together with the new nodes', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        const view = viewOf(editor)
        typeAfter(editor, 0, '<br', ' /')
        expect(docOf(editor)).toBe(
          'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
        )

        undo(view.state, view.dispatch)
        expect(docOf(editor)).toBe(
          'doc(mdx_invalid("a <br> b"), paragraph("c"))'
        )
      },
      { plugins: [$prose(() => history())] }
    )
  })

  it('gives a node the message of its text again after an undo', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        const view = viewOf(editor)
        const before = view.state.doc.child(0).attrs.message
        edit(editor, 0, '<br>', '{')
        leave(editor)
        const changed = view.state.doc.child(0).attrs.message
        expect(changed).not.toBe(before)

        undo(view.state, view.dispatch)
        expect(view.state.doc.child(0).textContent).toBe('a <br> b')
        expect(view.state.doc.child(0).attrs.message).toBe(before)

        redo(view.state, view.dispatch)
        expect(view.state.doc.child(0).textContent).toBe('a { b')
        expect(view.state.doc.child(0).attrs.message).toBe(changed)
      },
      { plugins: [$prose(() => history())] }
    )
  })

  it('does not replace a node with an undo', async () => {
    await withEditor(
      'a <br> b\n\nc { d\n\ne\n',
      (editor) => {
        const view = viewOf(editor)
        const before = view.state.doc.child(1).attrs.message
        edit(editor, 1, '{', '<br>')
        // The cursor goes to the first node, and an edit that is not in
        // the history makes its text valid.
        typeAfter(editor, 0, '<br', ' /', 'composition', false)
        expect(view.state.doc.child(1).attrs.message).not.toBe(before)

        undo(view.state, view.dispatch)
        expect(docOf(editor)).toBe(
          'doc(mdx_invalid("a <br /> b"), mdx_invalid("c { d"), paragraph("e"))'
        )
        expect(view.state.doc.child(1).attrs.message).toBe(before)
      },
      { plugins: [$prose(() => history())] }
    )
  })

  it('leaves a node that was not edited', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      const view = viewOf(editor)
      const { doc } = view.state
      view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 2)))
      leave(editor)

      expect(view.state.doc.eq(doc)).toBe(true)
    })
  })

  it('leaves a node when another part of the document is edited', async () => {
    await withEditor('a\n\nc\n', (editor) => {
      const view = viewOf(editor)
      const { schema } = view.state
      // Text that is valid, in a node that says it is not.
      const node = schema.nodes.mdx_invalid!.create(null, schema.text('b'))
      view.dispatch(view.state.tr.insert(0, node))
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
      )

      const end = view.state.doc.content.size - 1
      view.dispatch(view.state.tr.insertText('!', end))
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("b"), paragraph("a"), paragraph("c!"))'
      )
      leave(editor)
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("b"), paragraph("a"), paragraph("c!"))'
      )
    })
  })

  it('keeps a node that is still not valid, with the new message', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      const view = viewOf(editor)
      const before = view.state.doc.child(0).attrs.message
      edit(editor, 0, '<br>', '{')
      expect(view.state.doc.child(0).attrs.message).toBe(before)
      leave(editor)

      const node = view.state.doc.child(0)
      expect(node.type.name).toBe('mdx_invalid')
      expect(node.textContent).toBe('a { b')
      expect(node.attrs.message).not.toBe(before)
      expect(node.attrs.message).not.toBe('')
    })
  })

  it('formats the new message of a node that is still not valid', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        const view = viewOf(editor)
        expect(view.state.doc.child(0).attrs.message).toBe('end-tag-mismatch')
        edit(editor, 0, '<br>', '{')
        leave(editor)

        expect(view.state.doc.child(0).attrs.message).toBe('unexpected-eof')
      },
      {
        config: (ctx) => {
          ctx.update(mdxInvalidConfig.key, (prev) => ({
            ...prev,
            formatMessage: ({ ruleId, reason }) => ruleId ?? reason,
          }))
        },
      }
    )
  })

  it('reads the valid part of a node when the cursor leaves it', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      edit(editor, 0, 'a ', 'a\n\n')
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("a\\n\\n<br> b"), paragraph("c"))'
      )

      leave(editor)
      expect(docOf(editor)).toBe(
        'doc(paragraph("a"), mdx_invalid("<br> b"), paragraph("c"))'
      )
    })
  })

  it('joins the tags of a component when its content is fixed', async () => {
    await withEditor('<Callout>\n\na { b\n\n</Callout>\n\nc\n', (editor) => {
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("<Callout>"), mdx_invalid("a { b"), ' +
          'mdx_invalid("</Callout>"), paragraph("c"))'
      )

      edit(editor, 1, '{', 'x')
      expect(docOf(editor)).toBe(
        'doc(mdx_jsx_flow(paragraph("a x b")), paragraph("c"))'
      )
      expect(markdownOf(editor)).toBe('<Callout>\n  a x b\n</Callout>\n\nc\n')
    })
  })

  it('keeps the cursor when the tags join', async () => {
    await withEditor('<Callout>\n\na { b\n\n</Callout>\n\nc\n', (editor) => {
      typeAfter(editor, 1, 'a ', '\\')

      expect(docOf(editor)).toBe(
        'doc(mdx_jsx_flow(paragraph("a { b")), paragraph("c"))'
      )
      const $head = cursorOf(editor)
      expect($head.parent.textContent).toBe('a { b')
      expect($head.parentOffset).toBe(2)
    })
  })

  it('joins nested tags', async () => {
    const markdown = '<A>\n\n<B>\n\na { b\n\n</B>\n\n</A>\n\nc\n'
    await withEditor(markdown, (editor) => {
      edit(editor, 2, '{', 'x')

      expect(docOf(editor)).toBe(
        'doc(mdx_jsx_flow(mdx_jsx_flow(paragraph("a x b"))), paragraph("c"))'
      )
    })
  })

  it('joins a tag that got its partner when the cursor leaves it', async () => {
    await withEditor('<Foo>\n\nb\n\n</Bar>\n\nc\n', (editor) => {
      edit(editor, 2, 'Bar', 'Foo')
      leave(editor)
      expect(docOf(editor)).toBe(
        'doc(mdx_jsx_flow(paragraph("b")), paragraph("c"))'
      )
    })

    await withEditor('<Bar>\n\nb\n\n</Foo>\n\nc\n', (editor) => {
      edit(editor, 0, 'Bar', 'Foo')
      leave(editor)
      expect(docOf(editor)).toBe(
        'doc(mdx_jsx_flow(paragraph("b")), paragraph("c"))'
      )
    })
  })

  it('leaves the tags in a parent that does not take the component', async () => {
    await withEditor(
      'c\n',
      (editor) => {
        closeTagInBox(editor)
        expect(docOf(editor)).toBe(
          'doc(box(mdx_invalid("<Callout>"), paragraph("a"), ' +
            'mdx_invalid("</Callout>")), paragraph("c"))'
        )
      },
      { plugins: [boxOf('(paragraph | mdx_invalid)+')] }
    )
  })

  it('joins the tags with no other node where a parent needs nodes', async () => {
    await withEditor(
      'c\n',
      (editor) => {
        closeTagInBox(editor)
        expect(docOf(editor)).toBe(
          'doc(box(mdx_jsx_flow(paragraph("a"))), paragraph("c"))'
        )
      },
      {
        plugins: [
          boxOf(
            '(mdx_invalid paragraph | mdx_jsx_flow) mdx_invalid | mdx_jsx_flow'
          ),
        ],
      }
    )
  })

  it('does not join tags that have an error between them', async () => {
    await withEditor('<Foo>\n\na <br>\n\nb {\n\n</Foo>\n\nc\n', (editor) => {
      edit(editor, 1, '<br>', 'x')

      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("<Foo>"), paragraph("a x"), mdx_invalid("b {"), ' +
          'mdx_invalid("</Foo>"), paragraph("c"))'
      )
    })
  })

  it('makes an empty paragraph of a node with no text', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      edit(editor, 0, 'a <br> b', '')

      expect(docOf(editor)).toBe('doc(paragraph, paragraph("c"))')
      expect(cursorOf(editor).pos).toBe(1)
    })
  })

  it('waits for an input method to finish', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /', 'composition')
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("a <br /> b"), paragraph("c"))'
      )

      leave(editor)
      expect(docOf(editor)).toBe(
        'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
      )
    })
  })

  it('does not read a node that an undo gave its text back', async () => {
    await withEditor(
      'a\n',
      (editor) => {
        const view = viewOf(editor)
        const { schema } = view.state
        // Text that is valid, in a node that says it is not.
        const node = schema.nodes.mdx_invalid!.create(null, schema.text('b'))
        view.dispatch(
          view.state.tr.insert(0, node).setMeta('addToHistory', false)
        )
        typeAfter(editor, 0, 'b', '{')
        expect(docOf(editor)).toBe('doc(mdx_invalid("b{"), paragraph("a"))')

        undo(view.state, view.dispatch)
        leave(editor)
        expect(docOf(editor)).toBe('doc(mdx_invalid("b"), paragraph("a"))')
      },
      { plugins: [$prose(() => history())] }
    )
  })

  it('reads only the node that was edited when the editor loses focus', async () => {
    await withEditor('a\n\nc { d\n', (editor) => {
      const view = viewOf(editor)
      const { schema } = view.state
      const node = schema.nodes.mdx_invalid!.create(null, schema.text('b'))
      view.dispatch(view.state.tr.insert(0, node))
      typeAfter(editor, 2, 'c ', '!')

      // The selection starts in the first node and ends in the edited one.
      const { doc, selection } = view.state
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(doc, 1, selection.to))
      )
      view.dom.dispatchEvent(new FocusEvent('blur'))
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("b"), paragraph("a"), mdx_invalid("c !{ d"))'
      )
    })
  })

  it('keeps a node whose text is a link definition', async () => {
    await withEditor('a { b\n\n[c][d]\n', (editor) => {
      edit(editor, 0, 'a { b', '[d]: https://example.com')
      leave(editor)

      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("[d]: https://example.com"), paragraph("[c][d]"))'
      )
      expect(markdownOf(editor)).toBe(
        '[d]: https://example.com\n\n\\[c]\\[d]\n'
      )
    })
  })

  it('keeps a node with a link definition in a block', async () => {
    await withEditor('a { b\n\n[c][d]\n', (editor) => {
      const text = '> [d]: https://example.com\n>\n> e'
      edit(editor, 0, 'a { b', text)
      leave(editor)

      expect(viewOf(editor).state.doc.child(0).type.name).toBe('mdx_invalid')
      // The paragraph was parsed when the text had no definition, so it is
      // plain text.
      expect(markdownOf(editor)).toBe(`${text}\n\n\\[c]\\[d]\n`)
    })
  })

  it('clears the message of a node that stays with valid text', async () => {
    await withEditor('a { b\n\n[c][d]\n', (editor) => {
      const view = viewOf(editor)
      expect(view.state.doc.child(0).attrs.message).not.toBe('')

      edit(editor, 0, 'a { b', '> [d]: https://example.com\n>\n> e')
      leave(editor)

      const node = view.state.doc.child(0)
      expect(node.type.name).toBe('mdx_invalid')
      expect(node.attrs.message).toBe('')
    })
  })

  it('reads a node again when the editor loses focus', async () => {
    await withEditor('a <br> b\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /', 'composition')
      viewOf(editor).dom.dispatchEvent(new FocusEvent('blur'))

      expect(docOf(editor)).toBe('doc(paragraph("a ", mdx_jsx_text, " b"))')
    })
  })
})

describe('mdx invalid upgrade while typing', () => {
  const notWhileTyping = {
    config: (ctx: Ctx) => {
      ctx.update(mdxInvalidConfig.key, (prev) => ({
        ...prev,
        upgradeWhileTyping: false,
      }))
    },
  }

  it('reads a node while it is typed in by default', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /')
      expect(docOf(editor)).toBe(
        'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
      )
    })
  })

  it('does not replace the node the selection is in', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        typeAfter(editor, 0, '<br', ' /')
        expect(docOf(editor)).toBe(
          'doc(mdx_invalid("a <br /> b"), paragraph("c"))'
        )
        // More typing in the node does not replace it either.
        typeAfter(editor, 0, '> b', '!')
        expect(docOf(editor)).toBe(
          'doc(mdx_invalid("a <br /> b!"), paragraph("c"))'
        )
      },
      notWhileTyping
    )
  })

  it('reads the node when the selection leaves it', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        typeAfter(editor, 0, '<br', ' /')
        leave(editor)
        expect(docOf(editor)).toBe(
          'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
        )
      },
      notWhileTyping
    )
  })

  it('reads the node when the editor loses focus', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        typeAfter(editor, 0, '<br', ' /')
        viewOf(editor).dom.dispatchEvent(new FocusEvent('blur'))
        expect(docOf(editor)).toBe(
          'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
        )
      },
      notWhileTyping
    )
  })

  it.each([
    ['the selection leaves it', (editor: Editor) => leave(editor)],
    [
      'the editor loses focus',
      (editor: Editor) =>
        viewOf(editor).dom.dispatchEvent(new FocusEvent('blur')),
    ],
  ])(
    'does not replace the node in a read-only editor when %s',
    async (_name, go) => {
      await withEditor(
        'a <br> b\n\nc\n',
        (editor) => {
          const view = viewOf(editor)
          typeAfter(editor, 0, '<br', ' /')
          // The host makes the editor read-only with the node not read
          // again yet.
          view.setProps({ editable: () => false })
          const { doc } = view.state
          go(editor)
          expect(view.state.doc.eq(doc)).toBe(true)

          // The next edit in an editable editor is read as before.
          view.setProps({ editable: () => true })
          typeAfter(editor, 0, '> b', '!')
          leave(editor)
          expect(docOf(editor)).toBe(
            'doc(paragraph("a ", mdx_jsx_text, " b!"), paragraph("c"))'
          )
        },
        notWhileTyping
      )
    }
  )

  it.each([
    ['in the next node', (doc: ProseNode) => TextSelection.create(doc, 1)],
    ['at the end', (doc: ProseNode) => Selection.atEnd(doc)],
  ])(
    'does not read the next node when the edited node is removed, with the selection %s',
    async (_name, select) => {
      await withEditor(
        'a <br> b\n\nc\n',
        (editor) => {
          const view = viewOf(editor)
          // A node with valid text that was not edited comes next, as a
          // document from HTML can have it.
          const { mdx_invalid: invalid } = view.state.schema.nodes
          leave(editor)
          view.dispatch(
            view.state.tr.insert(
              view.state.doc.child(0).nodeSize,
              invalid!.create(null, view.state.schema.text('x'))
            )
          )
          const result = 'doc(mdx_invalid("x"), paragraph("c"))'

          edit(editor, 0, 'a <br> b', '')
          const tr = view.state.tr.delete(0, view.state.doc.child(0).nodeSize)
          view.dispatch(tr.setSelection(select(tr.doc)))
          expect(docOf(editor)).toBe(result)
          leave(editor)
          expect(docOf(editor)).toBe(result)
        },
        notWhileTyping
      )
    }
  )

  it('gives the node the new message while the selection is in it', async () => {
    await withEditor(
      'a <br> b\n\nc\n',
      (editor) => {
        const view = viewOf(editor)
        const before = view.state.doc.child(0).attrs.message
        edit(editor, 0, '<br>', '{')
        expect(view.state.doc.child(0).attrs.message).toBe(before)
        leave(editor)
        expect(view.state.doc.child(0).attrs.message).not.toBe(before)
      },
      notWhileTyping
    )
  })
})

describe('mdx invalid upgrade when the focus leaves', () => {
  // An element in the editor that the focus can leave from.
  const innerOf = (editor: Editor) =>
    viewOf(editor).dom.querySelector('p') as HTMLElement

  const focusOut = (target: Element, relatedTarget: Element | null) =>
    target.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget })
    )

  it('reads a node when the focus leaves the editor from an element in it', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      typeAfter(editor, 0, '<br', ' /', 'composition')
      focusOut(innerOf(editor), null)
      expect(docOf(editor)).toBe(
        'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
      )
    })
  })

  it('reads a node when the focus goes to an element out of the editor', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      const outside = document.createElement('input')
      document.body.append(outside)
      try {
        typeAfter(editor, 0, '<br', ' /', 'composition')
        focusOut(innerOf(editor), outside)
        expect(docOf(editor)).toBe(
          'doc(paragraph("a ", mdx_jsx_text, " b"), paragraph("c"))'
        )
      } finally {
        outside.remove()
      }
    })
  })

  it('does not read a node when the focus stays in the editor', async () => {
    await withEditor('a <br> b\n\nc\n', (editor) => {
      const view = viewOf(editor)
      typeAfter(editor, 0, '<br', ' /', 'composition')
      focusOut(innerOf(editor), view.dom)
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("a <br /> b"), paragraph("c"))'
      )

      view.dom.dispatchEvent(
        new FocusEvent('blur', { relatedTarget: innerOf(editor) })
      )
      expect(docOf(editor)).toBe(
        'doc(mdx_invalid("a <br /> b"), paragraph("c"))'
      )
    })
  })
})

describe('a remote change', () => {
  // A binding that sends steps. The cursor of this editor is in the node.
  const repair = (editor: Editor, origin?: string) => {
    const view = viewOf(editor)
    const { doc } = view.state
    const end = doc.child(0).nodeSize - 1
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, end)))
    const tr = view.state.tr.insertText('>', end)
    if (origin) tr.setMeta(transactionOriginMeta, origin)
    view.dispatch(tr)
    return docOf(editor)
  }

  it('does not read the node again, also when the editor loses the focus', async () => {
    const source = '<Callout /'
    await withEditor(source, (editor) => {
      expect(repair(editor)).not.toContain('mdx_invalid')
    })
    await withEditor(source, (editor) => {
      const after = repair(editor, remoteOrigin)
      expect(after).toContain('mdx_invalid')
      viewOf(editor).dom.dispatchEvent(new FocusEvent('blur'))
      expect(docOf(editor)).toBe(after)
    })
  })
})
