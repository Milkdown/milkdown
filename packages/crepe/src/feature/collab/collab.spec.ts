import { editorHistoryCtx, editorViewCtx } from '@milkdown/kit/core'
import { collabServiceCtx } from '@milkdown/kit/plugin/collab'
import { createYjsCommentStore } from '@milkdown/kit/plugin/collab-comment'
import {
  addCommentThread,
  commentConfig,
  getCommentThreads,
} from '@milkdown/kit/plugin/comment'
import { diffPluginKey, acceptAllDiffsCmd } from '@milkdown/kit/plugin/diff'
import { undoCommand } from '@milkdown/kit/plugin/history'
import {
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
} from '@milkdown/kit/plugin/streaming'
import { callCommand } from '@milkdown/kit/utils'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from 'y-protocols/awareness'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import type { AIFeatureConfig } from '../ai'
import type { CollabFeatureConfig } from './index'

import { Crepe, type CrepeConfig } from '../../core'
import { runAICmd } from '../ai'
import { CrepeFeature } from '../index'
import { collab } from './index'

interface Peer {
  crepe: Crepe
  doc: Doc
  awareness: Awareness
}

/// Send each update of `from` to `to`, also of the awareness.
function link(from: Peer, to: Peer) {
  applyUpdate(to.doc, encodeStateAsUpdate(from.doc), 'remote')
  from.doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') applyUpdate(to.doc, update, 'remote')
  })
  const send = (clients: number[]) =>
    applyAwarenessUpdate(
      to.awareness,
      encodeAwarenessUpdate(from.awareness, clients),
      'remote'
    )
  send([from.awareness.clientID])
  from.awareness.on(
    'update',
    (
      change: Record<'added' | 'updated' | 'removed', number[]>,
      origin: unknown
    ) => {
      if (origin !== 'remote')
        send([...change.added, ...change.updated, ...change.removed])
    }
  )
}

function makePeer(
  name: string,
  config: CrepeConfig = {},
  collabConfig: Partial<CollabFeatureConfig> = {}
): Peer {
  const doc = new Doc()
  const awareness = new Awareness(doc)
  const crepe = new Crepe({
    root: document.body.appendChild(document.createElement('div')),
    ...config,
  })
  crepe.addFeature(collab, {
    fragment: doc.getXmlFragment('prosemirror'),
    awareness,
    user: { name, color: '#5e81ac' },
    ...collabConfig,
  })
  onTestFinished(async () => {
    await crepe.destroy()
    awareness.destroy()
    doc.destroy()
    document.body.replaceChildren()
  })
  return { crepe, doc, awareness }
}

const serviceOf = ({ crepe }: Peer) => crepe.editor.ctx.get(collabServiceCtx)
const viewOf = ({ crepe }: Peer) => crepe.editor.ctx.get(editorViewCtx)

async function createPeers(
  markdown: string,
  aiConfig: Partial<AIFeatureConfig> = {}
) {
  const config: CrepeConfig = {
    features: { [CrepeFeature.AI]: true },
    featureConfigs: {
      [CrepeFeature.AI]: { streaming: { throttleMs: 0 }, ...aiConfig },
    },
  }
  const a = makePeer('Alice', config)
  const b = makePeer('Bob', config)
  await a.crepe.create()
  await b.crepe.create()
  serviceOf(a).applyTemplate(markdown)
  link(a, b)
  link(b, a)
  return { a, b }
}

function type(peer: Peer, text: string, pos = 1) {
  const view = viewOf(peer)
  view.dispatch(view.state.tr.insertText(text, pos))
}

test('connects in create, and the shared document takes the place of the default value', async () => {
  const a = makePeer('Alice', { defaultValue: 'default' })
  await a.crepe.create()
  expect(a.crepe.getMarkdown()).toBe('')
  serviceOf(a).applyTemplate('# Shared')
  expect(a.crepe.getMarkdown()).toBe('# Shared\n')
  expect(a.awareness.getLocalState()).toMatchObject({
    user: { name: 'Alice', color: '#5e81ac' },
  })
})

test('undoes only the changes of this editor', async () => {
  const { a, b } = await createPeers('Hello')
  type(a, 'A')
  type(b, 'B')
  expect(b.crepe.getMarkdown()).toBe('BAHello\n')
  expect(a.crepe.editor.action(callCommand(undoCommand.key))).toBe(true)
  expect(a.crepe.getMarkdown()).toBe('BHello\n')
  expect(b.crepe.getMarkdown()).toBe('BHello\n')
})

test('rejects create when the editor does not know the content', async () => {
  const a = makePeer('Alice')
  await a.crepe.create()
  serviceOf(a).applyTemplate('$x$')
  const b = makePeer('Bob', { features: { [CrepeFeature.Latex]: false } })
  applyUpdate(b.doc, encodeStateAsUpdate(a.doc))
  await expect(b.crepe.create()).rejects.toMatchObject({
    code: 'collabSchemaMismatch',
  })
  expect(a.crepe.getMarkdown()).toBe('$x$\n')
})

