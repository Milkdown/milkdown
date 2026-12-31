import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorHistoryCtx,
  editorViewCtx,
  prosePluginsCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import {
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
  diff,
  diffPluginKey,
} from '@milkdown/plugin-diff'
import { history } from '@milkdown/plugin-history'
import { commonmark } from '@milkdown/preset-commonmark'
import { Plugin, TextSelection } from '@milkdown/prose/state'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import type { StartStreamingOptions } from '..'

import {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streaming,
  streamingConfig,
  streamingPluginKey,
} from '..'

// Two editors with a real `y-prosemirror` binding. Each update of one doc
// goes to the other doc at once.

const cleanups: (() => unknown)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

interface Peer {
  editor: Editor
  ydoc: Doc
  /// The reasons that `onInterrupted` got.
  reasons: string[]
}

async function createPeer(
  plugins: MilkdownPlugin[] = [],
  throttleMs = 0
): Promise<Peer> {
  const ydoc = new Doc()
  const reasons: string[] = []
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, '')
    ctx.update(streamingConfig.key, (prev) => ({
      ...prev,
      throttleMs,
      scrollFollow: false,
      onInterrupted: (reason) => reasons.push(reason),
    }))
  })
  editor.use(commonmark).use(plugins).use(collab).use(diff).use(streaming)
  await editor.create()
  const awareness = new Awareness(ydoc)
  cleanups.push(async () => {
    await editor.destroy()
    awareness.destroy()
    ydoc.destroy()
  })
  editor.ctx.get(collabServiceCtx).bindDoc(ydoc).setAwareness(awareness)
  return { editor, ydoc, reasons }
}

/// Two peers that share `markdown`. Peer A runs the stream.
async function createPeers(
  markdown: string,
  ...options: Parameters<typeof createPeer>
) {
  const a = await createPeer(...options)
  const b = await createPeer()
  a.editor.ctx.get(collabServiceCtx).applyTemplate(markdown).connect()
  b.editor.ctx.get(collabServiceCtx).connect()
  const link = (from: Doc, to: Doc) => {
    const send = (update: Uint8Array, origin: unknown) => {
      if (origin !== link) applyUpdate(to, update, link)
    }
    applyUpdate(to, encodeStateAsUpdate(from), link)
    from.on('update', send)
  }
  link(a.ydoc, b.ydoc)
  link(b.ydoc, a.ydoc)
  expectBoth([a, b], blocksOf(a))
  return { a, b }
}

const viewOf = ({ editor }: Peer) => editor.ctx.get(editorViewCtx)
const call = ({ editor }: Peer, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const sessionOf = (peer: Peer) =>
  streamingPluginKey.getState(viewOf(peer).state)

/// The text of each top-level block.
function blocksOf(peer: Peer) {
  const blocks: string[] = []
  viewOf(peer).state.doc.forEach((node) => blocks.push(node.textContent))
  return blocks
}

/// Expect the blocks in both editors, now and after each editor writes its
/// doc to the shared doc again.
function expectBoth(peers: Peer[], blocks: string[]) {
  for (const peer of peers) expect(blocksOf(peer)).toEqual(blocks)
  for (const peer of peers) {
    const view = viewOf(peer)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))
    )
  }
  for (const peer of peers) {
    expect(blocksOf(peer)).toEqual(blocks)
    viewOf(peer).state.doc.check()
  }
}

/// The position of `needle` in the doc, or its end.
function find(peer: Peer, needle: string, end = false) {
  let result = -1
  viewOf(peer).state.doc.descendants((node, pos) => {
    const index = node.text?.indexOf(needle) ?? -1
    if (result < 0 && index >= 0)
      result = pos + index + (end ? needle.length : 0)
  })
  expect(result).toBeGreaterThanOrEqual(0)
  return result
}

function type(peer: Peer, pos: number, text: string) {
  const view = viewOf(peer)
  view.dispatch(view.state.tr.insertText(text, pos))
}

/// Start a stream in peer A that replaces the text `needle`, which can
/// have several blocks.
function startOver(
  peer: Peer,
  needle: string,
  options: StartStreamingOptions = {}
) {
  const view = viewOf(peer)
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(
        view.state.doc,
        find(peer, needle.split('\n\n')[0]!),
        find(peer, needle.split('\n\n').at(-1)!, true)
      )
    )
  )
  expect(
    call(peer, startStreamingCmd.key, { insertAt: 'selection', ...options })
  ).toBe(true)
}

