import type { Editor } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { commandsCtx, editorViewCtx, parserCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { Fragment, Slice } from '@milkdown/prose/model'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { getMarkdown, withoutGroups } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  addFootnoteDefinitionCommand,
  getFootnoteState,
  goToFootnoteDefinitionCommand,
  goToFootnoteReferenceCommand,
  insertFootnoteCommand,
  prosePlugins,
  remarkPlugins,
  removeUnreferencedFootnotesCommand,
  renumberFootnotesCommand,
  schema,
} from '..'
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

  it('puts the new definition in the order of the references', () =>
    withEditor(
      'first\n\nsecond[^b]\n\nthird[^c]\n\n[^b]: b\n\n[^c]: c\n',
      (editor) => {
        const view = viewOf(editor)
        // Before the two references: the new footnote is the first one.
        cursorToEndOf(view, 0)
        type(view, '[^a]')
        expect(shape(view).slice(3)).toEqual(['def:a:', 'def:b:b', 'def:c:c'])

        // Between them: the third of four.
        cursorToEndOf(view, 1)
        type(view, '[^d]')
        expect(shape(view).slice(3)).toEqual([
          'def:a:',
          'def:b:b',
          'def:d:',
          'def:c:c',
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

describe('footnote labels', () => {
  it('can have a caret', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, '[^a^b]')

      expect(references(view)).toEqual(['a^b'])
      expect(editor.action(getMarkdown())).toBe(
        'Hello[^a^b]\n\n[^a^b]: <br />\n'
      )
    }))

  it('are the same when markdown reads them as the same', () =>
    withEditor('x[^SS]\n\n[^ß]: note\n', (editor) => {
      const view = viewOf(editor)
      const state = getFootnoteState(view.state)!

      expect(references(view)).toHaveLength(1)
      expect([...state.orphans]).toEqual([])
      expect([...state.unreferenced]).toEqual([])
    }))
})

describe('a label that is too long for markdown', () => {
  it('makes no reference', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, `[^${'a'.repeat(1000)}]`)

      expect(references(view)).toEqual([])
    }))
})

describe('footnote input rules in inline code', () => {
  it('makes no reference when the label is in inline code', () =>
    withEditor('Hello `[^1X`', (editor) => {
      const view = viewOf(editor)
      // In the code, before the `X`. The text before the match is not
      // code.
      const pos = view.state.doc.child(0).content.size
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
      )
      type(view, ']')

      expect(references(view)).toEqual([])
      expect(shape(view)).toEqual(['paragraph'])
    }))

  it('makes no definition from inline code', () =>
    withEditor('`[^1]:`', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, ' ')

      expect(shape(view)).toEqual(['paragraph'])
    }))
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

  it('does not run on text that is not at the start of the block', () =>
    // The rule sees the last 500 characters before the cursor. Here they
    // are all of `[^label]:`, with text before them.
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      type(view, ` [^${'a'.repeat(496)}]: `)

      expect(shape(view)).toEqual(['paragraph'])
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

  it('does nothing for a label that markdown cannot read again', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)

      expect(insert(editor, 'a b')).toBe(false)
      expect(insert(editor, 'a]b')).toBe(false)
      expect(insert(editor, '')).toBe(false)
      expect(insert(editor, 'a'.repeat(1000))).toBe(false)
      expect(shape(view)).toEqual(['paragraph'])
      expect(insert(editor, 'a^b')).toBe(true)
      expect(references(view)).toEqual(['a^b'])
    }))

  it('makes new labels after a number that is too large for Number', () =>
    withEditor(
      'a[^9007199254740991]\n\n[^9007199254740991]: note\n',
      (editor) => {
        const view = viewOf(editor)
        cursorToEndOf(view, 0)
        insert(editor)
        cursorToEndOf(view, 0)
        insert(editor)

        expect(references(view)).toEqual([
          '9007199254740991',
          '9007199254740992',
          '9007199254740993',
        ])
      }
    ))

  it('keeps a new label in the length that markdown reads', () => {
    const nines = '9'.repeat(999)
    return withEditor(
      `a[^${nines}] b[^1]\n\n[^${nines}]: big\n\n[^1]: one\n`,
      (editor) => {
        const view = viewOf(editor)
        // The markdown is read with the label of 999 characters.
        expect(references(view)).toEqual([nines, '1'])

        cursorToEndOf(view, 0)
        insert(editor)
        // The number after the largest one has 1000 characters, so the
        // label is the smallest free number.
        expect(references(view)).toEqual([nines, '1', '2'])
      }
    )
  })

  it('makes the next label after a number that ends in 9', () =>
    withEditor('a[^099]\n\n[^099]: note\n', (editor) => {
      const view = viewOf(editor)
      cursorToEndOf(view, 0)
      insert(editor)

      expect(references(view)).toContain('100')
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

describe('footnote navigation commands', () => {
  const markdown = 'a[^1] b[^1]\n\n[^1]: note\n\nend\n'

  it('goes from a reference to the end of its definition', () =>
    withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      // After the first reference.
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
      )

      expect(commands.call(goToFootnoteDefinitionCommand.key)).toBe(true)
      const { $from } = view.state.selection
      expect($from.node(1).type.name).toBe('footnote_definition')
      expect($from.parentOffset).toBe(4)
    }))

  it('goes from a definition to its first reference', () =>
    withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      cursorToEndOf(view, 0)
      commands.call(goToFootnoteDefinitionCommand.key)

      expect(commands.call(goToFootnoteReferenceCommand.key)).toBe(true)
      expect(view.state.selection.from).toBe(3)
    }))

  it('does nothing away from a footnote', () =>
    withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      cursorToEndOf(view, 2)

      expect(commands.call(goToFootnoteDefinitionCommand.key)).toBe(false)
      expect(commands.call(goToFootnoteReferenceCommand.key)).toBe(false)
      expect(commands.call(goToFootnoteDefinitionCommand.key, 'x')).toBe(false)
    }))
})

