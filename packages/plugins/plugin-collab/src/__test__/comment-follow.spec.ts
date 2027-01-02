import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import {
  addCommentThread,
  comment,
  commentConfig,
  createMemoryCommentStore,
  type CommentConfig,
  type CommentStore,
} from '@milkdown/plugin-comment'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { undo } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector } from 'yjs'

import { collab, collabServiceCtx } from '..'
import { rangeOf, texts } from './comment-utils'

// Two editors with the comment plugin and a real `y-prosemirror`
// binding, with no range codec. The binding replaces
// the full document of an editor for each change of the peer. The test
// sends the updates by hand, so a remote change comes at a known time.
// The two editors share one store, as two clients of one server do.

interface Peer {
  editor: Editor
  view: EditorView
  ydoc: Doc
  /// The calls of `updateAnchor` that come from this peer only.
  updateAnchor: ReturnType<typeof vi.fn<CommentStore['updateAnchor']>>
}

async function createPeer(
  shared: CommentStore,
  config: Partial<CommentConfig> = {}
): Promise<Peer> {
  const ydoc = new Doc()
  // The store of the peer sends each call to the shared store.
  const updateAnchor = vi.fn<CommentStore['updateAnchor']>((id, anchor) =>
    shared.updateAnchor(id, anchor)
  )
  const store: CommentStore = { ...shared, updateAnchor }
  let next = 1
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, '')
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        store,
        createId: () => `id${next++}`,
        ...config,
      }))
    })
    .use(commonmark)
    .use(collab)
    .use(comment)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  editor.ctx.get(collabServiceCtx).bindDoc(ydoc).connect()
  return { editor, view: editor.ctx.get(editorViewCtx), ydoc, updateAnchor }
}

/// Send the updates of each doc to the other doc, with no network.
function sync(a: Peer, b: Peer) {
  applyUpdate(b.ydoc, encodeStateAsUpdate(a.ydoc, encodeStateVector(b.ydoc)))
  applyUpdate(a.ydoc, encodeStateAsUpdate(b.ydoc, encodeStateVector(a.ydoc)))
}

/// Two peers that share `markdown` and one store. Peer A has `config`.
async function createPeers(markdown: string, config?: Partial<CommentConfig>) {
  const store = createMemoryCommentStore()
  const a = await createPeer(store, config)
  a.editor.ctx.get(collabServiceCtx).applyTemplate(markdown)
  const b = await createPeer(store)
  sync(a, b)
  return { a, b, store }
}

const addThread = (peer: Peer, text: string) =>
  peer.editor.action((ctx) =>
    addCommentThread(ctx, { body: 'note', range: rangeOf(peer.view, text) })
  )

