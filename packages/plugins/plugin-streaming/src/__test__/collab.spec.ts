import { commandsCtx, Editor, editorViewCtx } from '@milkdown/core'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import {
  acceptAllDiffsCmd,
  diff,
  diffConfig,
  diffPluginKey,
} from '@milkdown/plugin-diff'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ySyncPluginKey } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import {
  startStreamingCmd,
  pushChunkCmd,
  endStreamingCmd,
  streaming,
  streamingConfig,
} from '..'

async function peer() {
  const doc = new Doc()
  const invalidated = vi.fn()
  const editor = Editor.make()
    .config((ctx) => {
      ctx.update(diffConfig.key, (prev) => ({
        ...prev,
        isRemoteTransaction: (tr) =>
          tr.getMeta(ySyncPluginKey)?.isChangeOrigin === true,
        onReviewInvalidated: invalidated,
      }))
      ctx.update(streamingConfig.key, (prev) => ({
        ...prev,
        throttleMs: 0,
        scrollFollow: false,
      }))
    })
    .use(commonmark)
    .use(collab)
    .use(diff)
    .use(streaming)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
    doc.destroy()
  })
  const service = editor.ctx.get(collabServiceCtx)
  service.bindDoc(doc).connect()
  return {
    doc,
    service,
    view: editor.ctx.get(editorViewCtx),
    commands: editor.ctx.get(commandsCtx),
    invalidated,
  }
}

async function start() {
  const a = await peer()
  a.service.applyTemplate('Notes\n\nold')
  const b = await peer()
  const send = (from: Doc, to: Doc) =>
    applyUpdate(to, encodeStateAsUpdate(from))
  send(a.doc, b.doc)
  const { view, commands } = a
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 8, 11))
  )
  commands.call(startStreamingCmd.key, {
    insertAt: 'selection',
    diffReview: true,
  })
  commands.call(pushChunkCmd.key, 'new')
  return { a, b, send }
}

it('keeps tokens private and preserves a peer edit through acceptance', async () => {
  const { a, b, send } = await start()
  send(a.doc, b.doc)
  expect(b.view.state.doc.textContent).toBe('Notesold')
  b.view.dispatch(b.view.state.tr.insertText(' from B', 6))
  send(b.doc, a.doc)
  expect(a.view.state.doc.textContent).toBe('Notes from Bold')
  a.commands.call(endStreamingCmd.key)
  expect(diffPluginKey.getState(a.view.state)?.active).toBe(true)
  send(a.doc, b.doc)
  expect(b.view.state.doc.textContent).toBe('Notes from Bold')
  a.commands.call(acceptAllDiffsCmd.key)
  send(a.doc, b.doc)
  expect(b.view.state.doc.textContent).toBe('Notes from Bnew')
  expect(a.view.state.doc.toJSON()).toEqual(b.view.state.doc.toJSON())
  expect(a.invalidated).not.toHaveBeenCalled()
})

it('reports a conflict once and keeps the peer edit', async () => {
  const { a, b, send } = await start()
  b.view.dispatch(b.view.state.tr.insertText('!', 9))
  send(b.doc, a.doc)
  expect(a.invalidated).toHaveBeenCalledExactlyOnceWith('conflict')
  expect(a.commands.call(endStreamingCmd.key)).toBe(false)
  expect(a.view.state.doc.textContent).toBe('Noteso!ld')
  expect(a.view.state.doc.toJSON()).toEqual(b.view.state.doc.toJSON())
})

it('intercepts undo and redo before the collaboration keymap', async () => {
  const { a } = await start()
  for (const key of ['z', 'y', 'Z']) {
    const event = new KeyboardEvent('keydown', {
      key,
      ctrlKey: true,
      keyCode: key.toUpperCase().charCodeAt(0),
      shiftKey: key === 'Z',
      cancelable: true,
    })
    a.view.dom.dispatchEvent(event)
    expect(event.defaultPrevented, key).toBe(true)
  }
  expect(a.view.state.doc.textContent).toBe('Notesold')
  expect(a.invalidated).not.toHaveBeenCalled()
  expect(a.commands.call(endStreamingCmd.key)).toBe(true)
})
