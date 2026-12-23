import {
  editorStateCtx,
  editorStateOptionsCtx,
  editorViewOptionsCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { browser } from '@milkdown/prose'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { replaceAll, setMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { frontmatterBodySelection, frontmatterBodyStart } from '..'
import { docOf, press, selectionOf, viewOf, withEditor } from './test-utils'

const cursor = (pos: number) => ({ type: 'text', anchor: pos, head: pos })
const matter = '---\na: 1\n---\n\n'
const next = '---\nn: 1\n---\n\nnew\n'

describe('frontmatterSelectionPlugin', () => {
  it('puts the first selection at the start of the body', async () => {
    await withEditor(`${matter}body\n`, (editor) => {
      expect(selectionOf(editor)).toEqual(cursor(7))
      expect(editor.ctx.get(editorStateCtx).selection.toJSON()).toEqual(
        cursor(7)
      )
    })
  })

  it('keeps the start of a document with no frontmatter', async () => {
    await withEditor('body\n', (editor) => {
      expect(selectionOf(editor)).toEqual(cursor(1))
    })
  })

  it('selects a first block of the body that has no text', async () => {
    await withEditor(`${matter}***\n\nx\n`, (editor) => {
      const { selection } = viewOf(editor).state
      expect(selection).toBeInstanceOf(NodeSelection)
      expect(selection.from).toBe(6)
    })
  })

  it('works in a read-only editor', async () => {
    await withEditor(
      `${matter}body\n`,
      (editor) => {
        expect(viewOf(editor).editable).toBe(false)
        expect(selectionOf(editor)).toEqual(cursor(7))
      },
      {
        config: (ctx) =>
          ctx.update(editorViewOptionsCtx, (prev) => ({
            ...prev,
            editable: () => false,
          })),
      }
    )
  })

  it('keeps a selection that the options give', async () => {
    await withEditor(
      `${matter}body\n`,
      (editor) => {
        expect(selectionOf(editor)).toEqual(cursor(2))
      },
      {
        config: (ctx) =>
          ctx.update(editorStateOptionsCtx, (prev) => (options) => {
            const result = prev(options)
            return {
              ...result,
              selection: TextSelection.create(result.doc!, 2),
            }
          }),
      }
    )
  })

  it('puts the selection at the start of the body after replaceAll with flush', async () => {
    await withEditor('old\n\nmore\n', (editor) => {
      editor.action(replaceAll(next, true))
      expect(docOf(editor)).toBe('doc(frontmatter("n: 1"), paragraph("new"))')
      expect(selectionOf(editor)).toEqual(cursor(7))
    })
  })

  // The selection maps through the change, so it goes to the end of the
  // new document. It does not go into the frontmatter.
  it('leaves the selection of replaceAll to the mapping', async () => {
    await withEditor('old\n\nmore\n', (editor) => {
      editor.action(replaceAll(next))
      expect(docOf(editor)).toBe('doc(frontmatter("n: 1"), paragraph("new"))')
      expect(selectionOf(editor)).toEqual(cursor(10))
    })
  })

  it('leaves the selection of setMarkdown to the mapping', async () => {
    await withEditor(`${matter}old\n`, (editor) => {
      editor.action(setMarkdown(next))
      expect(docOf(editor)).toBe('doc(frontmatter("n: 1"), paragraph("new"))')
      expect(selectionOf(editor)).toEqual(cursor(7))
    })
    await withEditor('old\n\nmore\n', (editor) => {
      editor.action(setMarkdown(next))
      expect(selectionOf(editor)).toEqual(cursor(10))
    })
  })

  it('leaves the arrow keys to the browser', async () => {
    await withEditor(`${matter}body\n`, (editor) => {
      expect(press(editor, 'ArrowUp')).toBe(false)
      expect(press(editor, 'ArrowLeft')).toBe(false)
      expect(selectionOf(editor)).toEqual(cursor(7))
    })
  })

  it('lets select-all include the frontmatter', async () => {
    await withEditor(`${matter}body\n`, (editor) => {
      const init = browser.mac ? { metaKey: true } : { ctrlKey: true }
      expect(press(editor, 'a', init)).toBe(true)
      const { selection, doc } = viewOf(editor).state
      expect([selection.from, selection.to]).toEqual([0, doc.content.size])
    })
  })
})

describe('frontmatterBodyStart', () => {
  it('gives the position after the frontmatter', async () => {
    await withEditor(`${matter}body\n`, (editor) => {
      const doc = viewOf(editor).state.doc
      expect(frontmatterBodyStart(doc)).toBe(6)
      expect(doc.nodeAt(6)?.type.name).toBe('paragraph')
      expect(frontmatterBodySelection(doc).toJSON()).toEqual(cursor(7))
    })
  })

  it('gives 0 without a frontmatter', async () => {
    await withEditor('body\n', (editor) => {
      const doc = viewOf(editor).state.doc
      expect(frontmatterBodyStart(doc)).toBe(0)
      expect(frontmatterBodySelection(doc).toJSON()).toEqual(cursor(1))
    })
  })

  it('works in an editor without the plugins', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(frontmatterBodyStart(viewOf(editor).state.doc)).toBe(0)
      },
      { plugins: [commonmark] }
    )
  })
})
