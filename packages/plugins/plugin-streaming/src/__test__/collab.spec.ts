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
  abortStreamingCmd,
  startStreamingCmd,
  pushChunkCmd,
  endStreamingCmd,
  streaming,
  streamingConfig,
} from '..'

async function peer() {
  const doc = new Doc()
  const invalidated = vi.fn()
  const liveConflict = vi.fn()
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
        onLiveConflict: liveConflict,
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
    liveConflict,
  }
}

async function start(diffReview = true) {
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
    diffReview,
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

it.each([true, false])(
  'keeps the peer edit on conflict (review: %s)',
  async (review) => {
    const { a, b, send } = await start(review)
    send(a.doc, b.doc)
    b.view.dispatch(b.view.state.tr.insertText('!', 9))
    send(b.doc, a.doc)
    await Promise.resolve()
    if (review) {
      expect(a.invalidated).toHaveBeenCalledExactlyOnceWith('conflict')
      expect(a.liveConflict).not.toHaveBeenCalled()
    } else {
      expect(a.liveConflict).toHaveBeenCalledTimes(1)
      expect(a.liveConflict.mock.calls[0]?.[0].textContent).toBe('Notesold')
    }
    expect(a.commands.call(abortStreamingCmd.key)).toBe(false)
    expect(a.commands.call(endStreamingCmd.key)).toBe(false)
    expect(a.view.state.doc.textContent).toBe(
      review ? 'Noteso!ld' : 'Notesn!ew'
    )
    expect(a.view.state.doc.toJSON()).toEqual(b.view.state.doc.toJSON())
  }
)

it.each([true, false])(
  'intercepts undo and redo before the collaboration keymap (review: %s)',
  async (review) => {
    const { a } = await start(review)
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
    expect(a.view.state.doc.textContent).toBe(review ? 'Notesold' : 'Notesnew')
    expect(a.invalidated).not.toHaveBeenCalled()
    expect(a.commands.call(endStreamingCmd.key)).toBe(true)
  }
)

it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  'does not deliver an old conflict after a replacement starts (review: %s, ended: %s)',
  async (review, ended) => {
    const { a, b, send } = await start(review)
    const callback = review ? a.invalidated : a.liveConflict
    callback.mockImplementation(() => a.commands.call(abortStreamingCmd.key))
    send(a.doc, b.doc)
    b.view.dispatch(b.view.state.tr.insertText('!', 9))
    send(b.doc, a.doc)
    expect(a.commands.call(startStreamingCmd.key, { insertAt: 'cursor' })).toBe(
      true
    )
    if (ended) expect(a.commands.call(abortStreamingCmd.key)).toBe(true)
    await Promise.resolve()
    expect(callback).not.toHaveBeenCalled()
    expect(a.commands.call(pushChunkCmd.key, 'replacement')).toBe(!ended)
  }
)

it.each([false, true])(
  'preserves peer edits in a live stream (abort: %s)',
  async (abort) => {
    const { a, b, send } = await start(false)
    a.commands.call(pushChunkCmd.key, ' text')
    send(a.doc, b.doc)
    expect(b.view.state.doc.textContent).toBe('Notesnew text')
    b.view.dispatch(b.view.state.tr.insertText(' from B', 6))
    send(b.doc, a.doc)
    expect(a.view.state.doc.textContent).toBe('Notes from Bnew text')
    expect(a.commands.call(pushChunkCmd.key, '!')).toBe(true)
    if (abort) a.commands.call(abortStreamingCmd.key)
    else a.commands.call(endStreamingCmd.key)
    send(a.doc, b.doc)
    expect(b.view.state.doc.textContent).toBe(
      abort ? 'Notes from Bold' : 'Notes from Bnew text!'
    )
    expect(a.view.state.doc.toJSON()).toEqual(b.view.state.doc.toJSON())
  }
)