describe('footnote navigation with a definition in a definition', () => {
  it('goes to the text of the outer definition', () =>
    withEditor('x[^a] y[^b]\n\n[^a]: outer\n\n    [^b]: inner\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(goToFootnoteDefinitionCommand.key, 'a')).toBe(true)
      expect(view.state.selection.$from.parent.textContent).toBe('outer')

      expect(commands.call(goToFootnoteReferenceCommand.key)).toBe(true)
      expect(view.state.selection.$from.nodeBefore?.attrs.label).toBe('a')
    }))
})

describe('footnote navigation with a definition in a blockquote', () => {
  it('goes to the text of the outer definition', () =>
    withEditor(
      'x[^a] y[^b]\n\n[^a]: outer\n\n    > [^b]: inner\n',
      (editor) => {
        const view = viewOf(editor)
        const commands = editor.ctx.get(commandsCtx)
        // The definition of `b` is in a blockquote in the definition of
        // `a`.
        expect(view.state.doc.child(1).lastChild?.type.name).toBe('blockquote')
        expect(view.state.doc.child(1).lastChild?.firstChild?.type.name).toBe(
          'footnote_definition'
        )

        expect(commands.call(goToFootnoteDefinitionCommand.key, 'a')).toBe(true)
        expect(view.state.selection.$from.parent.textContent).toBe('outer')
      }
    ))
})

describe('footnote navigation to a definition with only a definition', () => {
  it('does nothing', () =>
    withEditor('x[^a] y[^b]\n\n[^b]: inner\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      // Markdown does not make this document: put the definition of `b`
      // in a definition of `a`.
      const { nodes } = view.state.schema
      const from = view.state.doc.child(0).nodeSize
      const inner = view.state.doc.child(1)
      view.dispatch(
        view.state.tr.replaceWith(
          from,
          from + inner.nodeSize,
          nodes['footnote_definition']!.create({ label: 'a' }, inner)
        )
      )
      const before = view.state.selection.from

      expect(commands.call(goToFootnoteDefinitionCommand.key, 'a')).toBe(false)
      expect(view.state.selection.from).toBe(before)
    }))
})

describe('footnote navigation to a definition without text', () => {
  it('selects the last block of the definition', () =>
    withEditor('x[^a]\n\n[^a]: ---\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(goToFootnoteDefinitionCommand.key, 'a')).toBe(true)
      expect(view.state.selection.$from.node(1).type.name).toBe(
        'footnote_definition'
      )
    }))
})

