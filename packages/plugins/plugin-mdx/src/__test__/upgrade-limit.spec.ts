import type { Editor } from '@milkdown/core'

import { remarkCtx } from '@milkdown/core'
import { history, undo, undoDepth } from '@milkdown/prose/history'
import {
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
} from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import { viewOf, withEditor } from './test-utils'

// The length of the longest text that the upgrade plugin reads.
const LIMIT = 10000

// One line of `length` characters that is not valid: it ends with an
// expression that is not closed.
const lineOf = (length: number) => `${'x'.repeat(length - 2)} {`

// Count every parse of markdown from now on. The parser and the check
// of the plugin both go through `parse` of remark.
const spyOnParse = (editor: Editor) =>
  vi.spyOn(editor.ctx.get(remarkCtx), 'parse')

// The number of transactions that the editor applied.
const countKey = new PluginKey<number>('TEST_TRANSACTION_COUNT')
const countOf = (editor: Editor) => countKey.getState(viewOf(editor).state) ?? 0

// The plugins of one editor: the history, and the count of transactions.
// Each editor gets plugins of its own.
const withHistory = () => ({
  plugins: [
    $prose(() => history()),
    $prose(
      () =>
        new Plugin<number>({
          key: countKey,
          state: { init: () => 0, apply: (_tr, count) => count + 1 },
        })
    ),
  ],
})

// Put the cursor in the first block and replace `search` in its text.
// With `composing`, the edit is text that an input method still
// composes, so the plugin reads the node only when the selection leaves.
function edit(editor: Editor, search: string, text: string, composing = false) {
  const view = viewOf(editor)
  const { doc } = view.state
  const from = 1 + doc.child(0).textContent.lastIndexOf(search)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from)))
  const tr = view.state.tr.insertText(text, from, from + search.length)
  view.dispatch(composing ? tr.setMeta('composition', 1) : tr)
}

function leave(editor: Editor) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)))
}

const blur = (editor: Editor) =>
  viewOf(editor).dom.dispatchEvent(new FocusEvent('blur'))

const first = (editor: Editor) => viewOf(editor).state.doc.child(0)