/// Start a stream in peer A at `pos`.
function startAt(peer: Peer, pos: number) {
  expect(call(peer, startStreamingCmd.key, { insertAt: pos })).toBe(true)
}

const start = 'one\n\ntwo old end\n\nthree'

describe('a direct stream with y-prosemirror', () => {
  it('shows the content to the peer while it streams', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    expect(blocksOf(b)).toEqual(['one', 'two new end', 'three'])
    call(a, pushChunkCmd.key, 'er')
    expect(blocksOf(b)).toEqual(['one', 'two newer end', 'three'])
  })

  it('names the origin of its transactions', async () => {
    const { a } = await createPeers(start)
    const origins: unknown[] = []
    const view = viewOf(a)
    view.setProps({
      dispatchTransaction: (tr) => {
        if (tr.docChanged) origins.push(tr.getMeta(transactionOriginMeta))
        view.updateState(view.state.apply(tr))
      },
    })
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    call(a, abortStreamingCmd.key)
    expect(origins).toEqual(['streaming', 'streaming'])
  })

  it.each([
    ['another block before the range', 'one', 'one!', ['one!', '#', 'three']],
    [
      'another block after the range',
      'three',
      'three!',
      ['one', '#', 'three!'],
    ],
  ])('keeps an edit of the peer in %s', async (_, needle, __, expected) => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, needle, true), '!')
    call(a, pushChunkCmd.key, 'er')
    const blocks = (text: string) =>
      expected.map((block) => (block === '#' ? text : block))
    expectBoth([a, b], blocks('two newer end'))
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], blocks('two old end'))
    expect(a.reasons).toEqual([])
  })

  it('keeps edits of the peer in the same block, on both sides and at the edges', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, 'two'), 'A')
    type(b, find(b, 'end', true), 'B')
    type(b, find(b, 'new'), 'C')
    type(b, find(b, 'new', true), 'D')
    call(a, pushChunkCmd.key, 'er')
    expectBoth([a, b], ['one', 'Atwo CnewerD endB', 'three'])
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['one', 'Atwo ColdD endB', 'three'])
  })

  it('keeps edits around a stream of blocks that split a paragraph', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new\n\n# Title\n\ntext')
    const during = blocksOf(a)
    expect(during).toHaveLength(6)
    expect(blocksOf(b)).toEqual(during)
    type(b, find(b, 'two'), 'A')
    type(b, find(b, 'end', true), 'B')
    type(b, find(b, 'one'), 'C')
    type(b, find(b, 'three', true), 'D')
    call(a, pushChunkCmd.key, ' more')
    expectBoth(
      [a, b],
      ['Cone', 'Atwo new', 'Title', 'text more', ' endB', 'threeD']
    )
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['Cone', 'Atwo old endB', 'threeD'])
  })

  it('keeps a new block that the peer adds before and after the range', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    const block = (text: string) =>
      view.state.schema.nodes.paragraph!.create(
        null,
        view.state.schema.text(text)
      )
    view.dispatch(view.state.tr.insert(find(b, 'two') - 1, block('two')))
    view.dispatch(view.state.tr.insert(find(b, 'three') - 1, block('three')))
    call(a, pushChunkCmd.key, 'er')
    const blocks = (text: string) => ['one', 'two', text, 'three', 'three']
    expectBoth([a, b], blocks('two newer end'))
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], blocks('two old end'))
  })

  it('writes over an edit of the peer in the range', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, 'new') + 1, '!')
    expectBoth([a, b], ['one', 'two n!ew end', 'three'])
    call(a, pushChunkCmd.key, 'er')
    expectBoth([a, b], ['one', 'two newer end', 'three'])
    expect(a.reasons).toEqual([])
  })

  it('keeps an edit of the peer in the range on an abort before the first chunk', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    type(b, find(b, 'old') + 1, '!')
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['one', 'two o!ld end', 'three'])
  })

  it('ends when the peer deletes across an edge of the range', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    view.dispatch(view.state.tr.delete(find(b, 'o new'), find(b, 'ew')))
    expect(sessionOf(a)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
    expect(call(a, pushChunkCmd.key, 'er')).toBe(false)
    expect(call(a, endStreamingCmd.key)).toBe(false)
    expectBoth([a, b], ['one', 'twew end', 'three'])

    // The editor is not locked any more.
    type(a, find(a, 'one'), 'X')
    expectBoth([a, b], ['Xone', 'twew end', 'three'])
  })

  it('sends a flush to the peer when a chunk waits during a remote change', async () => {
    vi.useFakeTimers()
    cleanups.push(() => vi.useRealTimers())
    const { a, b } = await createPeers(start, [], 60)
    startOver(a, 'old')
    vi.advanceTimersByTime(40)
    call(a, pushChunkCmd.key, 'new')
    // Date is after the end of the throttle, and its timer did not run yet.
    vi.setSystemTime(Date.now() + 30)
    type(b, find(b, 'one', true), '!')
    vi.advanceTimersByTime(60)
    const blocks = ['one!', 'two new end', 'three']
    for (const peer of [a, b]) expect(blocksOf(peer)).toEqual(blocks)

    type(b, find(b, 'one!', true), '?')
    expect(a.reasons).toEqual([])
    expect(blocksOf(a)).toEqual(['one!?', 'two new end', 'three'])
  })

  it('goes on when one update of the peer changes blocks on both sides', async () => {
    // The stream splits the list. The first edit of the peer then also
    // gives the items after the stream their new labels.
    const markdown = 'head\n\n1. aa\n2. bb\n3. cc\n\ntail'
    const { a, b } = await createPeers(markdown)
    startAt(a, find(a, 'bb', true))
    call(a, pushChunkCmd.key, ' x\n\npara')
    type(b, find(b, 'head'), 'P')
    expect(a.reasons).toEqual([])
    call(a, pushChunkCmd.key, ' more')
    expectBoth([a, b], ['Phead', 'aabb x', 'para more', 'cc', 'tail'])
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['Phead', 'aabbcc', 'tail'])
  })

  it('keeps the place of an edit after a range that joined two blocks', async () => {
    const { a, b } = await createPeers(
      '- li one\n- li two\n\ntail text\n\nlast'
    )
    const view = viewOf(a)
    const [from, to] = [find(a, 'two'), find(a, 'text')]
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    call(a, startStreamingCmd.key, { insertAt: 'selection' })
    call(a, pushChunkCmd.key, 'new ')
    expect(blocksOf(a)).toEqual(['li oneli new text', 'last'])
    type(b, find(b, 'text', true), 'P')
    type(b, find(b, 'text') + 2, 'Q')
    type(b, find(b, 'last'), 'R')
    call(a, pushChunkCmd.key, 'er ')
    expectBoth([a, b], ['li oneli new er teQxtP', 'Rlast'])
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['li oneli two', 'tail teQxtP', 'Rlast'])
  })

  it('keeps an edit next to the range that repeats its content', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, 'new'), 'n')
    call(a, pushChunkCmd.key, 'er')
    expectBoth([a, b], ['one', 'two nnewer end', 'three'])
    call(a, abortStreamingCmd.key)
    expectBoth([a, b], ['one', 'two nold end', 'three'])
  })

  it('tells the host about the end when another plugin dispatches first', async () => {
    const dispatching: MilkdownPlugin = (ctx) => () => {
      const plugin = new Plugin({
        view: () => ({
          update: (view, prev) => {
            if (!view.state.doc.eq(prev.doc))
              view.dispatch(view.state.tr.setMeta('other', true))
          },
        }),
      })
      ctx.update(prosePluginsCtx, (plugins) => [plugin, ...plugins])
    }
    const { a, b } = await createPeers(start, [dispatching])
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    view.dispatch(view.state.tr.delete(find(b, 'o new'), find(b, 'ew')))
    expect(sessionOf(a)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
  })

  it.each([true, false])(
    'is one undo step, also when it is slow, and blocks undo while it runs (collab: %s)',
    async (connected) => {
      vi.useFakeTimers()
      cleanups.push(() => vi.useRealTimers())
      const { a, b } = await createPeers(start, history)
      if (!connected) a.editor.ctx.get(collabServiceCtx).disconnect()
      const run = (name: 'undo' | 'redo') => {
        const { state, dispatch } = viewOf(a)
        return a.editor.ctx.get(editorHistoryCtx)![name](state, dispatch)
      }
      type(a, find(a, 'old'), 'very ')
      startOver(a, 'old')
      for (const chunk of ['new', 'er', '\n\n# Title', ' text']) {
        call(a, pushChunkCmd.key, chunk)
        vi.advanceTimersByTime(700)
        expect(run('undo')).toBe(true)
      }
      const during = ['one', 'two very newer', 'Title text', ' end', 'three']
      expect(blocksOf(a)).toEqual(during)
      if (connected) expect(blocksOf(b)).toEqual(during)
      call(a, endStreamingCmd.key)
      type(a, find(a, 'one'), 'X')

      expect(run('undo')).toBe(true)
      expect(blocksOf(a)).toEqual(during)
      expect(run('undo')).toBe(true)
      expect(blocksOf(a)).toEqual(['one', 'two very old end', 'three'])
      expect(run('undo')).toBe(true)
      expect(blocksOf(a)).toEqual(['one', 'two old end', 'three'])
      expect(run('undo')).toBe(false)
      expect(run('redo')).toBe(true)
      expect(run('redo')).toBe(true)
      expect(blocksOf(a)).toEqual(during)
      if (connected) expect(blocksOf(b)).toEqual(during)
    }
  )

  /// Undo in peer A until nothing is left. The blocks of `shown` after each
  /// undo. A history with a lock always returns `true`, so there is a limit.
  function undoAll(a: Peer, shown = a) {
    const undone: string[][] = []
    const undo = () => {
      const { state, dispatch } = viewOf(a)
      return a.editor.ctx.get(editorHistoryCtx)!.undo(state, dispatch)
    }
    while (undo()) {
      undone.push(blocksOf(shown))
      if (undone.length > 20) throw new Error('The undo does not end')
    }
    return undone
  }

  it('makes an undo step of its own for a stream right after a conflict', async () => {
    const { a, b } = await createPeers(start, history)
    let restarted = false
    a.editor.ctx.get(streamingConfig.key).onInterrupted = () => {
      startOver(a, 'three')
      call(a, pushChunkCmd.key, 'second')
      restarted = true
    }
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    view.dispatch(view.state.tr.delete(find(b, 'o new'), find(b, 'ew')))
    expect(restarted).toBe(true)
    call(a, endStreamingCmd.key)
    expect(blocksOf(a)).toEqual(['one', 'twew end', 'second'])
    expect(undoAll(a)[0]).toEqual(['one', 'twew end', 'three'])
  })

  it('stays one undo step after a disconnect in the stream', async () => {
    vi.useFakeTimers()
    cleanups.push(() => vi.useRealTimers())
    const { a } = await createPeers(start, history)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    a.editor.ctx.get(collabServiceCtx).disconnect()
    for (const chunk of ['er', ' and', ' more']) {
      vi.advanceTimersByTime(700)
      call(a, pushChunkCmd.key, chunk)
    }
    const { state, dispatch } = viewOf(a)
    // The lock is still there.
    expect(a.editor.ctx.get(editorHistoryCtx)!.undo(state, dispatch)).toBe(true)
    expect(blocksOf(a)[1]).toBe('two newer and more end')
    call(a, endStreamingCmd.key)
    // The new history does not have the steps from before the disconnect.
    expect(undoAll(a)).toEqual([['one', 'two new end', 'three']])
  })

  it.each([
    ['end', endStreamingCmd.key, undefined, 'two newer end'],
    ['abort with keep', abortStreamingCmd.key, { keep: true }, 'two newer end'],
    ['abort', abortStreamingCmd.key, undefined, 'two old end'],
  ])(
    'has its last change in its undo step: %s',
    async (_, key, payload, after) => {
      vi.useFakeTimers()
      cleanups.push(() => vi.useRealTimers())
      const { a, b } = await createPeers(start, history, 100)
      startOver(a, 'old')
      vi.advanceTimersByTime(100)
      call(a, pushChunkCmd.key, 'new')
      // This chunk still waits when the stream ends.
      call(a, pushChunkCmd.key, 'er')
      // A reconnect in the stream does not split the step.
      const awareness = new Awareness(a.ydoc)
      cleanups.push(() => awareness.destroy())
      a.editor.ctx.get(collabServiceCtx).setAwareness(awareness)
      call(a, key, payload)
      type(a, find(a, 'one'), 'X')

      expect(undoAll(a, b)).toEqual([
        ['one', after, 'three'],
        ['one', 'two old end', 'three'],
      ])
    }
  )

  it('rejects a local edit', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old')
    call(a, pushChunkCmd.key, 'new')
    type(a, find(a, 'one'), 'X')
    expectBoth([a, b], ['one', 'two new end', 'three'])
  })

  it('streams over the full document', async () => {
    const { a, b } = await createPeers(start)
    call(a, startStreamingCmd.key)
    call(a, pushChunkCmd.key, 'one\n\nnew')
    type(b, find(b, 'one'), 'X')
    call(a, pushChunkCmd.key, 'er')
    call(a, endStreamingCmd.key)
    expect(blocksOf(a)).toEqual(['one', 'newer'])
    expectBoth([a, b], ['one', 'newer'])
  })
})