describe('footnote repair commands', () => {
  it('adds the definition that a reference does not have', () =>
    withEditor('a[^1]\n\n[^1]: note\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      const { doc } = view.state
      view.dispatch(
        view.state.tr.delete(doc.child(0).nodeSize, doc.content.size)
      )
      expect(commands.call(addFootnoteDefinitionCommand.key, '1')).toBe(true)

      expect(shape(view)).toEqual(['paragraph', 'def:1:'])
      expect(view.state.selection.$from.node(1).type.name).toBe(
        'footnote_definition'
      )
      expect(commands.call(addFootnoteDefinitionCommand.key, '1')).toBe(false)
    }))

  it('adds no definition for a label that markdown cannot read again', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(addFootnoteDefinitionCommand.key, 'a b')).toBe(false)
      expect(shape(view)).toEqual(['paragraph'])
    }))

  it('adds no definition for a label without a reference', () =>
    withEditor('Hello', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(addFootnoteDefinitionCommand.key, '1')).toBe(false)
      expect(shape(view)).toEqual(['paragraph'])
    }))

  it('keeps a definition with a reference that is in a removed definition', () =>
    withEditor('x[^b]\n\n[^a]: outer\n\n    [^b]: inner\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      // The definition of `b` is in the definition of `a`.
      expect(shape(view)).toEqual(['paragraph', 'def:a:outerinner'])

      expect(commands.call(removeUnreferencedFootnotesCommand.key, 'a')).toBe(
        true
      )
      expect(shape(view)).toEqual(['paragraph', 'def:b:inner'])
      expect(editor.action(getMarkdown())).toBe('x[^b]\n\n[^b]: inner\n')
    }))

  it('removes a definition whose only reference is in a removed definition', () =>
    withEditor('x\n\n[^a]: outer[^b]\n\n    [^b]: inner\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)
      expect(shape(view)).toEqual(['paragraph', 'def:a:outerinner'])

      expect(commands.call(removeUnreferencedFootnotesCommand.key)).toBe(true)
      expect(shape(view)).toEqual(['paragraph'])
    }))

  it('keeps a definition with a reference in a definition that stays', () =>
    withEditor(
      'x[^b]\n\n[^a]: outer\n\n    [^b]: inner[^c]\n\n[^c]: content\n',
      (editor) => {
        const view = viewOf(editor)
        const commands = editor.ctx.get(commandsCtx)

        expect(commands.call(removeUnreferencedFootnotesCommand.key)).toBe(true)
        expect(shape(view)).toEqual([
          'paragraph',
          'def:b:inner',
          'def:c:content',
        ])
        expect(references(view)).toEqual(['b', 'c'])
      }
    ))

  it('removes a chain of definitions', () =>
    withEditor(
      'x\n\n[^a]: one[^b]\n\n[^b]: two[^c]\n\n[^c]: three\n',
      (editor) => {
        const view = viewOf(editor)
        const commands = editor.ctx.get(commandsCtx)

        expect(commands.call(removeUnreferencedFootnotesCommand.key)).toBe(true)
        expect(shape(view)).toEqual(['paragraph'])
      }
    ))

  it('keeps that definition when only the outer label is removed', () =>
    withEditor('x\n\n[^a]: outer[^b]\n\n    [^b]: inner\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(removeUnreferencedFootnotesCommand.key, 'a')).toBe(
        true
      )
      expect(shape(view)).toEqual(['paragraph', 'def:b:inner'])
    }))

  it('removes the definitions without a reference', () =>
    withEditor('a[^1]\n\n[^1]: one\n\n[^2]: two\n\n[^3]: three\n', (editor) => {
      const view = viewOf(editor)
      const commands = editor.ctx.get(commandsCtx)

      expect(commands.call(removeUnreferencedFootnotesCommand.key, '3')).toBe(
        true
      )
      expect(shape(view)).toEqual(['paragraph', 'def:1:one', 'def:2:two'])
      expect(commands.call(removeUnreferencedFootnotesCommand.key, '1')).toBe(
        false
      )
      expect(commands.call(removeUnreferencedFootnotesCommand.key)).toBe(true)
      expect(shape(view)).toEqual(['paragraph', 'def:1:one'])
      expect(commands.call(removeUnreferencedFootnotesCommand.key)).toBe(false)
    }))

  it('keeps a block in a document of definitions only', () =>
    withEditor('[^1]: one\n\n[^2]: two\n', (editor) => {
      const view = viewOf(editor)
      editor.ctx.get(commandsCtx).call(removeUnreferencedFootnotesCommand.key)

      expect(shape(view)).toEqual(['paragraph'])
    }))
})

