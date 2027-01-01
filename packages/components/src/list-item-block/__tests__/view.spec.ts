import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { listItemBlockComponent } from '..'

// A manual frame clock. The next `runFrame` runs the queued callbacks.
const frames = new Map<number, FrameRequestCallback>()
let nextFrameId = 0

function runFrame() {
  // Copy the ids first. A callback that a frame queues runs in the next frame.
  const due = Array.from(frames.keys())
  for (const id of due) {
    const callback = frames.get(id)
    frames.delete(id)
    callback?.(performance.now())
  }
}

const editors: Editor[] = []

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrameId, callback)
    return nextFrameId
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  frames.clear()
  vi.unstubAllGlobals()
})

async function createEditor(markdown: string) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    .use(commonmark)
    .use(listItemBlockComponent)
  await editor.create()
  editors.push(editor)
  const view = editor.ctx.get(editorViewCtx)
  const restores: Transaction[] = []
  const dispatch = view.dispatch.bind(view)
  view.dispatch = (tr: Transaction) => {
    if (tr.selectionSet && !tr.docChanged) restores.push(tr)
    dispatch(tr)
  }
  return { view, restores }
}

const bullets = (count: number) =>
  Array.from({ length: count }, (_, i) => `* item ${i + 1}`).join('\n')

