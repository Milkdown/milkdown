import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  preserveSourceCtx,
  sourceParserCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { history, undo } from '@milkdown/prose/history'
import { TextSelection } from '@milkdown/prose/state'
import { $prose, getMarkdown, setMarkdown } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import { gfm } from '..'

const historyPlugin = $prose(() => history())

async function withEditor<T>(
  defaultValue: string,
  fn: (editor: Editor) => T | Promise<T>,
  { preserveSource = false } = {}
): Promise<T> {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, defaultValue)
      ctx.set(preserveSourceCtx, preserveSource)
    })
    .use(commonmark)
    .use(gfm)
    .use(historyPlugin)
  await editor.create()
  try {
    return await fn(editor)
  } finally {
    await editor.destroy().catch(() => {})
  }
}

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const parse = (editor: Editor, markdown: string) =>
  editor.ctx.get(parserCtx)(markdown) as Node

// Record every transaction that the view dispatches.
function recordTransactions(editor: Editor) {
  const view = viewOf(editor)
  const seen: Transaction[] = []
  const dispatch = view.dispatch.bind(view)
  view.dispatch = (tr) => {
    seen.push(tr)
    dispatch(tr)
  }
  return seen
}

// The position right after the first occurrence of `text`.
function posAfter(doc: Node, text: string) {
  let found = -1
  doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.isText) {
      const index = node.text!.indexOf(text)
      if (index >= 0) found = pos + index + text.length
    }
    return true
  })
  if (found < 0) throw new Error(`No "${text}" in the document`)
  return found
}

