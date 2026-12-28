import type { EditorView } from '@milkdown/prose/view'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  preserveSourceCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { TableMap } from '@milkdown/prose/tables'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  addColBeforeCommand,
  deleteSelectedCellsCommand,
  gfm,
  goToNextTableCellCommand,
  selectColCommand,
} from '..'
import { roundTrip, withEditor } from './test-utils'

// The second body row has fewer cells than the header row.
const markdown = '| a | b | c |\n| - | - | - |\n| 1 |\n| x | y | z |\n'

function view(editor: Editor) {
  return editor.ctx.get(editorViewCtx)
}

function rows(editor: Editor) {
  const result: string[][] = []
  view(editor).state.doc.descendants((node) => {
    if (
      node.type.name === 'table_header_row' ||
      node.type.name === 'table_row'
    ) {
      const cells: string[] = []
      node.forEach((cell) => cells.push(cell.textContent))
      result.push(cells)
      return false
    }
    return true
  })
  return result
}

function putCursorIn(editorView: EditorView, text: string) {
  let pos = -1
  editorView.state.doc.descendants((node, nodePos) => {
    if (pos === -1 && node.isText && node.text === text) pos = nodePos
  })
  expect(pos).toBeGreaterThan(-1)
  editorView.dispatch(
    editorView.state.tr.setSelection(
      TextSelection.create(editorView.state.doc, pos)
    )
  )
}

describe('table with a short row', () => {
  it('adds the missing cells when it parses the table', async () => {
    await withEditor(
      markdown,
      (editor) => {
        expect(rows(editor)).toEqual([
          ['a', 'b', 'c'],
          ['1', '', ''],
          ['x', 'y', 'z'],
        ])
        let problems: unknown = 'no table'
        view(editor).state.doc.descendants((node) => {
          if (node.type.name === 'table')
            problems = TableMap.get(node).problems ?? null
        })
        expect(problems).toBeNull()
      },
      commonmark,
      gfm
    )
  })

  it('serializes the short row with all its cells', async () => {
    expect(await roundTrip(markdown)).toBe(
      '| a | b | c |\n| - | - | - |\n| 1 |   |   |\n| x | y | z |\n'
    )
  })

  it('moves to the next cell of the short row on tab', async () => {
    await withEditor(markdown, (editor) => {
      const editorView = view(editor)
      putCursorIn(editorView, '1')
      editor.ctx.get(commandsCtx).call(goToNextTableCellCommand.key)
      editorView.dispatch(editorView.state.tr.insertText('T'))
      expect(rows(editor)).toEqual([
        ['a', 'b', 'c'],
        ['1', 'T', ''],
        ['x', 'y', 'z'],
      ])
    })
  })

  it('adds a column before the last column in every row', async () => {
    await withEditor(markdown, (editor) => {
      putCursorIn(view(editor), 'z')
      editor.ctx.get(commandsCtx).call(addColBeforeCommand.key)
      expect(rows(editor)).toEqual([
        ['a', 'b', '', 'c'],
        ['1', '', '', ''],
        ['x', 'y', '', 'z'],
      ])
    })
  })

  it('deletes the last column', async () => {
    await withEditor(markdown, (editor) => {
      putCursorIn(view(editor), 'a')
      const commands = editor.ctx.get(commandsCtx)
      commands.call(selectColCommand.key, { index: 2 })
      commands.call(deleteSelectedCellsCommand.key)
      expect(rows(editor)).toEqual([
        ['a', 'b'],
        ['1', ''],
        ['x', 'y'],
      ])
    })
  })

  it('keeps the source of a short row that is not edited', async () => {
    const source = '| a | b |\n|---|---|\n| 1 |\n\ntext\n'
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, source)
        ctx.set(preserveSourceCtx, true)
      })
      .use(commonmark)
      .use(gfm)
    await editor.create()
    try {
      const editorView = view(editor)
      putCursorIn(editorView, 'text')
      editorView.dispatch(editorView.state.tr.insertText('new '))
      expect(editor.action(getMarkdown())).toBe(
        '| a | b |\n|---|---|\n| 1 |\n\nnew text\n'
      )
    } finally {
      await editor.destroy()
    }
  })

  it('limits the cells that a wide table with many short rows adds', async () => {
    const width = 1000
    const source =
      '|' +
      'a|'.repeat(width) +
      '\n|' +
      '-|'.repeat(width) +
      '\n' +
      '|x|\n'.repeat(1000)
    await withEditor(source, (editor) => {
      const counts = rows(editor).map((row) => row.length)
      // The budget of 10,000 cells pads 10 rows. The other rows stay short.
      expect(counts.filter((n) => n === width)).toHaveLength(11)
      expect(counts.filter((n) => n === 1)).toHaveLength(990)
    })
  })

  it('shares the limit between all tables of a document', async () => {
    const table =
      '|' +
      'a|'.repeat(100) +
      '\n|' +
      '-|'.repeat(100) +
      '\n' +
      '|x|\n'.repeat(100)
    const source = Array.from({ length: 20 }, () => table).join('\n')
    await withEditor(source, (editor) => {
      const added =
        rows(editor).reduce((sum, row) => sum + row.length, 0) -
        20 * (100 + 100)
      expect(added).toBeLessThanOrEqual(10_000)
      expect(added).toBeGreaterThan(9_000)
    })
  })
})