describe('random edits of the peer during a direct stream', () => {
  const documents = [
    'one\n\ntwo old end\n\nthree',
    '# aa\n\n- bb\n- cc\n  - dd\n\nee ff\n\n> gg\n>\n> hh',
    '1. aa\n2. bb\n3. cc\n\nsame\n\nsame\n\n```\ncode\n```\n\nsame',
  ]
  const chunks = ['x', ' y', '\n\nz', ' w\n\n# T', '\n\n- i', '\n- j', '!']

  it.each([1, 2, 3, 4])(
    'keeps each edit outside the range (seed %i)',
    async (seed) => {
      let state = seed * 7919
      const next = (max: number) => {
        state = (state * 48271) % 2147483647
        return state % max
      }
      for (let round = 0; round < 25; round++) {
        const { a, b } = await createPeers(documents[next(documents.length)]!)
        const view = viewOf(a)
        const before = view.state.doc.textContent
        const size = view.state.doc.content.size
        const point = () =>
          TextSelection.near(view.state.doc.resolve(next(size + 1))).head
        const [from, to] = [point(), point()].sort((x, y) => x - y)
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, from!, to)
          )
        )
        call(a, startStreamingCmd.key, { insertAt: 'selection' })

        let lost = 0
        for (let step = 0; step < 6; step++) {
          call(a, pushChunkCmd.key, chunks[next(chunks.length)]!)
          const { doc } = viewOf(b).state
          const pos = TextSelection.near(
            doc.resolve(next(doc.content.size))
          ).head
          const session = sessionOf(a)!
          // The edits of the peer are characters that no document has.
          const edit = String.fromCharCode(0x4e00 + step)
          if (session.insertPos! < pos && pos < session.insertEndPos!) lost++
          type(b, pos, edit)
          expect(viewOf(a).state.doc.toJSON()).toEqual(
            viewOf(b).state.doc.toJSON()
          )
          if (a.reasons.length) break
        }
        call(a, abortStreamingCmd.key)
        viewOf(a).state.doc.check()
        expect(viewOf(a).state.doc.toJSON()).toEqual(
          viewOf(b).state.doc.toJSON()
        )
        if (a.reasons.length) continue
        const after = view.state.doc.textContent
        expect(after.replace(/[\u4e00-\u4e09]/g, '')).toBe(before)
        expect(after.length - before.length).toBe(6 - lost)
      }
    }
  )
})

