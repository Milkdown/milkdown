import type { Editor } from '@milkdown/core'
import type { XmlElement, XmlText } from 'yjs'

import { trailing } from '@milkdown/plugin-trailing'
import { getListItemLabels } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { TextSelection } from '@milkdown/prose/state'
import { expect, it, onTestFinished } from 'vitest'
import { redo, undo } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import { docToMarkdown } from '..'
import {
  createAwareness,
  createEditor,
  serviceOf,
  syncDocs,
  viewOf,
} from './test-utils'

// A plugin that normalizes the document must not act on a remote change.
// Else each peer adds its own copy of the fix to the shared document.

async function createPeer() {
  const doc = new Doc()
  const editor = await createEditor('', [gfm, trailing].flat())
  onTestFinished(async () => {
    await editor.destroy()
    doc.destroy()
  })
  serviceOf(editor).bindDoc(doc).setAwareness(createAwareness(doc))
  return { doc, editor }
}

/// Two editors that share `markdown`. The sync is live until `offline`.
async function createPeers(markdown: string) {
  const a = await createPeer()
  const b = await createPeer()
  serviceOf(a.editor).applyTemplate(markdown).connect()
  let stop = syncDocs(a.doc, b.doc)
  serviceOf(b.editor).connect()
  onTestFinished(() => stop())
  return {
    a,
    b,
    offline: () => stop(),
    online: () => {
      stop = syncDocs(a.doc, b.doc)
    },
  }
}

const typesOf = (editor: Editor) =>
  viewOf(editor).state.doc.children.map((node) => node.type.name)

/// Move the cursor. The editor then writes its document to the shared one.
function touch(editor: Editor) {
  const view = viewOf(editor)
  const move = (atEnd: boolean) => {
    const { doc, tr } = view.state
    view.dispatch(
      tr.setSelection(
        atEnd ? TextSelection.atEnd(doc) : TextSelection.atStart(doc)
      )
    )
  }
  move(true)
  move(false)
}

/// The position of the first node of the type `name` whose text has
/// `text`.
function posOf(editor: Editor, name: string, text: string) {
  let result = -1
  viewOf(editor).state.doc.descendants((node, pos) => {
    if (
      result < 0 &&
      node.type.name === name &&
      node.textContent.includes(text)
    )
      result = pos
  })
  expect(result).toBeGreaterThanOrEqual(0)
  return result
}

it('adds no trailing node after a remote change, and one after a local change', async () => {
  const { a, b } = await createPeers('text\n\n```\ncode\n```\n\nlast')
  const editors = [a.editor, b.editor]

  // A peer with no trailing plugin, such as a server, deletes the last block.
  const server = new Doc()
  applyUpdate(server, encodeStateAsUpdate(a.doc))
  const fragment = server.getXmlFragment('prosemirror')
  fragment.delete(fragment.length - 1, 1)
  applyUpdate(a.doc, encodeStateAsUpdate(server))
  for (const editor of editors)
    expect(typesOf(editor)).toEqual(['paragraph', 'code_block'])

  editors.forEach(touch)
  for (const editor of editors)
    expect(typesOf(editor)).toEqual(['paragraph', 'code_block'])

  const view = viewOf(a.editor)
  view.dispatch(view.state.tr.insertText('!', 1))
  editors.forEach(touch)
  for (const editor of editors)
    expect(typesOf(editor)).toEqual(['paragraph', 'code_block', 'paragraph'])
})

it('gives the peers the trailing node that a local change adds, one time', async () => {
  const { a, b } = await createPeers('text')
  const view = viewOf(a.editor)
  const { code_block } = view.state.schema.nodes
  view.dispatch(view.state.tr.insert(6, code_block!.create()))
  ;[a.editor, b.editor].forEach(touch)
  for (const { editor } of [a, b])
    expect(typesOf(editor)).toEqual(['paragraph', 'code_block', 'paragraph'])
})

it('numbers the items of concurrent inserts right after the merge', async () => {
  const { a, b, offline, online } = await createPeers(
    '1. one\n2. two\n3. three'
  )
  offline()
  for (const [peer, after] of [
    [a, 'one'],
    [b, 'two'],
  ] as const) {
    const view = viewOf(peer.editor)
    const pos = posOf(peer.editor, 'list_item', after)
    const item = view.state.doc.nodeAt(pos)!
    view.dispatch(view.state.tr.insert(pos + item.nodeSize, item))
  }
  online()
  for (const { editor } of [a, b])
    expect([...getListItemLabels(viewOf(editor).state).values()]).toEqual([
      '1.',
      '2.',
      '3.',
      '4.',
      '5.',
    ])
})