describe('renumberFootnotesCommand', () => {
  it('sets each label to the number of its footnote', () =>
    withEditor(
      'x[^b] y[^a] z[^b]\n\n[^a]: first\n\n[^b]: second\n\n[^c]: third\n',
      (editor) => {
        const commands = editor.ctx.get(commandsCtx)

        expect(commands.call(renumberFootnotesCommand.key)).toBe(true)
        expect(editor.action(getMarkdown())).toBe(
          'x[^1] y[^2] z[^1]\n\n[^2]: first\n\n[^1]: second\n\n[^3]: third\n'
        )
        expect(commands.call(renumberFootnotesCommand.key)).toBe(false)
      }
    ))

  it('keeps two footnotes apart when their labels change places', () =>
    withEditor('x[^2] y[^1]\n\n[^1]: one\n\n[^2]: two\n', (editor) => {
      editor.ctx.get(commandsCtx).call(renumberFootnotesCommand.key)

      expect(editor.action(getMarkdown())).toBe(
        'x[^1] y[^2]\n\n[^2]: one\n\n[^1]: two\n'
      )
    }))
})

describe('footnote paste rule', () => {
  // Paste `markdown` at the end of the document, through the paste rules.
  function paste(editor: Editor, markdown: string) {
    const pasted = editor.ctx.get(parserCtx)(markdown)
    pasteSlice(editor, new Slice(pasted.content, 0, 0))
  }

  function transform(editor: Editor, slice: Slice): Slice {
    const view = viewOf(editor)
    let result = slice
    view.someProp('transformPasted', (f) => {
      result = f(result, view, false)
    })
    return result
  }

  function pasteSlice(editor: Editor, slice: Slice) {
    const view = viewOf(editor)
    const end = view.state.doc.content.size
    view.dispatch(view.state.tr.replace(end, end, transform(editor, slice)))
  }

  // Make the nodes of a slice from the schema of the editor.
  function nodesOf(editor: Editor) {
    const { schema } = viewOf(editor).state
    const paragraph = (...content: (Node | string)[]) =>
      schema.nodes['paragraph']!.create(
        null,
        content.map((item) =>
          typeof item === 'string' ? schema.text(item) : item
        )
      )
    const reference = (label: string) =>
      schema.nodes['footnote_reference']!.create({ label })
    const definition = (label: string, ...content: Node[]) =>
      schema.nodes['footnote_definition']!.create({ label }, content)
    return { paragraph, reference, definition }
  }

  const doc = 'a[^1] b[^note]\n\n[^1]: one\n\n[^note]: text\n'

  it('gives a pasted footnote a label that is not taken', () =>
    withEditor(doc, (editor) => {
      paste(editor, 'c[^1] d[^note]\n\n[^1]: other\n\n[^note]: other text\n')

      expect(editor.action(getMarkdown())).toBe(
        [
          'a[^1] b[^note]',
          '[^1]: one',
          '[^note]: text',
          'c[^2] d[^note-2]',
          '[^2]: other',
          '[^note-2]: other text',
        ].join('\n\n') + '\n'
      )
    }))

  it('gives a free label after a number that is too large for Number', () =>
    withEditor(
      'a[^9007199254740992] b[^1]\n\n[^9007199254740992]: big\n\n[^1]: one\n',
      (editor) => {
        paste(editor, 'c[^1]\n\n[^1]: other\n')

        expect(editor.action(getMarkdown())).toContain(
          'c[^9007199254740993]\n\n[^9007199254740993]: other\n'
        )
      }
    ))

  it('leaves out a pasted definition that the document has', () =>
    withEditor(doc, (editor) => {
      paste(editor, 'c[^1]\n\n[^1]: one\n')

      expect(shape(viewOf(editor))).toEqual([
        'paragraph',
        'def:1:one',
        'def:note:text',
        'paragraph',
      ])
      expect(references(viewOf(editor))).toEqual(['1', 'note', '1'])
    }))

  it('keeps a pasted footnote whose label is free', () =>
    withEditor(doc, (editor) => {
      paste(editor, 'c[^3]\n\n[^3]: three\n')

      expect(references(viewOf(editor))).toEqual(['1', 'note', '3'])
      expect(shape(viewOf(editor)).at(-1)).toBe('def:3:three')
    }))

  it('keeps a pasted reference without a pasted definition', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      // The first paragraph, as it is after a cut.
      const slice = view.state.doc.slice(0, view.state.doc.child(0).nodeSize)

      expect(transform(editor, slice).eq(slice)).toBe(true)
    }))

  it('gives a number when the new label is too long', () => {
    const long = 'a'.repeat(999)
    return withEditor(`a[^${long}]\n\n[^${long}]: one\n`, (editor) => {
      paste(editor, `c[^${long}]\n\n[^${long}]: other\n`)

      expect(references(viewOf(editor))).toEqual([long, '1'])
      expect(shape(viewOf(editor)).at(-1)).toBe('def:1:other')
    })
  })

  it('keeps only the first of two pasted definitions with one label', () =>
    withEditor(doc, (editor) => {
      const { paragraph, reference, definition } = nodesOf(editor)
      pasteSlice(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('1')),
            definition('1', paragraph('other')),
            definition('1', paragraph('third')),
          ]),
          0,
          0
        )
      )

      expect(shape(viewOf(editor))).toEqual([
        'paragraph',
        'def:1:one',
        'def:note:text',
        'paragraph',
        'def:2:other',
      ])
      expect(references(viewOf(editor))).toEqual(['1', 'note', '2'])
    }))

  it('does not give the label of a pasted reference', () =>
    withEditor(doc, (editor) => {
      const { paragraph, reference, definition } = nodesOf(editor)
      // The reference to `2` has no pasted definition.
      pasteSlice(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('2'), reference('1')),
            definition('1', paragraph('other')),
          ]),
          0,
          0
        )
      )

      expect(references(viewOf(editor))).toEqual(['1', 'note', '2', '3'])
      expect(shape(viewOf(editor)).at(-1)).toBe('def:3:other')
    }))

  it('keeps a definition whose reference gets a new label', () =>
    withEditor('x[^a] y[^b]\n\n[^a]: see[^b]\n\n[^b]: one\n', (editor) => {
      paste(editor, 'z[^a]\n\n[^a]: see[^b]\n\n[^b]: other\n')

      expect(editor.action(getMarkdown())).toBe(
        [
          'x[^a] y[^b]',
          '[^a]: see[^b]',
          '[^b]: one',
          'z[^a-2]',
          '[^a-2]: see[^b-2]',
          '[^b-2]: other',
        ].join('\n\n') + '\n'
      )
    }))

  it('keeps text that is copied from a definition', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      // The text of the first definition, with its parents open.
      const from = view.state.doc.child(0).nodeSize + 2
      const slice = view.state.doc.slice(from, from + 3, true)
      expect(slice.openStart).toBe(2)
      expect(slice.content.textBetween(0, slice.content.size)).toBe('one')

      expect(transform(editor, slice).eq(slice)).toBe(true)
    }))

  it('keeps a definition whose only block is left out', () =>
    withEditor(doc, (editor) => {
      const { paragraph, reference, definition } = nodesOf(editor)
      pasteSlice(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('x')),
            definition('x', definition('1', paragraph('one'))),
          ]),
          0,
          0
        )
      )

      const view = viewOf(editor)
      expect(shape(view)).toEqual([
        'paragraph',
        'def:1:one',
        'def:note:text',
        'paragraph',
        'def:x:',
      ])
      expect(references(view)).toEqual(['1', 'note', 'x'])
      expect(() => view.state.doc.check()).not.toThrow()
    }))

  it('keeps a definition that is open at one side', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      // From the text of the first definition to the middle of the text
      // of the second one.
      const from = view.state.doc.child(0).nodeSize + 2
      const slice = view.state.doc.slice(from, from + 3 + 4 + 2)
      expect(slice.openStart).toBe(2)
      expect(slice.openEnd).toBe(2)
      expect(slice.content.childCount).toBe(2)
      expect(slice.content.firstChild!.textContent).toBe('one')

      expect(transform(editor, slice).eq(slice)).toBe(true)
    }))

  it('does not use a definition that the paste changes', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      // The selection is the text of the first definition.
      const from = view.state.doc.child(0).nodeSize + 2
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, from, from + 3)
        )
      )
      const { paragraph, reference, definition } = nodesOf(editor)
      const slice = transform(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('1')),
            definition('1', paragraph('one')),
          ]),
          0,
          0
        )
      )

      expect(slice.content.childCount).toBe(2)
      expect(slice.content.lastChild!.attrs.label).toBe('2')
    }))

  it('does not use a definition that has the caret in it', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      const from = view.state.doc.child(0).nodeSize + 2
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, from))
      )
      const { paragraph, reference, definition } = nodesOf(editor)
      const slice = transform(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('1')),
            definition('1', paragraph('one')),
          ]),
          0,
          0
        )
      )

      expect(slice.content.lastChild!.attrs.label).toBe('2')
    }))

  it('keeps a definition that has a definition with a new label in it', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      const { paragraph, reference, definition } = nodesOf(editor)
      // The document gets a definition `x` with a definition `1` in it.
      // The first definition of `1` in the document has other content.
      const outer = () =>
        definition('x', paragraph('out'), definition('1', paragraph('in')))
      const end = view.state.doc.content.size
      view.dispatch(view.state.tr.insert(end, outer()))

      const slice = transform(
        editor,
        new Slice(
          Fragment.from([paragraph('c', reference('1')), outer()]),
          0,
          0
        )
      )

      const labels: string[] = []
      slice.content.descendants((node) => {
        labels.push(`${node.type.name}:${node.attrs.label ?? ''}`)
      })
      expect(labels.filter((label) => label.startsWith('footnote'))).toEqual([
        'footnote_reference:2',
        'footnote_definition:x-2',
        'footnote_definition:2',
      ])
    }))

  it('keeps only the first pasted definition of a free label', () =>
    withEditor(doc, (editor) => {
      const { paragraph, reference, definition } = nodesOf(editor)
      pasteSlice(
        editor,
        new Slice(
          Fragment.from([
            paragraph('c', reference('x')),
            definition('x', paragraph('first')),
            definition('x', paragraph('second')),
          ]),
          0,
          0
        )
      )

      expect(shape(viewOf(editor))).toEqual([
        'paragraph',
        'def:1:one',
        'def:note:text',
        'paragraph',
        'def:x:first',
      ])
    }))

  it('keeps the footnote of a node that is dragged to another place', () =>
    withEditor(doc, (editor) => {
      const view = viewOf(editor)
      // The first definition is dragged, and the selection is not on it.
      const from = view.state.doc.child(0).nodeSize
      const node = NodeSelection.create(view.state.doc, from)
      const slice = node.content()
      view.dragging = { slice, move: true, node } as EditorView['dragging']

      expect(transform(editor, slice).eq(slice)).toBe(true)

      // A drag that copies gives a second definition, which is left out.
      view.dragging = { slice, move: false }
      expect(transform(editor, slice).content.size).toBe(0)
      view.dragging = null
    }))
})

