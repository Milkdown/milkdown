import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import {
  addCommentThread,
  comment,
  commentConfig,
  getCommentThreads,
  type CommentThread,
} from '@milkdown/plugin-comment'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { undo } from 'y-prosemirror'
import {
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
  Map as YMap,
} from 'yjs'

import { collab, collabServiceCtx } from '..'
import { createYjsCommentStore, yjsRangeCodec } from '../comment'
import { rangeOf, texts } from './comment-utils'

/// Let the editors write the anchors of the threads that their own
/// user changed. The delay of the test is 5 ms. An editor writes a guess
/// after 20 ms.
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

/// Send the updates of each doc to the other doc, with no network.
/// A store calls its listeners in a microtask for a change of a peer, so
/// the function waits for them.
async function sync(a: Doc, b: Doc) {
  // A provider gives an update to the editor in a later task. Thus each
  // editor compares its threads with the store before the update comes.
  await Promise.resolve()
  applyUpdate(b, encodeStateAsUpdate(a, encodeStateVector(b)))
  applyUpdate(a, encodeStateAsUpdate(b, encodeStateVector(a)))
  await Promise.resolve()
  await Promise.resolve()
}

const thread = (id: string, createdAt = 1): CommentThread => ({
  id,
  anchor: {
    type: 'text',
    from: 1,
    to: 4,
    quote: { exact: 'abc', prefix: '', suffix: '' },
  },
  resolved: false,
  comments: [
    { id: 'c1', author: { id: 'u', name: 'U' }, body: 'one', createdAt },
  ],
  createdAt,
})

const reply = (id: string) => ({
  id,
  author: { id: 'u', name: 'U' },
  body: id,
  createdAt: 2,
})

/// Two stores on two docs that are synced by hand.
function createStores() {
  const a = new Doc()
  const b = new Doc()
  const storeA = createYjsCommentStore(a.getMap('comments'))
  const storeB = createYjsCommentStore(b.getMap('comments'))
  onTestFinished(() => {
    storeA.destroy()
    storeB.destroy()
  })
  return { a, b, storeA, storeB }
}

describe('createYjsCommentStore', () => {
  it('gives a thread of one peer to the other peer', async () => {
    const { a, b, storeA, storeB } = createStores()
    storeA.createThread(thread('t1'))
    await sync(a, b)
    expect(storeB.list()).toEqual([thread('t1')])
  })

  it('returns the same list until the threads change', async () => {
    const { storeA } = createStores()
    storeA.createThread(thread('t1'))
    const list = storeA.list()
    expect(storeA.list()).toBe(list)
    storeA.setResolved('t1', true)
    expect(storeA.list()).not.toBe(list)
    expect(list[0]!.resolved).toBe(false)
  })

  it('keeps the comments that two peers add at the same time', async () => {
    const { a, b, storeA, storeB } = createStores()
    storeA.createThread(thread('t1'))
    await sync(a, b)
    storeA.addComment('t1', reply('from-a'))
    storeB.addComment('t1', reply('from-b'))
    await sync(a, b)

    const bodies = (store: typeof storeA) =>
      store.list()[0]!.comments.map((item) => item.body)
    expect(bodies(storeA)).toHaveLength(3)
    expect(bodies(storeA)).toEqual(bodies(storeB))
    expect(bodies(storeA)).toEqual(
      expect.arrayContaining(['one', 'from-a', 'from-b'])
    )
  })

  it('changes and removes a comment, and resolves and removes a thread', async () => {
    const { a, b, storeA, storeB } = createStores()
    storeA.createThread(thread('t1'))
    storeA.addComment('t1', reply('c2'))
    storeA.updateComment('t1', 'c1', 'changed', 5)
    storeA.removeComment('t1', 'c2')
    storeA.setResolved('t1', true)
    await sync(a, b)
    expect(storeB.list()).toMatchObject([
      {
        id: 't1',
        resolved: true,
        comments: [{ id: 'c1', body: 'changed', editedAt: 5 }],
      },
    ])

    storeB.removeThread('t1')
    await sync(a, b)
    expect(storeA.list()).toEqual([])
  })

  it('calls a listener one time for each change, also for a change of a peer', async () => {
    const { a, b, storeA, storeB } = createStores()
    const listener = vi.fn()
    storeB.subscribe(listener)
    storeA.createThread(thread('t1'))
    await sync(a, b)
    expect(listener).toHaveBeenCalledTimes(1)

    const own = vi.fn()
    const remove = storeA.subscribe(own)
    storeA.updateComment('t1', 'c1', 'changed', 5)
    expect(own).toHaveBeenCalledTimes(1)
    storeA.setResolved('t1', false)
    storeA.addComment('t1', thread('t1').comments[0]!)
    storeA.removeThread('none')
    expect(own).toHaveBeenCalledTimes(1)
    remove()
    storeA.setResolved('t1', true)
    expect(own).toHaveBeenCalledTimes(1)
  })

  it('keeps one comment when two peers change its text at the same time', async () => {
    const { a, b, storeA, storeB } = createStores()
    storeA.createThread(thread('t1'))
    await sync(a, b)
    storeA.updateComment('t1', 'c1', 'from a', 5)
    storeB.updateComment('t1', 'c1', 'from b', 6)
    await sync(a, b)

    expect(storeA.list()[0]!.comments).toHaveLength(1)
    expect(storeA.list()).toEqual(storeB.list())
    expect(['from a', 'from b']).toContain(storeA.list()[0]!.comments[0]!.body)
  })

  it('leaves out an anchor with positions that are not valid', async () => {
    const { a, storeA } = createStores()
    storeA.createThread(thread('good'))
    const map = a.getMap('comments') as YMap<YMap<unknown>>
    for (const [id, from, to] of [
      ['fraction', 0.5, 1.5],
      ['negative', -1, 2],
      ['reversed', 5, 2],
    ] as const) {
      storeA.createThread(thread(id))
      map.get(id)!.set('anchor', { ...thread(id).anchor, from, to })
    }
    expect(storeA.list().map((item) => item.id)).toEqual(['good'])
  })

  it('lists the threads in the order of their time', async () => {
    const { storeA } = createStores()
    storeA.createThread(thread('b', 2))
    storeA.createThread(thread('c', 1))
    storeA.createThread(thread('a', 2))
    expect(storeA.list().map((item) => item.id)).toEqual(['c', 'a', 'b'])
  })

  it('leaves out a value of another client that is not a thread', async () => {
    const { a, storeA } = createStores()
    const map = a.getMap('comments')
    map.set('text', 'not a thread')
    const broken = new YMap<unknown>()
    broken.set('anchor', { type: 'text' })
    map.set('broken', broken)
    storeA.createThread(thread('t1'))
    expect(storeA.list().map((item) => item.id)).toEqual(['t1'])
  })
})