function select(editor: Editor, pos: number) {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

// The text right before the cursor.
function textBeforeCursor(editor: Editor, length: number) {
  const { state } = viewOf(editor)
  const { from } = state.selection
  return state.doc.textBetween(from - length, from)
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('setMarkdown', () => {
  const before = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n'
  const after = 'First paragraph.\n\nSecond one, changed.\n\nThird paragraph.\n'

  it('keeps the blocks that did not change and the selection in them', async () => {
    await withEditor(before, (editor) => {
      const view = viewOf(editor)
      const [first, , third] = view.state.doc.children
      select(editor, posAfter(view.state.doc, 'First'))

      expect(editor.action(setMarkdown(after))).toBe(true)

      const { doc } = view.state
      expect(doc.eq(parse(editor, after))).toBe(true)
      expect(doc.child(0)).toBe(first)
      expect(doc.child(2)).toBe(third)
      expect(textBeforeCursor(editor, 5)).toBe('First')
    })
  })

  it('moves a selection after the change with the content', async () => {
    await withEditor(before, (editor) => {
      select(editor, posAfter(viewOf(editor).state.doc, 'Third'))

      editor.action(setMarkdown(after))

      expect(textBeforeCursor(editor, 5)).toBe('Third')
    })
  })

  it('can be undone in one step', async () => {
    await withEditor(before, (editor) => {
      const view = viewOf(editor)
      const original = view.state.doc

      editor.action(setMarkdown(after))
      expect(undo(view.state, view.dispatch)).toBe(true)

      expect(view.state.doc.eq(original)).toBe(true)
    })
  })

  it('cannot be undone with addToHistory set to false', async () => {
    await withEditor(before, (editor) => {
      const view = viewOf(editor)

      editor.action(setMarkdown(after, { addToHistory: false }))
      undo(view.state, view.dispatch)

      expect(view.state.doc.eq(parse(editor, after))).toBe(true)
    })
  })

  it('sets the origin on the transaction', async () => {
    await withEditor(before, (editor) => {
      const seen = recordTransactions(editor)

      editor.action(setMarkdown(after, { origin: 'agent' }))

      const changes = seen.filter((tr) => tr.docChanged)
      expect(changes).toHaveLength(1)
      expect(changes[0]!.getMeta(transactionOriginMeta)).toBe('agent')
    })
  })

  it('dispatches nothing when nothing changes', async () => {
    await withEditor(before, (editor) => {
      const seen = recordTransactions(editor)

      expect(editor.action(setMarkdown(before))).toBe(true)

      expect(seen).toHaveLength(0)
    })
  })

  it('changes the link around an image', async () => {
    const from = '[![a](a.png)](https://old.example)\n'
    const to = '[![a](a.png)](https://new.example)\n'
    await withEditor(from, (editor) => {
      expect(editor.action(setMarkdown(to))).toBe(true)
      expect(viewOf(editor).state.doc.eq(parse(editor, to))).toBe(true)
      expect(editor.action(getMarkdown())).toBe(to)
    })
  })

  it('returns false for a markdown that does not parse', async () => {
    await withEditor(before, (editor) => {
      const view = viewOf(editor)
      const original = view.state.doc
      editor.ctx.set(
        sourceParserCtx,
        () => ({ doc: null, source: null }) as never
      )

      expect(editor.action(setMarkdown(after))).toBe(false)
      expect(view.state.doc).toBe(original)
    })
  })

  it('returns false when the parser throws', async () => {
    await withEditor(before, (editor) => {
      const view = viewOf(editor)
      const original = view.state.doc
      editor.ctx.set(sourceParserCtx, () => {
        throw new Error('no runner')
      })

      expect(editor.action(setMarkdown(after))).toBe(false)
      expect(view.state.doc).toBe(original)
    })
  })

  describe('with preserveSourceCtx', () => {
    const normalized = [
      ['a dash list', '- a\n- b\n'],
      [
        'a reference link',
        'See [the link][ref].\n\n[ref]: https://example.com\n',
      ],
      ['a setext heading', 'Title\n=====\n\ntext\n'],
    ] as const

    it.each(normalized)(
      'gives back %s byte for byte',
      async (_name, markdown) => {
        await withEditor(
          'Some text.\n',
          (editor) => {
            editor.action(setMarkdown(markdown))
            expect(editor.action(getMarkdown())).toBe(markdown)
          },
          { preserveSource: true }
        )
      }
    )

    it('takes the same content in another form without changing the document', async () => {
      const inline = 'See [the link](https://example.com).\n'
      const reference = 'See [the link][ref].\n\n[ref]: https://example.com\n'
      await withEditor(
        inline,
        (editor) => {
          const view = viewOf(editor)
          const doc = view.state.doc

          expect(editor.action(setMarkdown(reference))).toBe(true)

          expect(view.state.doc).toBe(doc)
          expect(editor.action(getMarkdown())).toBe(reference)
        },
        { preserveSource: true }
      )
    })
  })

  describe('applies', () => {
    const pairs = [
      ['a list marker', '- a\n- b\n', '* a\n* b\n'],
      ['a heading level', '# Title\n', '## Title\n'],
      ['a code block language', '```js\ncode\n```\n', '```ts\ncode\n```\n'],
      ['a block inserted in the middle', 'a\n\nc\n', 'a\n\nb\n\nc\n'],
      ['a block removed', 'a\n\nb\n\nc\n', 'a\n\nc\n'],
      ['a list item added', '- a\n- b\n', '- a\n- b\n- c\n'],
      [
        'a table cell changed',
        '| a | b |\n| - | - |\n| 1 | 2 |\n',
        '| a | b |\n| - | - |\n| 1 | 3 |\n',
      ],
      ['a mark added', 'some text\n', 'some **text**\n'],
      ['a nested list item', '- a\n  - b\n- c\n', '- a\n  - b\n  - b2\n- c\n'],
      ['a blockquote around a block', 'a\n\nb\n', 'a\n\n> b\n'],
      ['a paragraph into a heading', 'a\n\nb\n', 'a\n\n# b\n'],
      ['an empty document', 'a\n\nb\n', ''],
      ['a task checked', '- [ ] a\n- [ ] b\n', '- [ ] a\n- [x] b\n'],
      [
        'blocks reordered',
        '# A\n\ntext a\n\n# B\n\ntext b\n',
        '# B\n\ntext b\n\n# A\n\ntext a\n',
      ],
      ['an image', '![a](a.png)\n', '![b](b.png "t")\n'],
      ['a thematic break', 'a\n\n---\n\nb\n', 'a\n\nb\n\n---\n'],
    ] as const

    it.each(pairs)('%s, in both directions', async (_name, from, to) => {
      const directions: [string, string][] = [
        [from, to],
        [to, from],
      ]
      for (const [start, target] of directions) {
        await withEditor(start, (editor) => {
          const seen = recordTransactions(editor)
          editor.action(setMarkdown(target))
          // Look at the document that `setMarkdown` made. A plugin can
          // change it afterwards, for example to give a heading an id.
          const tr = seen.find((tr) => tr.docChanged)
          expect(tr?.doc.eq(parse(editor, target))).toBe(true)
        })
      }
    })
  })

  describe('falls back to a whole replace', () => {
    // `Transform.prototype.replace`, which both the changes and the whole
    // replace go through.
    const replaceOf = (editor: Editor) =>
      Object.getPrototypeOf(Object.getPrototypeOf(viewOf(editor).state.tr))

    it('when a change throws', async () => {
      await withEditor(before, (editor) => {
        const view = viewOf(editor)
        const first = view.state.doc.child(0)
        const spy = vi
          .spyOn(replaceOf(editor), 'replace')
          .mockImplementationOnce(() => {
            throw new RangeError('broken')
          })

        try {
          expect(editor.action(setMarkdown(after))).toBe(true)
        } finally {
          spy.mockRestore()
        }

        const { doc } = view.state
        expect(doc.eq(parse(editor, after))).toBe(true)
        // The whole document was replaced: no node was kept.
        expect(doc.child(0)).not.toBe(first)
      })
    })

    it('when the changes do not give the parsed document', async () => {
      await withEditor(before, (editor) => {
        const view = viewOf(editor)
        const first = view.state.doc.child(0)
        // The change does nothing, so the result is the old document.
        const spy = vi
          .spyOn(replaceOf(editor), 'replace')
          .mockImplementationOnce(function (this: Transaction) {
            return this
          })

        try {
          expect(editor.action(setMarkdown(after))).toBe(true)
        } finally {
          spy.mockRestore()
        }

        const { doc } = view.state
        expect(doc.eq(parse(editor, after))).toBe(true)
        expect(doc.child(0)).not.toBe(first)
      })
    })
  })

  describe('during a composition', () => {
    const compose = (editor: Editor) =>
      viewOf(editor).dom.dispatchEvent(new CompositionEvent('compositionstart'))
    const endComposition = (editor: Editor) =>
      viewOf(editor).dom.dispatchEvent(new CompositionEvent('compositionend'))

    it('waits for the composition to end', async () => {
      await withEditor(before, async (editor) => {
        const view = viewOf(editor)
        const original = view.state.doc
        compose(editor)
        expect(view.composing).toBe(true)

        expect(editor.action(setMarkdown(after))).toBe(false)
        expect(view.state.doc).toBe(original)

        // Not applied while the composition goes on.
        await wait(100)
        expect(view.state.doc).toBe(original)

        endComposition(editor)
        expect(view.state.doc).toBe(original)
        await wait(100)

        expect(view.state.doc.eq(parse(editor, after))).toBe(true)
      })
    })

    it('waits again when a new composition starts', async () => {
      await withEditor(before, async (editor) => {
        const view = viewOf(editor)
        const original = view.state.doc
        compose(editor)
        editor.action(setMarkdown(after))

        endComposition(editor)
        await wait(30)
        compose(editor)
        await wait(100)
        expect(view.state.doc).toBe(original)

        endComposition(editor)
        await wait(100)
        expect(view.state.doc.eq(parse(editor, after))).toBe(true)
      })
    })

    it('applies only the last of the calls that wait', async () => {
      await withEditor(before, async (editor) => {
        const view = viewOf(editor)
        const last = 'The last call.\n'
        compose(editor)

        expect(editor.action(setMarkdown(after))).toBe(false)
        expect(editor.action(setMarkdown(last))).toBe(false)
        const dispatch = vi.spyOn(view, 'dispatch')
        endComposition(editor)
        await wait(100)

        expect(view.state.doc.eq(parse(editor, last))).toBe(true)
        // The first call was dropped: it changed the document at no time.
        const changes = dispatch.mock.calls.filter(([tr]) => tr.docChanged)
        expect(changes.every(([tr]) => tr.doc.eq(parse(editor, last)))).toBe(
          true
        )
      })
    })

    it('drops a waiting call when a later call is applied at once', async () => {
      await withEditor(before, async (editor) => {
        const view = viewOf(editor)
        const last = 'The last call.\n'
        compose(editor)

        editor.action(setMarkdown(after))
        endComposition(editor)
        // The composition is over, but the waiting call has not run yet.
        expect(view.composing).toBe(false)
        expect(editor.action(setMarkdown(last))).toBe(true)
        await wait(100)

        expect(view.state.doc.eq(parse(editor, last))).toBe(true)
      })
    })

    it('applies nothing to a destroyed editor', async () => {
      const editor = Editor.make()
        .config((ctx) => ctx.set(defaultValueCtx, before))
        .use(commonmark)
        .use(gfm)
      await editor.create()
      const view = viewOf(editor)
      const dom = view.dom
      const remove = vi.spyOn(dom, 'removeEventListener')
      const dispatch = vi.spyOn(view, 'dispatch')
      compose(editor)
      editor.action(setMarkdown(after))

      await editor.destroy()
      dispatch.mockClear()
      dom.dispatchEvent(new CompositionEvent('compositionend'))
      await wait(100)

      expect(dispatch).not.toHaveBeenCalled()
      expect(remove).toHaveBeenCalledWith(
        'compositionend',
        expect.any(Function)
      )
    })

    it('applies at once with deferWhileComposing set to false', async () => {
      await withEditor(before, (editor) => {
        const view = viewOf(editor)
        compose(editor)

        expect(
          editor.action(setMarkdown(after, { deferWhileComposing: false }))
        ).toBe(true)

        expect(view.state.doc.eq(parse(editor, after))).toBe(true)
      })
    })
  })
})