it('connects to a shared document that still has the label of an item', async () => {
  const { doc, editor } = await createPeer()
  serviceOf(editor).applyTemplate('1. one\n2. two')
  const list = doc.getXmlFragment('prosemirror').get(0) as XmlElement
  list.toArray().forEach((item, index) => {
    const element = item as XmlElement
    element.setAttribute('label', `${index + 1}.`)
    element.setAttribute('listType', 'ordered')
  })

  serviceOf(editor).connect()
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText('!', 3))
  expect(editor.action(docToMarkdown(doc))).toBe('1. !one\n2. two\n')
  expect([...getListItemLabels(view.state).values()]).toEqual(['1.', '2.'])
})

it('shows the alignment of the column in a concurrent row', async () => {
  const { a, b, offline, online } = await createPeers(
    '| h |\n| --- |\n| x |\n\ntext'
  )
  offline()
  // A aligns the column. B adds a row at the same time.
  const viewA = viewOf(a.editor)
  viewA.dispatch(
    viewA.state.tr.setNodeAttribute(
      posOf(a.editor, 'table_header', 'h'),
      'alignment',
      'right'
    )
  )
  const viewB = viewOf(b.editor)
  const pos = posOf(b.editor, 'table_row', 'x')
  const row = viewB.state.doc.nodeAt(pos)!
  viewB.dispatch(viewB.state.tr.insert(pos + row.nodeSize, row))
  online()

  expect(viewA.state.doc.toJSON()).toEqual(viewB.state.doc.toJSON())
  for (const { editor } of [a, b]) {
    const cells = viewOf(editor).dom.querySelectorAll<HTMLElement>('th, td')
    expect(Array.from(cells).map((cell) => cell.style.textAlign)).toEqual([
      'right',
      'right',
      'right',
    ])
  }
})

it('connects to a shared document whose body cells have an alignment', async () => {
  const { doc, editor } = await createPeer()
  serviceOf(editor).applyTemplate('| h |\n| :-: |\n| x |\n\ntext')
  // A document of version 7 has the alignment in each cell. Here it is not
  // the one of the header cell, which must win.
  const table = doc.getXmlFragment('prosemirror').get(0) as XmlElement
  const cell = (table.get(1) as XmlElement).get(0) as XmlElement
  cell.setAttribute('alignment', 'right')

  serviceOf(editor).connect()
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.insertText('!', posOf(editor, 'table_cell', 'x') + 2)
  )
  expect(view.state.doc.textContent).toBe('h!xtext')
  const cells = view.dom.querySelectorAll<HTMLElement>('th, td')
  expect(Array.from(cells).map((cell) => cell.style.textAlign)).toEqual([
    'center',
    'center',
  ])
  expect(editor.action(docToMarkdown(doc))).toMatch(/\| :-+: \|/)
})

it('keeps the redo after an undo of the first edit of a document that needs a repair', async () => {
  const a = await createPeer()
  serviceOf(a.editor).applyTemplate('text\n\n```\ncode\n```').connect()
  const view = viewOf(a.editor)
  expect(typesOf(a.editor)).toEqual(['paragraph', 'code_block'])
  view.dispatch(view.state.tr.insertText('!', 1))
  expect(typesOf(a.editor)).toEqual(['paragraph', 'code_block', 'paragraph'])

  expect(undo(view.state)).toBe(true)
  expect(typesOf(a.editor)).toEqual(['paragraph', 'code_block'])
  touch(a.editor)
  expect(redo(view.state)).toBe(true)
  expect(view.state.doc.textContent).toBe('!textcode')
  expect(typesOf(a.editor)).toEqual(['paragraph', 'code_block', 'paragraph'])
})

it('keeps the line ends of a code block that a remote change brings', async () => {
  const { a, b } = await createPeers('```\ncode\n```\n\ntext')
  const server = new Doc()
  applyUpdate(server, encodeStateAsUpdate(a.doc))
  const block = server.getXmlFragment('prosemirror').get(0) as XmlElement
  const text = block.get(0) as XmlText
  text.insert(1, '\r\n')
  applyUpdate(a.doc, encodeStateAsUpdate(server))
  for (const { editor } of [a, b]) {
    touch(editor)
    expect(viewOf(editor).state.doc.firstChild!.textContent).toBe('c\r\node')
  }
  // A local change of the block repairs it.
  const view = viewOf(a.editor)
  view.dispatch(view.state.tr.insertText('\r', 1))
  expect(view.state.doc.firstChild!.textContent).not.toContain('\r')
})