// Two editors with a real `y-prosemirror` binding, the range codec and a
// store in the shared document.

interface Peer {
  editor: Editor
  view: EditorView
  ydoc: Doc
}

async function createPeer(): Promise<Peer> {
  const ydoc = new Doc()
  const store = createYjsCommentStore(ydoc.getMap('comments'))
  let next = 1
  const name = `p${ydoc.clientID}`
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, '')
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        store,
        rangeCodec: yjsRangeCodec(),
        createId: () => `${name}-${next++}`,
        anchorUpdateDelay: 5,
      }))
    })
    .use(commonmark)
    .use(collab)
    .use(comment)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
    store.destroy()
  })
  editor.ctx.get(collabServiceCtx).bindDoc(ydoc).connect()
  return { editor, view: editor.ctx.get(editorViewCtx), ydoc }
}

async function createPeers(markdown: string) {
  const a = await createPeer()
  a.editor.ctx.get(collabServiceCtx).applyTemplate(markdown)
  const b = await createPeer()
  await sync(a.ydoc, b.ydoc)
  return { a, b }
}

const addThread = (peer: Peer, text: string) => {
  const thread = peer.editor.action((ctx) =>
    addCommentThread(ctx, { body: 'note', range: rangeOf(peer.view, text) })
  )
  return thread!.id
}

/// The ranges of the threads of a peer.
const ranges = (peer: Peer) =>
  getCommentThreads(peer.view.state).map(({ range }) => range)

/// Expect the same text for the thread `id` in both editors.
function expectBoth(a: Peer, b: Peer, id: string, text: string | null) {
  expect(texts(a.view)).toEqual({ [id]: text })
  expect(texts(b.view)).toEqual({ [id]: text })
  expect(ranges(a)).toEqual(ranges(b))
}