describe('a review stream with y-prosemirror', () => {
  const review = { mode: 'review' } as const
  const reviewOf = (peer: Peer) => diffPluginKey.getState(viewOf(peer).state)

  it('shows nothing to the peer until the user accepts', async () => {
    const { a, b } = await createPeers(start)
    let updates = 0
    b.ydoc.on('update', () => updates++)
    startOver(a, 'old', review)
    call(a, pushChunkCmd.key, 'new')
    call(a, pushChunkCmd.key, 'er')
    call(a, endStreamingCmd.key)
    expect(reviewOf(a)?.active).toBe(true)
    expectBoth([a, b], ['one', 'two old end', 'three'])
    expect(updates).toBe(0)

    expect(call(a, acceptAllDiffsCmd.key)).toBe(true)
    expectBoth([a, b], ['one', 'two newer end', 'three'])
  })

  it('gives the original history back after the stream and the review', async () => {
    const { a } = await createPeers(start)
    const historyNow = () => a.editor.ctx.get(editorHistoryCtx)
    const original = historyNow()
    for (const accept of [true, false]) {
      startOver(a, 'e', review)
      const guard = historyNow()
      expect(guard).not.toBe(original)
      for (let i = 0; i < 5; i++) call(a, pushChunkCmd.key, 'x')
      expect(historyNow()).toBe(guard)
      call(a, endStreamingCmd.key)
      expect(historyNow()).toBe(guard)
      call(a, accept ? acceptAllDiffsCmd.key : clearDiffReviewCmd.key)
      expect(historyNow()).toBe(original)
    }
  })

  it('keeps edits of the peer in other blocks while it streams', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old', review)
    type(b, find(b, 'one'), 'X')
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, 'three', true), 'Y')
    type(b, find(b, 'one', true), 'Z')
    call(a, pushChunkCmd.key, 'er\n\n# Title')
    call(a, endStreamingCmd.key)
    expectBoth([a, b], ['XoneZ', 'two old end', 'threeY'])
    expect(call(a, acceptAllDiffsCmd.key)).toBe(true)
    expectBoth([a, b], ['XoneZ', 'two newer', 'Title', ' end', 'threeY'])
    expect(a.reasons).toEqual([])
  })

  it('keeps peer changes on both sides of the selection in one sync', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old', review)
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    let updates = 0
    b.ydoc.on('update', () => updates++)
    view.dispatch(
      view.state.tr
        .insertText('Y', find(b, 'three', true))
        .insertText('X', find(b, 'one'))
    )
    expect(updates).toBe(1)
    expectBoth([a, b], ['Xone', 'two old end', 'threeY'])
    expect(a.reasons).toEqual([])
    expect(sessionOf(a)).not.toBeNull()
    expect(call(a, pushChunkCmd.key, 'er')).toBe(true)
    call(a, endStreamingCmd.key)
    expect(call(a, acceptAllDiffsCmd.key)).toBe(true)
    expectBoth([a, b], ['Xone', 'two newer end', 'threeY'])
  })

  it('ends a review when the peer changes the review block too', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old', review)
    call(a, pushChunkCmd.key, 'new')
    const view = viewOf(b)
    view.dispatch(
      view.state.tr
        .insertText('Y', find(b, 'three', true))
        .insertText('!', find(b, 'old', true))
        .insertText('X', find(b, 'one'))
    )
    expectBoth([a, b], ['Xone', 'two old! end', 'threeY'])
    expect(a.reasons).toEqual(['conflict'])
    expect(sessionOf(a)).toBeNull()
    expect(reviewOf(a)).toBeNull()
  })

  it('keeps edits of the peer on an abort', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old', review)
    call(a, pushChunkCmd.key, 'new')
    type(b, find(b, 'one'), 'X')
    call(a, abortStreamingCmd.key)
    expect(reviewOf(a)).toBeNull()
    expectBoth([a, b], ['Xone', 'two old end', 'three'])
  })

  it.each(['old', 'end'])(
    'ends the review and the stream when the peer edits "%s" in the block of the change',
    async (needle) => {
      const { a, b } = await createPeers(start)
      startOver(a, 'old', review)
      call(a, pushChunkCmd.key, 'new')
      type(b, find(b, needle) + 1, '!')
      expect(reviewOf(a)).toBeNull()
      expect(sessionOf(a)).toBeNull()
      expect(a.reasons).toEqual(['conflict'])
      expect(call(a, pushChunkCmd.key, 'er')).toBe(false)
      const text = 'two old end'
      const at = text.indexOf(needle) + 1
      expectBoth(
        [a, b],
        ['one', `${text.slice(0, at)}!${text.slice(at)}`, 'three']
      )
    }
  )

  it('ends the review when the peer edits a block that the content keeps', async () => {
    // The content is not complete. An accept would delete `three`.
    const { a, b } = await createPeers('one\n\ntwo bad\n\nthree')
    startOver(a, 'one\n\ntwo bad\n\nthree', review)
    call(a, pushChunkCmd.key, 'one\n\ntwo good')
    expect(reviewOf(a)?.active).toBe(true)
    type(b, find(b, 'one', true) - 1, '!')
    expect(sessionOf(a)).toBeNull()
    expect(reviewOf(a)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
    expectBoth([a, b], ['on!e', 'two bad', 'three'])
    type(a, find(a, 'three'), 'X')
    expectBoth([a, b], ['on!e', 'two bad', 'Xthree'])
  })

  it('ends a stream over the full document when the peer edits it', async () => {
    const { a, b } = await createPeers('one\n\ntwo')
    call(a, startStreamingCmd.key, review)
    call(a, pushChunkCmd.key, 'one\n\nnew')
    type(b, find(b, 'two', true), ' by B')
    expect(sessionOf(a)).toBeNull()
    expect(reviewOf(a)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
    expectBoth([a, b], ['one', 'two by B'])
  })

  it('ends when the peer edits the range before the first chunk', async () => {
    const { a, b } = await createPeers(start)
    startOver(a, 'old', review)
    type(b, find(b, 'old') + 1, '!')
    expect(sessionOf(a)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
  })
})