describe('collaboration', () => {
  it('shows a thread of one peer in the editor of the other peer', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    expect(texts(a.view)).toEqual({ id2: 'two' })
    expect(texts(b.view)).toEqual({ id2: 'two' })
  })

  it('moves a thread when the peer types before it', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    b.view.dispatch(b.view.state.tr.insertText('zero ', 1))
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('zero one two three')
    expect(texts(a.view)).toEqual({ id2: 'two' })
    expect(texts(b.view)).toEqual({ id2: 'two' })
  })

  it('keeps the text that the peer types in the range', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    const { from } = rangeOf(b.view, 'two')
    b.view.dispatch(b.view.state.tr.insertText('X', from + 1))
    sync(a, b)
    expect(texts(a.view)).toEqual({ id2: 'tXwo' })
    expect(texts(b.view)).toEqual({ id2: 'tXwo' })
  })

  it('keeps a thread when both peers change the text around it', async () => {
    const { a, b } = await createPeers('one two three\n\nlast block')
    addThread(a, 'two')
    a.view.dispatch(a.view.state.tr.insertText('A ', 1))
    b.view.dispatch(
      b.view.state.tr.insertText(' B', rangeOf(b.view, 'last block').to)
    )
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('A one two threelast block B')
    expect(texts(a.view)).toEqual({ id2: 'two' })
    expect(texts(b.view)).toEqual({ id2: 'two' })
  })

  it('keeps a thread when the peer splits its block before it', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    b.view.dispatch(b.view.state.tr.split(rangeOf(b.view, 'two').from - 1))
    sync(a, b)
    expect(a.view.state.doc.childCount).toBe(2)
    expect(texts(a.view)).toEqual({ id2: 'two' })
  })

  it('keeps a thread across two blocks when the peer joins them', async () => {
    const { a, b } = await createPeers('first\n\nsecond')
    const from = rangeOf(a.view, 'rst').from
    const to = rangeOf(a.view, 'sec').to
    a.editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: { from, to } })
    )
    expect(texts(a.view)).toEqual({ id2: 'rst\nsec' })

    b.view.dispatch(b.view.state.tr.join(rangeOf(b.view, 'first').to + 1))
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('firstsecond')
    expect(texts(a.view)).toEqual({ id2: 'rstsec' })
    expect(texts(b.view)).toEqual({ id2: 'rstsec' })
  })

  it('detaches a thread for both peers when the peer deletes its content', async () => {
    const onDetach = vi.fn()
    const { a, b, store } = await createPeers('one two three', { onDetach })
    addThread(a, 'two')
    const { from, to } = rangeOf(b.view, 'two ')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    sync(a, b)

    expect(texts(a.view)).toEqual({ id2: null })
    expect(texts(b.view)).toEqual({ id2: null })
    // The thread stays open, and the editor that got the change does not
    // report it.
    await Promise.resolve()
    expect(onDetach).not.toHaveBeenCalled()
    expect(store.list()).toMatchObject([{ id: 'id2', resolved: false }])
  })

  it('keeps a thread when the peer deletes the word before it', async () => {
    // The smallest replace between the two documents is the delete of
    // `wo t`, which cuts the `t` of `three`.
    const { a, b } = await createPeers('one two three')
    addThread(a, 'three')
    const { from, to } = rangeOf(b.view, 'two ')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('one three')
    expect(texts(a.view)).toEqual({ id2: 'three' })
    expect(texts(b.view)).toEqual({ id2: 'three' })
  })

  it('attaches the thread again for both peers after an undo of the peer', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    const { from, to } = rangeOf(b.view, 'two ')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    sync(a, b)
    expect(texts(a.view)).toEqual({ id2: null })

    undo(b.view.state)
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('one two three')
    expect(texts(a.view)).toEqual({ id2: 'two' })
    expect(texts(b.view)).toEqual({ id2: 'two' })
  })

  it('gives a thread its place in an editor that connects to a document with content', async () => {
    const { a, store } = await createPeers(
      `${'# Title\n\n'}${'filler text. '.repeat(40)}\n\none two three`
    )
    addThread(a, 'two')
    const [stored] = store.list()
    expect(stored!.anchor.from).toBeGreaterThan(400)

    // The editor has the threads before it has the shared document.
    const c = await createPeer(store)
    expect(texts(c.view)).toEqual({ id2: null })
    sync(a, c)
    expect(c.view.state.doc.textContent).toContain('one two three')
    expect(texts(c.view)).toEqual({ id2: 'two' })
  })

  it('attaches the thread again for both peers after the peer deleted its text one character at a time', async () => {
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    for (const text of ['two', 'tw', 't']) {
      const { to } = rangeOf(b.view, text)
      b.view.dispatch(b.view.state.tr.delete(to - 1, to))
    }
    sync(a, b)
    expect(texts(a.view)).toEqual({ id2: null })
    expect(texts(b.view)).toEqual({ id2: null })

    undo(b.view.state)
    sync(a, b)
    expect(a.view.state.doc.textContent).toBe('one two three')
    expect(texts(b.view)).toEqual({ id2: 'two' })
    expect(texts(a.view)).toEqual({ id2: 'two' })
  })

  it('writes the anchor only from the editor of the peer that made the change', async () => {
    vi.useFakeTimers()
    try {
      const { a, b, store } = await createPeers('one two three')
      addThread(a, 'two')
      a.updateAnchor.mockClear()
      b.updateAnchor.mockClear()

      b.view.dispatch(b.view.state.tr.insertText('zero ', 1))
      sync(a, b)
      vi.advanceTimersByTime(1000)
      expect(b.updateAnchor).toHaveBeenCalledTimes(1)
      expect(a.updateAnchor).not.toHaveBeenCalled()
      expect(store.list()[0]!.anchor).toMatchObject(rangeOf(b.view, 'two'))
    } finally {
      vi.useRealTimers()
    }
  })
})