describe('mdx invalid upgrade with a long node', () => {
  it('does not read a node over the limit when the selection leaves it', async () => {
    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      expect(first(editor).textContent).toHaveLength(LIMIT + 1)
      const parse = spyOnParse(editor)
      edit(editor, '{', '{!')
      expect(parse).not.toHaveBeenCalled()

      leave(editor)
      expect(parse).not.toHaveBeenCalled()
      expect(first(editor).type.name).toBe('mdx_invalid')
    })
  })

  it('does not read a node over the limit when the editor loses focus', async () => {
    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      const parse = spyOnParse(editor)
      edit(editor, '{', '{!')
      blur(editor)
      expect(parse).not.toHaveBeenCalled()
      expect(first(editor).type.name).toBe('mdx_invalid')
    })
  })

  it('does not read a node over the limit after an undo', async () => {
    await withEditor(
      `${lineOf(LIMIT + 1)}\n\nc\n`,
      (editor) => {
        const view = viewOf(editor)
        const message = first(editor).attrs.message
        edit(editor, '{', '{!')
        const parse = spyOnParse(editor)

        undo(view.state, view.dispatch)
        expect(parse).not.toHaveBeenCalled()
        expect(first(editor).textContent).toBe(lineOf(LIMIT + 1))
        expect(first(editor).attrs.message).toBe(message)
      },
      withHistory()
    )
  })

  it('reads a node at the limit, and not one over it', async () => {
    await withEditor(`${lineOf(LIMIT)}\n\nc\n`, (editor) => {
      edit(editor, '{', 'y', true)
      expect(first(editor).type.name).toBe('mdx_invalid')
      expect(first(editor).textContent).toHaveLength(LIMIT)
      leave(editor)
      expect(first(editor).type.name).toBe('paragraph')
    })

    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      edit(editor, '{', 'y', true)
      const parse = spyOnParse(editor)
      leave(editor)
      expect(parse).not.toHaveBeenCalled()
      expect(first(editor).type.name).toBe('mdx_invalid')
    })
  })

  it('reads a node at the limit while it is edited, and not one over it', async () => {
    await withEditor(`${lineOf(LIMIT)}\n\nc\n`, (editor) => {
      edit(editor, '{', 'y')
      expect(first(editor).type.name).toBe('paragraph')
    })

    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      const parse = spyOnParse(editor)
      edit(editor, '{', 'y')
      expect(parse).not.toHaveBeenCalled()
      expect(first(editor).type.name).toBe('mdx_invalid')
    })
  })

  it('reads a node again once it is back under the limit', async () => {
    await withEditor(`${lineOf(LIMIT)}\n\nc\n`, (editor) => {
      // The node grows past the limit, and its text gets valid.
      edit(editor, '{', 'zzy', true)
      expect(first(editor).textContent).toHaveLength(LIMIT + 2)
      leave(editor)
      expect(first(editor).type.name).toBe('mdx_invalid')

      // It shrinks back to the limit.
      edit(editor, 'zz', '', true)
      expect(first(editor).textContent).toHaveLength(LIMIT)
      expect(first(editor).type.name).toBe('mdx_invalid')
      leave(editor)
      expect(first(editor).type.name).toBe('paragraph')
    })
  })

  it('keeps the message of a node over the limit', async () => {
    // The text gets valid.
    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      const message = first(editor).attrs.message
      expect(message).not.toBe('')
      edit(editor, '{', 'y')
      leave(editor)
      expect(first(editor).type.name).toBe('mdx_invalid')
      expect(first(editor).attrs.message).toBe(message)
    })

    // The text has another error.
    await withEditor(`${lineOf(LIMIT + 1)}\n\nc\n`, (editor) => {
      const message = first(editor).attrs.message
      edit(editor, '{', '<br>')
      leave(editor)
      expect(first(editor).attrs.message).toBe(message)
    })
  })

  it('dispatches nothing for a node over the limit', async () => {
    await withEditor(
      `${lineOf(LIMIT + 1)}\n\nc\n`,
      (editor) => {
        const view = viewOf(editor)
        edit(editor, '{', 'y')
        const depth = undoDepth(view.state)
        const count = countOf(editor)

        leave(editor)
        // Only the transaction that moved the selection.
        expect(countOf(editor)).toBe(count + 1)
        expect(undoDepth(view.state)).toBe(depth)
      },
      withHistory()
    )

    await withEditor(
      `${lineOf(LIMIT + 1)}\n\nc\n`,
      (editor) => {
        const view = viewOf(editor)
        edit(editor, '{', 'y')
        const depth = undoDepth(view.state)
        const count = countOf(editor)

        blur(editor)
        expect(countOf(editor)).toBe(count)
        expect(undoDepth(view.state)).toBe(depth)
      },
      withHistory()
    )
  })

  describe('with the nodes next to it', () => {
    // A component with an error before blocks that are valid.
    const componentOf = (blocks: number) =>
      [
        '<Callout>',
        'a { b',
        ...Array.from({ length: blocks }, () => 'x'.repeat(999)),
        '</Callout>',
        'c',
      ].join('\n\n')

    it('joins the tags when all the text is under the limit', async () => {
      await withEditor(componentOf(8), (editor) => {
        const { doc } = viewOf(editor).state
        expect(doc.child(0).type.name).toBe('mdx_invalid')
        expect(doc.child(1).type.name).toBe('mdx_invalid')
        expect(doc.child(2).type.name).toBe('paragraph')

        const view = viewOf(editor)
        const from = 1 + doc.child(0).nodeSize + 'a '.length
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(doc, from))
        )
        view.dispatch(view.state.tr.insertText('x', from, from + 1))
        expect(view.state.doc.child(0).type.name).toBe('mdx_jsx_flow')
      })
    })

    it('does not join the tags when all the text is over the limit', async () => {
      await withEditor(componentOf(11), (editor) => {
        const view = viewOf(editor)
        const { doc } = view.state
        const from = 1 + doc.child(0).nodeSize + 'a '.length
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(doc, from))
        )
        const parse = spyOnParse(editor)
        view.dispatch(view.state.tr.insertText('x', from, from + 1))

        const after = view.state.doc
        expect(after.child(0).type.name).toBe('mdx_invalid')
        expect(after.child(1).type.name).toBe('paragraph')
        expect(after.child(1).textContent).toBe('a x b')
        expect(after.child(13).type.name).toBe('mdx_invalid')
        // Every parse is of a short text: the node, and the place of the
        // cursor in it.
        for (const [markdown] of parse.mock.calls)
          expect(String(markdown).length).toBeLessThan(100)

        leave(editor)
        expect(view.state.doc.child(0).type.name).toBe('mdx_invalid')
      })
    })
  })
})
