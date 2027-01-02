import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import {
  addCommentThread,
  comment,
  commentConfig,
  getCommentThreads,
} from '@milkdown/plugin-comment'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it, onTestFinished } from 'vitest'
import { undo } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector } from 'yjs'

import type { YjsCommentStore } from '../comment'

import { collab, collabServiceCtx } from '..'
import { createYjsCommentStore, yjsRangeCodec } from '../comment'

// Random edits of two and three peers, with the range codec and the
// store for Yjs. After all updates are delivered, each peer must have
// the same document, the same threads in its store, and the same range
// for each thread.
//
// The peers are editors with a real `y-prosemirror` binding. The test
// sends the updates by hand, so it controls the order and the time.

interface Peer {
  name: string
  editor: Editor
  view: EditorView
  ydoc: Doc
  store: YjsCommentStore
}

/// A random number generator with a seed (mulberry32).
function random(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    /// An integer from 0 to `max - 1`.
    int: (max: number) => Math.floor(next() * max),
    pick: <T>(items: readonly T[]): T =>
      items[Math.floor(next() * items.length)]!,
    chance: (p: number) => next() < p,
  }
}

type Random = ReturnType<typeof random>

/// `plugin: false` leaves the comment plugin out, and keeps its
/// configuration and its store. The changes of the document are then the
/// same, so the run tells if the plugin is the cause of a difference.
async function createPeer(
  name: string,
  clientID: number,
  plugin = true
): Promise<Peer> {
  const ydoc = new Doc()
  // Yjs orders changes at the same place by the ID of the client. A
  // fixed ID makes a run with a seed the same each time.
  ydoc.clientID = clientID
  const store = createYjsCommentStore(ydoc.getMap('comments'))
  let next = 1
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, '')
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        store,
        rangeCodec: yjsRangeCodec(),
        createId: () => `${name}-${next++}`,
        anchorUpdateDelay: 1,
      }))
    })
    .use(commonmark)
    .use(collab)
    .use(plugin ? comment : comment[0]!)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
    store.destroy()
  })
  editor.ctx.get(collabServiceCtx).bindDoc(ydoc).connect()
  return { name, editor, view: editor.ctx.get(editorViewCtx), ydoc, store }
}

/// Let the microtasks of the editors run. A provider gives an update to
/// an editor in a later task than a change of the user.
const microtasks = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}

/// Let the timers of the editors run, so that they write their anchors:
/// after 1 ms, and after 4 ms for a guess.
const timers = () => new Promise((resolve) => setTimeout(resolve, 6))

/// Send the updates of `from` that `to` does not have.
async function deliver(from: Peer, to: Peer) {
  await microtasks()
  applyUpdate(
    to.ydoc,
    encodeStateAsUpdate(from.ydoc, encodeStateVector(to.ydoc))
  )
  await microtasks()
}

/// Send all updates between all peers, in the order of the list.
async function syncAll(peers: readonly Peer[]) {
  for (const from of peers)
    for (const to of peers) if (from !== to) await deliver(from, to)
}

/// The positions in the text of the document: each position where a
/// user can put a cursor in a text block.
function textPositions(view: EditorView): number[] {
  const positions: number[] = []
  view.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    for (let i = 0; i <= node.content.size; i++) positions.push(pos + 1 + i)
    return false
  })
  return positions
}

const words = ['a', 'to', 'the', 'two', 'tree', 'other', ' ', ' ', 'x']

/// One random change of the user of `peer`.
function act(peer: Peer, rng: Random, withUndo: boolean) {
  const { view, store } = peer
  const { state } = view
  const positions = textPositions(view)
  const pos = rng.pick(positions)
  const kind = rng.int(withUndo ? 12 : 10)

  if (kind < 4) {
    view.dispatch(state.tr.insertText(rng.pick(words), pos))
  } else if (kind < 7) {
    // A delete in one text block, also across the edges of a range.
    const $pos = state.doc.resolve(pos)
    const end = Math.min($pos.end(), pos + 1 + rng.int(6))
    if (end > pos) view.dispatch(state.tr.delete(pos, end))
  } else if (kind === 7) {
    view.dispatch(state.tr.split(pos))
  } else if (kind === 8) {
    // Join two blocks, when the document has more than one.
    const { doc } = state
    if (doc.childCount < 2) return
    const index = 1 + rng.int(doc.childCount - 1)
    let boundary = 0
    for (let i = 0; i < index; i++) boundary += doc.child(i).nodeSize
    view.dispatch(state.tr.join(boundary))
  } else if (kind === 9) {
    const [thread] = store.list()
    if (!thread) return
    store.addComment(thread.id, {
      id: `${peer.name}-reply-${rng.int(1e9)}`,
      author: { id: peer.name, name: peer.name },
      body: 'reply',
      createdAt: 1,
    })
  } else {
    undo(view.state)
  }
}