describe('yjsRangeCodec', () => {
  it('writes the range of a new thread as relative positions', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const [thread] = a.editor.ctx.get(commentConfig.key).store.list()
    expect(thread!.anchor.stable).toEqual({
      from: expect.any(Object),
      last: expect.any(Object),
    })
    expectBoth(a, b, id, 'two')
  })

  it('writes no value while the editor is not connected', async () => {
    const a = await createPeer()
    a.editor.ctx.get(collabServiceCtx).applyTemplate('one two three')
    a.editor.ctx.get(collabServiceCtx).disconnect()
    a.view.dispatch(a.view.state.tr.insertText('one two three', 1))
    addThread(a, 'two')
    const [thread] = a.editor.ctx.get(commentConfig.key).store.list()
    expect(thread!.anchor.stable).toBeUndefined()
    expect(texts(a.view)).toEqual({ [thread!.id]: 'two' })
  })

  it('does not write the anchor of a thread that the user detaches while the editor is not connected', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, 'two')

    // The delete does not go to the shared document.
    a.editor.ctx.get(collabServiceCtx).disconnect()
    const { from, to } = rangeOf(a.view, 'two')
    a.view.dispatch(a.view.state.tr.delete(from, to))
    // More than the delay of a write, also of a write of a guess.
    await new Promise((resolve) => setTimeout(resolve, 40))
    await sync(a.ydoc, b.ydoc)

    expect(b.view.state.doc.textContent).toBe('one two three')
    expect(texts(b.view)).toEqual({ [id]: 'two' })
    const [thread] = b.editor.ctx.get(commentConfig.key).store.list()
    expect(thread!.anchor.from).toBeLessThan(thread!.anchor.to)
  })

  it('writes the anchor of a change from before a disconnect when the editor connects again', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)

    // The split goes to the shared document. The editor disconnects
    // before it writes the new anchor.
    const { from } = rangeOf(a.view, 'two')
    a.view.dispatch(a.view.state.tr.split(from + 1))
    await Promise.resolve()
    const service = a.editor.ctx.get(collabServiceCtx)
    service.disconnect()
    service.connect()
    await new Promise((resolve) => setTimeout(resolve, 40))
    await sync(a.ydoc, b.ydoc)

    expect(texts(a.view)).toEqual({ [id]: 't\nwo' })
    expect(ranges(a)).toEqual(ranges(b))
  })

  it('keeps a range that waits for a write when a peer types before it', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two three')
    await sync(a.ydoc, b.ydoc)

    // The split makes the content of the block again, so the anchor
    // needs a new value. The change of the peer comes before the write.
    const { from } = rangeOf(a.view, 'three')
    a.view.dispatch(a.view.state.tr.split(from))
    await Promise.resolve()
    b.view.dispatch(b.view.state.tr.insertText('zero ', 1))
    await sync(a.ydoc, b.ydoc)
    await new Promise((resolve) => setTimeout(resolve, 40))
    await sync(a.ydoc, b.ydoc)

    expectBoth(a, b, id, 'two \nthree')
  })

  it('reads no range for each peer when a peer deletes the block of a thread', async () => {
    const { a, b } = await createPeers('one\n\ntwo three\n\nfour')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const [thread] = a.editor.ctx.get(commentConfig.key).store.list()
    const stable = thread!.anchor.stable!

    // Yjs removes the content of the deleted block from the memory of
    // peer A, but the undo manager of peer B keeps it.
    const { doc } = b.view.state
    const from = doc.child(0).nodeSize
    b.view.dispatch(b.view.state.tr.delete(from, from + doc.child(1).nodeSize))
    await sync(a.ydoc, b.ydoc)

    expect(a.view.state.doc.childCount).toBe(2)
    for (const peer of [a, b])
      expect(yjsRangeCodec().decode(peer.view.state, stable)).toBeNull()
    expectBoth(a, b, id, null)
  })

  it('keeps text that the peer types at the edges out of the range', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const { from, to } = rangeOf(b.view, 'two')
    b.view.dispatch(b.view.state.tr.insertText('>', to))
    b.view.dispatch(b.view.state.tr.insertText('<', from))
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.textContent).toBe('one <two> three')
    expectBoth(a, b, id, 'two')
  })

  it('keeps text that the peer types in the range', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    b.view.dispatch(
      b.view.state.tr.insertText('X', rangeOf(b.view, 'two').from + 1)
    )
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, 'tXwo')
  })

  it('gives both peers the same range when the peer deletes an edge of it', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    // The last character of the range and the space after it.
    const end = rangeOf(b.view, 'two').to
    b.view.dispatch(b.view.state.tr.delete(end - 1, end + 1))
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.textContent).toBe('one twthree')
    expectBoth(a, b, id, 'tw')

    // The space before the range and its first character.
    const start = rangeOf(b.view, 'tw').from
    b.view.dispatch(b.view.state.tr.delete(start - 1, start + 1))
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.textContent).toBe('onewthree')
    expectBoth(a, b, id, 'w')
  })

  it('detaches the thread for both peers, and attaches it again after an undo', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const { from, to } = rangeOf(b.view, 'two ')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    // `y-prosemirror` writes the delete of `wo t` to the shared document,
    // so the first `t` stays there. Peer B knows the place of the delete,
    // and writes an anchor with an empty range.
    await settle()
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, null)

    undo(b.view.state)
    await settle()
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.textContent).toBe('one two three')
    expectBoth(a, b, id, 'two')
  })

  it('keeps the range when both peers change the document at the same time', async () => {
    const { a, b } = await createPeers('one two three\n\nlast block')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    a.view.dispatch(a.view.state.tr.insertText('A ', 1))
    b.view.dispatch(b.view.state.tr.split(rangeOf(b.view, 'two').from - 1))
    b.view.dispatch(
      b.view.state.tr.insertText('B ', rangeOf(b.view, 'last').from)
    )
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.toString()).toBe(b.view.state.doc.toString())
    // The split made the content of the thread again in the shared
    // document, so the value of the anchor gives no content. Each editor
    // keeps the thread on its text, and peer B writes a new anchor.
    expectBoth(a, b, id, 'two')
    await settle()
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, 'two')
    const codec = yjsRangeCodec()
    const [stored] = a.editor.ctx.get(commentConfig.key).store.list()
    expect(codec.decode(a.view.state, stored!.anchor.stable!)).toEqual(
      ranges(a)[0]
    )
  })

  it('finds a thread of the shared document in an editor that connects later', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    b.view.dispatch(b.view.state.tr.insertText('zero ', 1))
    await sync(a.ydoc, b.ydoc)

    const c = await createPeer()
    await sync(a.ydoc, c.ydoc)
    expect(c.view.state.doc.textContent).toBe('zero one two three')
    expect(texts(c.view)).toEqual({ [id]: 'two' })
    expect(ranges(c)).toEqual(ranges(a))
  })

  it('keeps the content when one update has a thread and a new paragraph', async () => {
    // The observer of the store runs before the binding takes the
    // content. A dispatch at that time makes the binding write the old
    // document of the editor back, which deletes the paragraph.
    const { a, b } = await createPeers('one two three')
    addThread(a, 'two')
    const end = a.view.state.doc.content.size
    a.view.dispatch(
      a.view.state.tr.insert(
        end,
        a.view.state.schema.node('paragraph', null, [
          a.view.state.schema.text('new paragraph'),
        ])
      )
    )
    await sync(a.ydoc, b.ydoc)
    expect(b.view.state.doc.textContent).toBe('one two threenew paragraph')
    await sync(a.ydoc, b.ydoc)
    expect(a.view.state.doc.textContent).toBe('one two threenew paragraph')
    expect(a.view.state.doc.childCount).toBe(2)
  })

  it('keeps a thread attached after a delete, an undo and a change of the store', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const { from, to } = rangeOf(b.view, 'two ')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    await settle()
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, null)

    undo(b.view.state)
    await settle()
    await sync(a.ydoc, b.ydoc)
    a.editor.ctx.get(commentConfig.key).store.addComment(id, {
      id: 'reply',
      author: { id: 'u', name: 'U' },
      body: 'a reply',
      createdAt: 9,
    })
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, 'two')
    // The store has the anchor of the attached thread again.
    const [stored] = a.editor.ctx.get(commentConfig.key).store.list()
    expect(stored!.anchor.quote.exact).toBe('two')
    expect(stored!.anchor.from).toBeLessThan(stored!.anchor.to)
  })

  it('does not give the thread to text that the peer types in the place of its content', async () => {
    const { a, b } = await createPeers('one two three')
    const id = addThread(a, 'two')
    await sync(a.ydoc, b.ydoc)
    const { from, to } = rangeOf(b.view, 'two')
    b.view.dispatch(b.view.state.tr.delete(from, to))
    b.view.dispatch(b.view.state.tr.insertText('foo', from))
    // Peer A changes the document before peer B writes its anchor.
    a.view.dispatch(a.view.state.tr.insertText('A', 1))
    await sync(a.ydoc, b.ydoc)
    expect(b.view.state.doc.textContent).toBe('Aone foo three')
    await settle()
    await sync(a.ydoc, b.ydoc)
    expectBoth(a, b, id, null)
  })

  it('reads a value that is not valid as no value', async () => {
    const { a } = await createPeers('one two three')
    const codec = yjsRangeCodec()
    const { state } = a.view
    expect(codec.decode(state, {})).toBeNull()
    expect(codec.decode(state, { from: 1, last: 2 })).toBeNull()
    expect(
      codec.decode(state, { from: { tname: 'other' }, last: {} })
    ).toBeNull()
    expect(a.ydoc.share.has('other')).toBe(false)
  })
})