describe('listItemBlockView selection restore', () => {
  it('dispatches one restore for many items that mount in one frame', async () => {
    const { view, restores } = await createEditor(bullets(40))
    const { anchor, head } = view.state.selection

    runFrame()

    expect(restores).toHaveLength(1)
    expect(view.state.selection.anchor).toBe(anchor)
    expect(view.state.selection.head).toBe(head)
  })

  it('restores the selection of the last item that mounts in the frame', async () => {
    const { view, restores } = await createEditor(bullets(3))
    runFrame()
    restores.length = 0

    const at = (text: string) => {
      let found = -1
      view.state.doc.descendants((node, pos) => {
        if (found < 0 && node.isText && node.text?.includes(text))
          found = pos + node.text.indexOf(text) + text.length
      })
      return found
    }
    const select = (pos: number) =>
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
      )

    select(at('item 1'))
    view.dispatch(view.state.tr.split(view.state.selection.from, 2))
    select(at('item 3'))
    view.dispatch(view.state.tr.split(view.state.selection.from, 2))
    const last = view.state.selection.head
    select(at('item 1'))
    restores.length = 0

    runFrame()

    expect(restores).toHaveLength(1)
    expect(view.state.selection.head).toBe(last)
  })

  it('does not restore for an item that is destroyed before the frame', async () => {
    const { view, restores } = await createEditor(bullets(3))
    runFrame()
    const before = view.state.doc
    view.dispatch(view.state.tr.split(5, 2))
    view.dispatch(
      view.state.tr.replaceWith(0, view.state.doc.content.size, before.content)
    )
    restores.length = 0

    runFrame()

    expect(restores).toHaveLength(0)
  })

  it('keeps the caret after text typed before the restore frame', async () => {
    const { view, restores } = await createEditor('* one')
    runFrame()
    const end = textEnd(view.state.doc)

    const split = view.state.tr.split(end, 2)
    split.setSelection(TextSelection.near(split.doc.resolve(end + 3)))
    view.dispatch(split)
    view.dispatch(view.state.tr.insertText('z'))
    const typed = view.state.selection.head
    restores.length = 0

    runFrame()

    expect(restores).toHaveLength(0)
    expect(view.state.selection.head).toBe(typed)
  })

  it('undoes a caret move that follows the split in the same frame', async () => {
    const { view, restores } = await createEditor('* one')
    runFrame()
    const end = textEnd(view.state.doc)

    const split = view.state.tr.split(end, 2)
    split.setSelection(TextSelection.near(split.doc.resolve(end + 3)))
    view.dispatch(split)
    const created = view.state.selection.head
    // The browser moves the caret back to the previous item.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
    )
    restores.length = 0

    runFrame()

    expect(restores).toHaveLength(1)
    expect(view.state.selection.head).toBe(created)
  })

  it('keeps a pointer selection made after a list item mounts', async () => {
    const { view, restores } = await createEditor('* one')
    runFrame()
    const end = textEnd(view.state.doc)

    const split = view.state.tr.split(end, 2)
    split.setSelection(TextSelection.near(split.doc.resolve(end + 3)))
    view.dispatch(split)
    view.dispatch(
      view.state.tr
        .setSelection(TextSelection.create(view.state.doc, end))
        .setMeta('pointer', true)
    )
    restores.length = 0

    runFrame()

    expect(restores).toHaveLength(0)
    expect(view.state.selection.head).toBe(end)
  })

  it('renumbers the items around a dropped item in the same update', async () => {
    const { view } = await createEditor('1. one\n2. two')
    runFrame()
    const labels = () =>
      Array.from(
        view.dom.querySelectorAll('.label'),
        (element) => element.textContent
      )
    expect(labels()).toEqual(['1.', '2.'])

    const { schema, doc } = view.state
    const item = schema.nodes.list_item!.create(
      null,
      schema.nodes.paragraph!.create(null, schema.text('new'))
    )
    const pos = 1 + doc.firstChild!.firstChild!.nodeSize
    const last = view.dom.querySelectorAll('.milkdown-list-item-block')[1]
    view.dispatch(view.state.tr.insert(pos, item).setMeta('uiEvent', 'drop'))
    await nextTick()

    expect(labels()).toEqual(['1.', '2.', '3.'])
    // The view of the item after it stays.
    expect(view.dom.querySelectorAll('.milkdown-list-item-block')[2]).toBe(last)
  })

  it('shows a bullet for an ordered item that moves to a bullet list', async () => {
    const { view } = await createEditor('* one\n* two\n\ntext\n\n1. three')
    runFrame()
    const { doc, tr } = view.state
    const from = doc.content.size - doc.lastChild!.nodeSize
    const item = doc.lastChild!.firstChild!
    tr.delete(from, doc.content.size)
    tr.insert(1 + doc.firstChild!.firstChild!.nodeSize, item)
    view.dispatch(tr)
    await nextTick()

    const labels = Array.from(
      view.dom.querySelectorAll('.label'),
      (element) => element.textContent
    )
    expect(labels).toEqual(['⦿', '⦿', '⦿'])
  })

  it('keeps a node selection that it captured at mount', async () => {
    const { view } = await createEditor('* one')
    runFrame()
    const { schema } = view.state
    const item = schema.nodes.list_item!.create(
      null,
      schema.nodes.paragraph!.create(null, schema.text('two'))
    )
    const pos = 1 + view.state.doc.firstChild!.firstChild!.nodeSize

    // A drop of a single node selects the dropped node.
    const drop = view.state.tr.insert(pos, item)
    drop.setSelection(NodeSelection.create(drop.doc, pos))
    view.dispatch(drop)
    // Move the selection away, so that only the restore can bring it back.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atStart(view.state.doc))
    )

    runFrame()

    expect(view.state.selection).toBeInstanceOf(NodeSelection)
    expect(view.state.selection.from).toBe(pos)
  })
})

describe('listItemBlockView DOM structure', () => {
  it('renders list items as li children of their list', async () => {
    const { view } = await createEditor(
      ['- one', '  - nested', '', '1. two'].join('\n')
    )
    const items = Array.from(
      view.dom.querySelectorAll('.milkdown-list-item-block')
    )

    expect(items.map((item) => item.tagName)).toEqual(['LI', 'LI', 'LI'])
    expect(items.map((item) => item.parentElement?.tagName)).toEqual([
      'UL',
      'UL',
      'OL',
    ])
    expect(
      items.every((item) =>
        item.firstElementChild?.classList.contains('list-item')
      )
    ).toBe(true)
    expect(view.dom.querySelector('ul > div, ol > div')).toBeNull()
  })
})

function textEnd(doc: Node) {
  let end = -1
  doc.descendants((node, pos) => {
    if (node.isText) end = pos + node.nodeSize
  })
  return end
}