/// Add a thread of `peer` on a random range in one text block.
function addThread(peer: Peer, rng: Random) {
  const { view } = peer
  for (let tries = 0; tries < 20; tries++) {
    const from = rng.pick(textPositions(view))
    const $from = view.state.doc.resolve(from)
    const to = Math.min($from.end(), from + 2 + rng.int(8))
    if (to <= from) continue
    const thread = peer.editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: { from, to } })
    )
    if (thread) return
  }
}

/// What a peer shows for each thread: the text of its range, or `null`.
function shown(peer: Peer) {
  const { state } = peer.view
  return Object.fromEntries(
    getCommentThreads(state).map(({ thread, range }) => [
      thread.id,
      range && {
        ...range,
        text: state.doc.textBetween(range.from, range.to, '\n', '\uFFFC'),
      },
    ])
  )
}

const content = `one two three four five six

the cat saw the dog and the other dog

alpha beta gamma delta`

interface Mode {
  peers: number
  /// Each peer makes some changes before the peers get the updates.
  concurrent: boolean
  undo: boolean
}

async function run(seed: number, mode: Mode, plugin = true) {
  const rng = random(seed)
  const peers: Peer[] = []
  for (let i = 0; i < mode.peers; i++)
    peers.push(await createPeer(`p${i}`, seed * 10 + i + 1, plugin))
  peers[0]!.editor.ctx.get(collabServiceCtx).applyTemplate(content)
  await syncAll(peers)
  for (let i = 0; i < 3; i++) addThread(rng.pick(peers), rng)
  await syncAll(peers)

  for (let round = 0; round < 12; round++) {
    if (mode.concurrent) {
      for (const peer of peers) {
        const count = 1 + rng.int(3)
        for (let i = 0; i < count; i++) {
          act(peer, rng, mode.undo)
          // A user is slower than the microtasks of the editor.
          await microtasks()
        }
      }
      // Some updates come late, and the time of a write is not fixed.
      if (rng.chance(0.5)) await timers()
      for (let i = 0; i < peers.length * 2; i++) {
        const from = rng.pick(peers)
        const to = rng.pick(peers)
        if (from !== to) await deliver(from, to)
      }
    } else {
      act(rng.pick(peers), rng, mode.undo)
      await microtasks()
      if (rng.chance(0.5)) await timers()
      await syncAll(peers)
    }
  }

  // Deliver all updates until no editor writes.
  let stable = 0
  for (let i = 0; i < 40 && stable < 3; i++) {
    const before = peers.map((peer) => encodeStateVector(peer.ydoc).join())
    await syncAll(peers)
    await timers()
    await syncAll(peers)
    const after = peers.map((peer) => encodeStateVector(peer.ydoc).join())
    stable = before.join('|') === after.join('|') ? stable + 1 : 0
  }
  return {
    stable: stable >= 3,
    docs: peers.map((peer) => peer.view.state.doc.toString()),
    stores: peers.map((peer) => JSON.stringify(peer.store.list())),
    shown: peers.map((peer) => JSON.stringify(shown(peer))),
  }
}

const modes: [string, Mode][] = [
  ['two peers, in turn', { peers: 2, concurrent: false, undo: false }],
  ['two peers, at the same time', { peers: 2, concurrent: true, undo: false }],
  [
    'two peers, at the same time, with undo',
    { peers: 2, concurrent: true, undo: true },
  ],
  [
    'three peers, at the same time, with undo',
    { peers: 3, concurrent: true, undo: true },
  ],
]

// The number of seeds for each mode. Set `COMMENT_RANDOM_SEEDS` to run
// more, for example 250. Set `COMMENT_RANDOM_FROM` to the first seed,
// for example with one seed to run that seed again.
const { env } = (
  globalThis as { process?: { env: Record<string, string | undefined> } }
).process ?? { env: {} }
const seeds = Number(env.COMMENT_RANDOM_SEEDS ?? 25)
const first = Number(env.COMMENT_RANDOM_FROM ?? 1)

describe.each(modes)('random edits: %s', (_name, mode) => {
  it(`gives each peer the same ranges (${seeds} seeds)`, async () => {
    const failed: string[] = []
    for (let seed = first; seed < first + seeds; seed++) {
      const result = await run(seed, mode)
      const same = (values: string[]) =>
        values.every((value) => value === values[0])
      if (!result.stable) failed.push(`seed ${seed}: the peers do not stop`)
      else if (!same(result.docs)) {
        // An undo of `y-prosemirror` at the same time as a change of a
        // peer can give the two editors different documents. The ranges
        // of such a run say nothing. The run is a failure only when the
        // documents are the same without the comment plugin.
        const control = await run(seed, mode, false)
        if (same(control.docs)) failed.push(`seed ${seed}: documents`)
      } else if (!same(result.stores)) failed.push(`seed ${seed}: stores`)
      else if (!same(result.shown))
        failed.push(`seed ${seed}: ranges ${result.shown.join(' | ')}`)
    }
    expect(failed).toEqual([])
  }, 120_000)
})