test('needs a fragment', () => {
  expect(() => new Crepe().addFeature(collab)).toThrow('needs a fragment')
})

test('shows the cursor and the selection of a peer', async () => {
  const { a, b } = await createPeers('Hello')
  vi.spyOn(viewOf(a), 'hasFocus').mockReturnValue(true)
  const { state, dispatch } = viewOf(a)
  const { TextSelection } = await import('@milkdown/kit/prose/state')
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, 2, 4)))
  const { dom } = viewOf(b)
  await vi.waitFor(() =>
    expect(dom.querySelector('.milkdown-collab-label')?.textContent).toBe(
      'Alice'
    )
  )
  const selection = dom.querySelector<HTMLElement>(
    '.milkdown-collab-selection'
  )!
  expect(selection.textContent).toBe('el')
  expect(selection.style.getPropertyValue('--milkdown-collab-color')).toBe(
    '#5e81ac'
  )
  expect(viewOf(a).dom.querySelector('.milkdown-collab-cursor')).toBeNull()
})

test('does not put a style of a peer in the editor', async () => {
  const { a, b } = await createPeers('Hello')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(viewOf(a), 'hasFocus').mockReturnValue(true)
  a.awareness.setLocalStateField('user', {
    name: { bad: true },
    color: 'red; position: fixed',
  })
  viewOf(a).dispatch(viewOf(a).state.tr)
  await vi.waitFor(() =>
    expect(
      viewOf(b)
        .dom.querySelector('.milkdown-collab-cursor')
        ?.getAttribute('style')
    ).toBe('--milkdown-collab-color: #ffa500')
  )
})

test('removes the mark of a stream after a disconnect, and follows the name', async () => {
  const { a, b } = await createPeers('one two')
  const label = () =>
    viewOf(b).dom.querySelector('.milkdown-collab-activity-label')
  a.crepe.editor.action(callCommand(startStreamingCmd.key, { insertAt: 4 }))
  a.crepe.editor.action(callCommand(pushChunkCmd.key, ' new'))
  await vi.waitFor(() => expect(label()?.textContent).toContain('Alice'))
  a.awareness.setLocalStateField('user', { name: 'Carol', color: '#112233' })
  await vi.waitFor(() => expect(label()?.textContent).toContain('Carol'))
  serviceOf(b).disconnect()
  expect(label()).toBeNull()
})

test('shows a paused stream again after the plugins change', async () => {
  const { a, b } = await createPeers('one two')
  const label = () =>
    viewOf(b).dom.querySelector('.milkdown-collab-activity-label')
  a.crepe.editor.action(callCommand(startStreamingCmd.key, { insertAt: 4 }))
  a.crepe.editor.action(callCommand(pushChunkCmd.key, ' new'))
  await vi.waitFor(() => expect(label()).not.toBeNull())
  const view = viewOf(a)
  const { activity } = a.awareness.getLocalState()!
  view.updateState(view.state.reconfigure({ plugins: [...view.state.plugins] }))
  // The old view removed it.
  expect(a.awareness.getLocalState()!.activity).toBeNull()
  await vi.waitFor(() =>
    expect(a.awareness.getLocalState()!.activity).toEqual(activity)
  )
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(label()?.textContent).toContain('Alice')
})

test('moves the range of a stream to another awareness', async () => {
  const { a } = await createPeers('one two')
  const activityOf = (awareness: Awareness) =>
    awareness.getLocalState()!.activity
  a.crepe.editor.action(callCommand(startStreamingCmd.key, { insertAt: 4 }))
  a.crepe.editor.action(callCommand(pushChunkCmd.key, ' new'))
  await vi.waitFor(() => expect(activityOf(a.awareness)).toBeTruthy())
  const activity = activityOf(a.awareness)
  const next = new Awareness(a.doc)
  onTestFinished(() => next.destroy())
  serviceOf(a).setAwareness(next)
  expect(activityOf(a.awareness)).toBeNull()
  await vi.waitFor(() => expect(activityOf(next)).toEqual(activity))
  a.crepe.editor.action(callCommand(endStreamingCmd.key))
  await vi.waitFor(() => expect(activityOf(next)).toBeNull())
})

test('does not show a stream after the plugin is removed', async () => {
  const { a } = await createPeers('one two')
  a.crepe.editor.action(callCommand(startStreamingCmd.key, { insertAt: 4 }))
  a.crepe.editor.action(callCommand(pushChunkCmd.key, ' new'))
  const view = viewOf(a)
  const plugins = view.state.plugins.filter(
    (plugin) =>
      !(
        'key' in plugin &&
        String(plugin.key).startsWith('CREPE_COLLAB_ACTIVITY')
      )
  )
  expect(plugins).toHaveLength(view.state.plugins.length - 1)
  view.updateState(view.state.reconfigure({ plugins }))
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(a.awareness.getLocalState()!.activity ?? null).toBeNull()
})

