import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { liftListItem, sinkListItem } from '@milkdown/prose/schema-list'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { RenderLabelProps } from '../config'

import { listItemBlockComponent, listItemBlockConfig } from '..'

const editors: Editor[] = []

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
})

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  vi.unstubAllGlobals()
})

// Renders each label as `<listType>:<depth>`, so the DOM shows the depth that
// renderLabel received.
async function createEditor(markdown: string) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
      ctx.set(listItemBlockConfig.key, {
        renderLabel: ({ listType, depth }: RenderLabelProps) =>
          `${listType}:${depth}`,
      })
    })
    .use(commonmark)
    .use(listItemBlockComponent)
  await editor.create()
  editors.push(editor)
  return editor.ctx.get(editorViewCtx)
}

const labels = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('.label-wrapper')).map(
    (el) => el.textContent
  )

it('passes the nesting depth to renderLabel', async () => {
  const view = await createEditor(
    ['- a', '  1. b', '     - c', '  2. d', '- e', '', '> - f', '>   - g'].join(
      '\n'
    )
  )

  expect(labels(view.dom)).toEqual([
    'bullet:1',
    'ordered:2',
    'bullet:3',
    'ordered:2',
    'bullet:1',
    'bullet:1',
    'bullet:2',
  ])
})

it('updates the depth when an item is nested deeper', async () => {
  const view = await createEditor(['- a', '- b'].join('\n'))
  let second = -1
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'list_item' && node.textContent === 'b') second = pos
  })
  const { state } = view
  view.dispatch(
    state.tr.setSelection(TextSelection.create(state.doc, second + 2))
  )
  sinkListItem(state.schema.nodes.list_item!)(view.state, view.dispatch)

  expect(labels(view.dom)).toEqual(['bullet:1', 'bullet:2'])
})

it('updates the depth of an item and its children when the item is lifted', async () => {
  const view = await createEditor(['- a', '  - b', '    - c'].join('\n'))
  let itemB = -1
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph' && node.textContent === 'b')
      itemB = pos + 1
  })
  const { state } = view
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, itemB)))
  liftListItem(state.schema.nodes.list_item!)(view.state, view.dispatch)

  expect(labels(view.dom)).toEqual(['bullet:1', 'bullet:1', 'bullet:2'])
})