describe('footnote plugin', () => {
  const markdown = `x[^b] y[^A] z[^b]

[^a]: first

[^b]: second

[^c]: third
`

  it('finds a definition without a reference', () =>
    withEditor(markdown, (editor) => {
      const state = getFootnoteState(viewOf(editor).state)!

      expect([...state.unreferenced]).toEqual(['c'])
      expect([...state.orphans]).toEqual([])
    }))

  it('marks the definition in the DOM and keeps the labels', () =>
    withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const attr = (selector: string, name: string) =>
        [...view.dom.querySelectorAll(selector)].map((el) =>
          el.getAttribute(name)
        )

      expect(attr('sup', 'data-footnote-orphan')).toEqual([null, null, null])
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
      expect([...state.unreferenced]).toEqual([])
      expect(
        view.dom.querySelector('sup')?.getAttribute('data-footnote-orphan')
      ).toBe('true')
    }))
})

describe('the plugins of the preset without the footnote nodes', () => {
  it('make an editor', () =>
    withEditor(
      'Hello',
      (editor) => {
        const view = viewOf(editor)

        expect(view.state.schema.nodes['footnote_reference']).toBeUndefined()
        expect(getFootnoteState(view.state)).toEqual({
          orphans: new Set(),
          unreferenced: new Set(),
        })
      },
      commonmark,
      withoutGroups(schema, 'Footnote'),
      prosePlugins,
      remarkPlugins
    ))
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
