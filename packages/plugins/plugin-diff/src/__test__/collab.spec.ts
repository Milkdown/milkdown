import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorHistoryCtx,
  editorViewCtx,
} from '@milkdown/core'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import { history } from '@milkdown/plugin-history'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, describe, expect, it } from 'vitest'
import { undo, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector } from 'yjs'

import type { DiffConfig } from '..'

import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  diff,
  diffConfig,
  diffPluginKey,
  getPendingChanges,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
} from '..'

// These tests use two real Yjs docs and `y-prosemirror`. The tests in
// `diff-plugin.spec.ts` use a stand-in sync plugin. The sync plugin of
// `y-prosemirror` writes the editor doc to the shared doc at each view
// update, so a remote change that the editor rejects is lost for all
// peers.

const editors: Editor[] = []

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
})

interface Peer {
  editor: Editor
  ydoc: Doc
  /// The reasons that `onReviewInvalidated` got.
  reasons: string[]
}

/// Make an editor with commonmark, collab and diff, bound to `ydoc`. The
/// diff plugin has its default config, apart from `config`.
async function createPeer(
  ydoc: Doc,
  config: Partial<DiffConfig> = {},
  plugins: MilkdownPlugin[] = []
): Promise<Peer> {
  const reasons: string[] = []
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, '')
    ctx.update(diffConfig.key, (prev) => ({
      ...prev,
      ...config,
      onReviewInvalidated: (reason) => reasons.push(reason),
    }))
  })
  editor.use(commonmark).use(plugins).use(collab).use(diff)
  await editor.create()
  editors.push(editor)
  editor.ctx.get(collabServiceCtx).bindDoc(ydoc).connect()
  return { editor, ydoc, reasons }
}

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const textOf = (editor: Editor) => viewOf(editor).state.doc.textContent
const diffStateOf = (editor: Editor) =>
  diffPluginKey.getState(viewOf(editor).state)
const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)

/// The text of the shared fragment of `ydoc`.
const sharedTextOf = (editor: Editor, ydoc: Doc) =>
  yXmlFragmentToProseMirrorRootNode(
    ydoc.getXmlFragment('prosemirror'),
    viewOf(editor).state.schema
  ).textContent

/// Send the updates of each doc to the other doc, with no network.
function sync(a: Peer, b: Peer) {
  applyUpdate(b.ydoc, encodeStateAsUpdate(a.ydoc, encodeStateVector(b.ydoc)))
  applyUpdate(a.ydoc, encodeStateAsUpdate(b.ydoc, encodeStateVector(a.ydoc)))
}

/// Two peers that share `markdown`. Peer A has `config`.
async function createPeers(
  markdown: string,
  config?: Partial<DiffConfig>,
  plugins?: MilkdownPlugin[]
) {
  const a = await createPeer(new Doc(), config, plugins)
  a.editor.ctx.get(collabServiceCtx).applyTemplate(markdown)
  const b = await createPeer(new Doc())
  sync(a, b)
  return { a, b }
}

/// Expect `text` in both editors and in both shared docs.
function expectEverywhere(peers: Peer[], text: string) {
  for (const { editor, ydoc } of peers) {
    expect(textOf(editor)).toBe(text)
    expect(sharedTextOf(editor, ydoc)).toBe(text)
  }
}

/// Type `text` at `pos` in the editor.
function typeAt(editor: Editor, pos: number, text: string) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, pos))
}

