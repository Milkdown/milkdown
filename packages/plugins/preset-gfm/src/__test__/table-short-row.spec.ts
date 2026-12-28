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

/// A table with `width` header cells, `full` full body rows and `short`
/// body rows of one cell.
function table(width: number, full: number, short: number) {
  const header = Array.from({ length: width }, (_, i) => `h${i}`)
  const line = (cells: string[]) => `| ${cells.join(' | ')} |\n`
  return (
    line(header) +
    line(header.map(() => '-')) +
    line(header.map(() => 'f')).repeat(full) +
    line(['x']).repeat(short)
  )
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

  it('does not pad a table that adds too many cells', async () => {
    // 1000 missing cells per row, 1000 rows: far more than the source.
    const source = table(1000, 0, 1000)
    await withEditor(source, (editor) => {
      const counts = rows(editor).map((row) => row.length)
      expect(counts).toHaveLength(1001)
      expect(counts[0]).toBe(1000)
      expect(counts.slice(1).every((n) => n === 1)).toBe(true)
    })
  })

  it('pads a table that adds more than the minimum limit but not more than its source cells', async () => {
    // 20 columns, 100 full rows and 100 rows of one cell: 1900 missing
    // cells, 2120 source cells.
    await withEditor(table(20, 100, 100), (editor) => {
      const counts = rows(editor).map((row) => row.length)
      expect(counts).toHaveLength(201)
      expect(counts.every((n) => n === 20)).toBe(true)
    })
  })

  it('pads each table on its own', async () => {
    // The first table is over the limit. The second table still pads.
    const source = table(101, 0, 101) + '\n' + table(2, 0, 1)
    await withEditor(source, (editor) => {
      const counts = rows(editor).map((row) => row.length)
      expect(counts.slice(0, 102)).toEqual([101, ...Array(101).fill(1)])
      expect(counts.slice(102)).toEqual([2, 2])
    })
  })

  it('keeps the source of a table after an edit in an earlier table', async () => {
    const second = '| b | c |\n|---|---|\n| y |\n'
    const source = table(101, 0, 101) + '\n' + second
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
      putCursorIn(editorView, 'h0')
      editorView.dispatch(editorView.state.tr.insertText('new '))
      const markdown = editor.action(getMarkdown())
      expect(markdown).toContain('new h0')
      expect(markdown.endsWith('\n' + second)).toBe(true)
    } finally {
      await editor.destroy()
    }
  })
})
