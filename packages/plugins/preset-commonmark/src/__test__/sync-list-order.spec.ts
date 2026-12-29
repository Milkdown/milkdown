import type { Editor } from '@milkdown/core'

import { commandsCtx, editorViewCtx, schemaCtx } from '@milkdown/core'
import { Node } from '@milkdown/prose/model'
import { TextSelection } from '@milkdown/prose/state'
import { getHTML, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { getListItemLabels, liftListItemCommand } from '..'
import { withEditor } from './test-utils'

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const labelsOf = (editor: Editor) => [
  ...getListItemLabels(viewOf(editor).state).values(),
]
const domLabels = (editor: Editor) =>
  Array.from(viewOf(editor).dom.querySelectorAll<HTMLElement>('li')).map(
    ({ dataset }) => dataset.label ?? null
  )

function posOf(editor: Editor, name: string, text: string) {
  let result = -1
  viewOf(editor).state.doc.descendants((node, pos) => {
    if (node.type.name === name && node.firstChild?.textContent === text)
      result = pos
  })
  expect(result).toBeGreaterThanOrEqual(0)
  return result
}

/// Move the item `text` to a position, as a drop does.
function move(editor: Editor, text: string, target: number) {
  const view = viewOf(editor)
  const pos = posOf(editor, 'list_item', text)
  const item = view.state.doc.nodeAt(pos)!
  const tr = view.state.tr.delete(pos, pos + item.nodeSize)
  tr.insert(tr.mapping.map(target), item).setMeta('uiEvent', 'drop')
  view.dispatch(tr)
  view.state.doc.check()
}

describe('syncListOrderPlugin', () => {
  it('labels the items of ordered lists only', () =>
    withEditor('3. a\n   - b\n     1. c\n4. d\n', (editor) => {
      expect(labelsOf(editor)).toEqual(['3.', '1.', '4.'])
      expect(domLabels(editor)).toEqual(['3.', null, '1.', '4.'])
    }))

  it('follows an insert in the same update, with one transaction', () =>
    withEditor('1. a\n2. b\n3. c\n', (editor) => {
      const view = viewOf(editor)
      let count = 0
      view.setProps({
        dispatchTransaction: (tr) => {
          count++
          view.updateState(view.state.apply(tr))
        },
      })
      const rest = view.state.doc.firstChild!.child(2)
      view.dispatch(view.state.tr.insert(1, view.state.doc.nodeAt(1)!))
      expect(domLabels(editor)).toEqual(['1.', '2.', '3.', '4.'])
      expect(count).toBe(1)
      // The items after it are the same nodes.
      expect(view.state.doc.firstChild!.child(3)).toBe(rest)
    }))

  it('follows the start number and the type of the list', () =>
    withEditor('1. a\n2. b\n', (editor) => {
      const view = viewOf(editor)
      const { bullet_list, ordered_list } = view.state.schema.nodes
      view.dispatch(view.state.tr.setNodeAttribute(0, 'order', 5))
      expect(domLabels(editor)).toEqual(['5.', '6.'])
      view.dispatch(view.state.tr.setNodeMarkup(0, bullet_list))
      expect(domLabels(editor)).toEqual([null, null])
      view.dispatch(view.state.tr.setNodeMarkup(0, ordered_list))
      expect(domLabels(editor)).toEqual(['1.', '2.'])
    }))

  it.each([
    ['first', '- one\n- two\n', 'one', ['x', 'one', 'two']],
    ['second', '- one\n- two\n', 'two', ['one', 'x', 'two']],
  ])(
    'makes an ordered item a bullet item when it moves to the %s place of a bullet list',
    (_name, bullets, before, order) =>
      withEditor(`${bullets}\ntext\n\n1. w\n2. x\n3. y\n`, (editor) => {
        move(editor, 'x', posOf(editor, 'list_item', before))
        expect(domLabels(editor)).toEqual([null, null, null, '1.', '2.'])
        expect(editor.action(getMarkdown())).toBe(
          `${order.map((text) => `- ${text}\n`).join('')}\ntext\n\n1. w\n2. y\n`
        )
      })
  )

  it('numbers a bullet item that moves to an ordered list', () =>
    withEditor('1. a\n2. b\n\ntext\n\n- x\n- y\n', (editor) => {
      move(editor, 'x', posOf(editor, 'list_item', 'b'))
      expect(domLabels(editor)).toEqual(['1.', '2.', '3.', null])
    }))

  it('follows an item that lifts to a list of another kind', () =>
    withEditor('- a\n  1. b\n- c\n', (editor) => {
      const view = viewOf(editor)
      const pos = posOf(editor, 'list_item', 'b') + 2
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
      )
      editor.ctx.get(commandsCtx).call(liftListItemCommand.key)
      expect(domLabels(editor)).toEqual([null, null, null])
    }))

  it('keeps the label out of the HTML', () =>
    withEditor('2. a\n', (editor) => {
      const html = editor.action(getHTML())
      expect(html).toContain('start="2"')
      expect(html).not.toContain('data-label')
      expect(html).not.toContain('data-list-type')
    }))

  it('reads a document that still has the attributes', () =>
    withEditor('', (editor) => {
      const doc = Node.fromJSON(editor.ctx.get(schemaCtx), {
        type: 'doc',
        content: [
          {
            type: 'ordered_list',
            content: [
              {
                type: 'list_item',
                attrs: { label: '1.', listType: 'ordered', spread: false },
                content: [{ type: 'paragraph' }],
              },
            ],
          },
        ],
      })
      expect(doc.firstChild!.firstChild!.attrs).toEqual({ spread: false })
    }))
})