/// Dispatch a transaction that only moves the selection.
function moveSelection(editor: Editor, pos: number) {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

/// Press the undo key.
function pressUndo(editor: Editor) {
  const view = viewOf(editor)
  const mac = /Mac/.test(navigator.platform)
  const event = new KeyboardEvent('keydown', {
    key: 'z',
    keyCode: 90,
    ctrlKey: !mac,
    metaKey: mac,
  })
  return view.someProp('handleKeyDown', (handle) => handle(view, event))
}

/// The pending changes of the review: the range of the current doc,
/// the text that the change removes and the text that it adds.
function pendingOf(editor: Editor) {
  const state = diffStateOf(editor)!
  const doc = viewOf(editor).state.doc
  return getPendingChanges(state).map((c) => [
    c.fromA,
    c.toA,
    doc.textBetween(c.fromA, c.toA),
    state.newDoc.textBetween(c.fromB, c.toB),
  ])
}

describe('diff review with y-prosemirror', () => {
  it('with a lock that rejects remote changes, the next view update removes a remote change on all peers', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld', {
      isRemoteTransaction: undefined,
    })
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')
    expect(diffStateOf(a.editor)?.active).toBe(true)

    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)
    // The plugin rejects the remote change, so the editor of A does not
    // show it. The shared doc of A has it.
    expect(textOf(a.editor)).toBe('HelloWorld')
    expect(sharedTextOf(a.editor, a.ydoc)).toBe('Remote HelloWorld')

    // A selection change makes the sync plugin write the editor doc of A
    // to the shared doc.
    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'HelloWorld')
  })

  it('by default, a remote change stays in both docs and both editors', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')

    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)
    expect(textOf(a.editor)).toBe('Remote HelloWorld')
    // The target has the remote change too, so the only pending change
    // is the change of the review, at its new place.
    expect(pendingOf(a.editor)).toEqual([[20, 20, '', ' changed']])

    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'Remote HelloWorld')
    expect(a.reasons).toEqual([])
  })

  it('by default, a local edit is rejected', async () => {
    const { a } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')
    typeAt(a.editor, 1, 'Local ')
    expect(textOf(a.editor)).toBe('HelloWorld')
  })

  it('keeps a remote change on accept all', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')
    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)

    expect(call(a.editor, acceptAllDiffsCmd.key)).toBe(true)
    sync(a, b)
    expectEverywhere([a, b], 'Remote HelloWorld changed')
  })

  it('syncs the accept of one chunk after a remote change to the peer', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')
    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)

    expect(call(a.editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    sync(a, b)
    expectEverywhere([a, b], 'Remote HelloWorld changed')
    expect(diffStateOf(a.editor)).toBeNull()
  })

  it('ends a review when repeated blocks make the remote update ambiguous', async () => {
    const { a, b } = await createPeers('Head\n\nSame\n\nSame\n\nTail')
    call(a.editor, startDiffReviewCmd.key, 'Head\n\nChanged\n\nSame\n\nTail')
    typeAt(b.editor, 1, 'X')
    typeAt(b.editor, viewOf(b.editor).state.doc.content.size - 1, 'Y')
    sync(a, b)
    expectEverywhere([a, b], 'XHeadSameSameTailY')
    expect(diffStateOf(a.editor)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
  })

  it('ends the review on a remote edit in the block of a change', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello there\n\nWorld changed')
    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)
    expect(diffStateOf(a.editor)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'Remote HelloWorld')
  })

  // The rebase does not merge an edit that the remote peer and the review
  // both make. It ends the review as a conflict, also when the two edits
  // are equal.
  it('ends the review as a conflict when a remote change makes the same edit', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello\n\nWorld changed')
    typeAt(b.editor, 13, ' changed')
    sync(a, b)
    expect(diffStateOf(a.editor)).toBeNull()
    expect(a.reasons).toEqual(['conflict'])
    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'HelloWorld changed')
  })

  it('ends the review after a reject and keeps the remote change', async () => {
    const { a, b } = await createPeers('Alpha\n\nBeta\n\nGamma')
    call(a.editor, startDiffReviewCmd.key, 'Alpha\n\nBeta changed\n\nGamma!')
    expect(call(a.editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(a.editor)?.active).toBe(true)

    typeAt(b.editor, 1, 'Remote ')
    sync(a, b)
    expect(diffStateOf(a.editor)).toBeNull()
    expect(a.reasons).toEqual(['rejected-changes'])
    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'Remote AlphaBetaGamma')
  })

  it.each([true, false])(
    'does not undo during a review, and undoes each accept after it (plugin-history: %s)',
    async (withHistory) => {
      const { a, b } = await createPeers(
        'Hello\n\nWorld',
        {},
        withHistory ? history : []
      )
      const undoNow = () => {
        const { state, dispatch } = viewOf(a.editor)
        return a.editor.ctx.get(editorHistoryCtx)!.undo(state, dispatch)
      }
      typeAt(a.editor, 1, 'X')
      call(a.editor, startDiffReviewCmd.key, 'XHello there\n\nWorld changed')
      expect(undoNow()).toBe(true)
      expect(pressUndo(a.editor)).toBe(true)
      expect(sharedTextOf(a.editor, a.ydoc)).toBe('XHelloWorld')

      // The two accepts come one right after the other.
      expect(call(a.editor, acceptDiffChunkCmd.key, 0)).toBe(true)
      expect(undoNow()).toBe(true)
      expect(textOf(a.editor)).toBe('XHello thereWorld')
      expect(call(a.editor, acceptDiffChunkCmd.key, 0)).toBe(true)
      expect(diffStateOf(a.editor)).toBeNull()
      sync(a, b)

      const texts: string[] = []
      while (undoNow()) {
        sync(a, b)
        texts.push(textOf(b.editor))
      }
      expect(texts).toEqual(['XHello thereWorld', 'XHelloWorld', 'HelloWorld'])
    }
  )

  it('blocks undo when the service connects during a review', async () => {
    const a = await createPeer(new Doc(), {}, history)
    const service = a.editor.ctx.get(collabServiceCtx)
    service.applyTemplate('Hello')
    const historyNow = () => a.editor.ctx.get(editorHistoryCtx)!
    typeAt(a.editor, 6, '!')
    service.disconnect()
    typeAt(a.editor, 1, 'A')
    call(a.editor, startDiffReviewCmd.key, 'AHello! more')
    const { dispatch } = viewOf(a.editor)
    expect(historyNow().undo(viewOf(a.editor).state, dispatch)).toBe(true)
    expect(textOf(a.editor)).toBe('AHello!')

    // The shared doc has other content, so the review ends.
    service.connect()
    expect(diffStateOf(a.editor)).toBeNull()
    typeAt(a.editor, 1, 'B')
    expect(historyNow().undo(viewOf(a.editor).state, dispatch)).toBe(true)
    expect(textOf(a.editor)).toBe('Hello!')

    // The history from before the connect came back, with no lock.
    service.disconnect()
    typeAt(a.editor, 1, 'C')
    expect(historyNow().undo(viewOf(a.editor).state, dispatch)).toBe(true)
    expect(textOf(a.editor)).toBe('Hello!')
  })

  it('keeps the lock when the service disconnects during a review', async () => {
    const { a } = await createPeers('Hello\n\nWorld', {}, history)
    typeAt(a.editor, 1, 'X')
    call(a.editor, startDiffReviewCmd.key, 'XHello\n\nWorld changed')
    a.editor.ctx.get(collabServiceCtx).disconnect()
    expect(diffStateOf(a.editor)?.active).toBe(true)
    const { state, dispatch } = viewOf(a.editor)
    expect(a.editor.ctx.get(editorHistoryCtx)!.undo(state, dispatch)).toBe(true)
    expect(textOf(a.editor)).toBe('XHelloWorld')
  })

  // The docs tell the host to use `editorHistoryCtx`. A direct call of the
  // `undo` of `y-prosemirror` changes the shared doc first. The transaction has the origin `history` and not
  // `remote`, so the lock rejects it. The shared doc keeps the undo until
  // the next update of the editor.
  it('known limit: the next local update writes the doc back after a direct Yjs undo', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld')
    call(a.editor, startDiffReviewCmd.key, 'Hello there\n\nWorld changed')
    expect(call(a.editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    sync(a, b)
    expectEverywhere([a, b], 'Hello thereWorld')

    expect(undo(viewOf(a.editor).state)).toBe(true)
    expect(textOf(a.editor)).toBe('Hello thereWorld')
    expect(sharedTextOf(a.editor, a.ydoc)).toBe('HelloWorld')

    moveSelection(a.editor, 2)
    sync(a, b)
    expectEverywhere([a, b], 'Hello thereWorld')
    expect(pendingOf(a.editor)).toEqual([[19, 19, '', ' changed']])
  })

  it('keeps the remaining review when a remote change brings a direct Yjs undo into the editor', async () => {
    const { a, b } = await createPeers('Hello\n\nWorld\n\nTail')
    call(
      a.editor,
      startDiffReviewCmd.key,
      'Hello there\n\nWorld changed\n\nTail'
    )
    expect(call(a.editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    sync(a, b)
    expect(undo(viewOf(a.editor).state)).toBe(true)
    expect(textOf(a.editor)).toBe('Hello thereWorldTail')

    typeAt(b.editor, 25, '!')
    sync(a, b)
    expectEverywhere([a, b], 'HelloWorldTail!')
    expect(a.reasons).toEqual([])
    expect(call(a.editor, acceptAllDiffsCmd.key)).toBe(true)
    sync(a, b)
    expectEverywhere([a, b], 'HelloWorld changedTail!')
  })
})