test('ignores a stream of a peer with a wrong position', async () => {
  const { a, b } = await createPeers('one two')
  const labels = () =>
    viewOf(b).dom.querySelectorAll('.milkdown-collab-activity-label').length
  const show = (position: unknown) =>
    a.awareness.setLocalStateField('activity', {
      type: 'streaming',
      anchor: position,
      head: position,
    })
  show({ tname: 'prosemirror' })
  await vi.waitFor(() => expect(labels()).toBe(1))
  show({ tname: 'other' })
  await vi.waitFor(() => expect(labels()).toBe(0))
  expect(b.doc.share.has('other')).toBe(false)
})

test('shows a direct stream to the peer until it ends', async () => {
  const { a, b } = await createPeers('one two')
  const marked = () =>
    Array.from(
      viewOf(b).dom.querySelectorAll('.milkdown-collab-activity'),
      (node) => node.textContent
    ).join('')
  const label = () =>
    viewOf(b).dom.querySelector('.milkdown-collab-activity-label')

  a.crepe.editor.action(callCommand(startStreamingCmd.key, { insertAt: 4 }))
  a.crepe.editor.action(callCommand(pushChunkCmd.key, ' new'))
  await vi.waitFor(() => expect(marked()).toBe(' new'))
  expect(label()?.textContent).toContain('Alice')
  type(b, 'B')
  a.crepe.editor.action(callCommand(pushChunkCmd.key, 'er'))
  await vi.waitFor(() => expect(marked()).toBe(' newer'))
  expect(
    viewOf(a).dom.querySelector('.milkdown-collab-activity-label')
  ).toBeNull()

  a.crepe.editor.action(callCommand(endStreamingCmd.key))
  await vi.waitFor(() => expect(label()).toBeNull())
  expect(a.awareness.getLocalState()!.activity).toBeNull()
  expect(b.crepe.getMarkdown()).toBe('Bone newer two\n')
})

test('runAICmd shows nothing to the peer before the user accepts', async () => {
  let release = () => {}
  const { a, b } = await createPeers('one\n\ntwo', {
    provider: async function* () {
      yield 'AI '
      await new Promise<void>((resolve) => (release = resolve))
      yield 'text '
    },
  })
  const view = viewOf(a)
  const { TextSelection } = await import('@milkdown/kit/prose/state')
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 6))
  )
  a.crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
  const reviewOf = () => diffPluginKey.getState(view.state)
  await vi.waitFor(() => expect(reviewOf()?.active).toBe(true))
  expect(b.crepe.getMarkdown()).toBe('one\n\ntwo\n')
  type(b, 'Bob ')
  expect(a.awareness.getLocalState()!.activity).toBeUndefined()

  release()
  await vi.waitFor(() =>
    expect(reviewOf()?.newDoc.textContent).toBe('Bob oneAI text two')
  )
  await vi.waitFor(() =>
    expect(a.crepe.editor.action(callCommand(acceptAllDiffsCmd.key))).toBe(true)
  )
  await vi.waitFor(() => expect(reviewOf()).toBeNull())
  for (const { crepe } of [a, b])
    expect(crepe.getMarkdown()).toBe('Bob one\n\nAI text two\n')

  // The accept is one undo step of Alice.
  a.crepe.editor.action((ctx) =>
    ctx.get(editorHistoryCtx)!.undo(view.state, view.dispatch)
  )
  expect(b.crepe.getMarkdown()).toBe('Bob one\n\ntwo\n')
})

test('with the comment feature, both peers have the same range for a thread', async () => {
  const peer = (name: string) => {
    const made = makePeer(name, {
      features: { [CrepeFeature.Comment]: true },
    })
    // The threads are in the shared document.
    const store = createYjsCommentStore(made.doc.getMap('comments'))
    onTestFinished(() => store.destroy())
    made.crepe.editor.config((ctx) => {
      ctx.update(commentConfig.key, (prev) => ({ ...prev, store }))
    })
    return made
  }
  const a = peer('Alice')
  const b = peer('Bob')
  await a.crepe.create()
  await b.crepe.create()
  serviceOf(a).applyTemplate('one two three')
  link(a, b)
  link(b, a)

  const thread = a.crepe.editor.action((ctx) =>
    addCommentThread(ctx, { body: 'note', range: { from: 5, to: 8 } })
  )
  expect(thread?.anchor.stable).toBeDefined()

  // The store calls its listeners in a microtask for a change of a peer.
  await Promise.resolve()
  type(b, 'zero ')
  type(b, '!', 13)
  const rangeOf = (of: Peer) => getCommentThreads(viewOf(of).state)[0]?.range
  expect(viewOf(a).state.doc.textContent).toBe('zero one two! three')
  expect(rangeOf(a)).toEqual({ from: 10, to: 13 })
  expect(rangeOf(b)).toEqual({ from: 10, to: 13 })
})
