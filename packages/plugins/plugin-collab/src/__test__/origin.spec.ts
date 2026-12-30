import type { Editor } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Transaction } from '@milkdown/prose/state'

import {
  historyOrigin,
  leadingProsePluginsCtx,
  prosePluginsCtx,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { expect, it, onTestFinished, vi } from 'vitest'
import { redo, undo, ySyncPluginKey } from 'y-prosemirror'
import { Doc, snapshot } from 'yjs'

import { CollabOriginPluginKey } from '..'
import {
  createAwareness,
  createEditor,
  serviceOf,
  syncDocs,
  textOf,
  viewOf,
} from './test-utils'

type Hook = 'filter' | 'apply' | 'append'

/// The origin of a transaction that a plugin hook got. An appended
/// transaction counts for the first transaction of its chain.
interface Seen {
  hook: Hook
  origin: unknown
}

/// Make two editors that share a document. The first one has a plugin that
/// records the origin of each transaction that changes the document, and
/// another plugin that appends a change for the text `now`. ProseMirror
/// does not call the filter of the plugin that appends, so the two are
/// apart.
async function createPeers() {
  const seen: Seen[] = []
  const record = (hook: Hook, tr: Transaction) => {
    if (!tr.docChanged) return
    const root = (tr.getMeta('appendedTransaction') as Transaction) ?? tr
    seen.push({ hook, origin: root.getMeta(transactionOriginMeta) })
  }
  const recorder = new Plugin({
    key: new PluginKey('RECORDER'),
    filterTransaction: (tr) => {
      record('filter', tr)
      return true
    },
    state: {
      init: () => null,
      apply: (tr) => {
        record('apply', tr)
        return null
      },
    },
    appendTransaction: (trs) => {
      trs.forEach((tr) => record('append', tr))
      return null
    },
  })
  const appender = new Plugin({
    key: new PluginKey('APPENDER'),
    appendTransaction: (_trs, _old, state) => {
      const { textContent, content } = state.doc
      if (!textContent.endsWith('now')) return null
      return state.tr.insertText('!', content.size - 1)
    },
  })
  const recording: MilkdownPlugin = (ctx) => () => {
    ctx.update(prosePluginsCtx, (plugins) => plugins.concat(recorder, appender))
  }

  const make = async (doc: Doc, plugins: MilkdownPlugin[]) => {
    const editor = await createEditor('', plugins)
    onTestFinished(async () => {
      await editor.destroy()
      doc.destroy()
    })
    serviceOf(editor).bindDoc(doc)
    return editor
  }
  const [docA, docB] = [new Doc(), new Doc()]
  const a = await make(docA, [recording])
  const b = await make(docB, [])
  serviceOf(b).applyTemplate('Hello').connect()
  onTestFinished(syncDocs(docA, docB))
  return { a, b, docA, seen }
}

function typeAtEnd(editor: Editor, text: string) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, view.state.doc.content.size - 1))
}

const allHooks = (origin: unknown) =>
  (['filter', 'apply', 'append'] as const).map((hook) => ({ hook, origin }))

it('names the content that connect puts in the editor as remote', async () => {
  const { a, seen } = await createPeers()
  serviceOf(a).connect()
  expect(textOf(a)).toBe('Hello')
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.every(({ origin }) => origin === remoteOrigin)).toBe(true)
})

it('names a change of a peer as remote in each plugin hook', async () => {
  const { a, b, seen } = await createPeers()
  serviceOf(a).connect()
  seen.length = 0
  typeAtEnd(b, ' you')
  expect(textOf(a)).toBe('Hello you')
  expect(seen).toEqual(allHooks(remoteOrigin))
})

it('gives an appended transaction a chain that starts at the remote change', async () => {
  const { a, b, seen } = await createPeers()
  serviceOf(a).connect()
  seen.length = 0
  typeAtEnd(b, ' now')
  expect(textOf(a)).toBe('Hello now!')
  // The change of the peer and the appended change.
  const originsOf = (name: Hook) =>
    seen.filter(({ hook }) => hook === name).map(({ origin }) => origin)
  expect(originsOf('apply')).toEqual([remoteOrigin, remoteOrigin])
  expect(originsOf('append')).toEqual([remoteOrigin, remoteOrigin])
  // The chain is not known yet when ProseMirror filters.
  expect(originsOf('filter')).toEqual([remoteOrigin, undefined])
})

it('names a local undo and redo as history, and a local edit gets no origin', async () => {
  const { a, seen } = await createPeers()
  serviceOf(a).connect()
  seen.length = 0
  typeAtEnd(a, ' you')
  expect(seen).toEqual(allHooks(undefined))

  seen.length = 0
  expect(undo(viewOf(a).state)).toBe(true)
  expect(textOf(a)).toBe('Hello')
  expect(seen).toEqual(allHooks(historyOrigin))

  seen.length = 0
  expect(redo(viewOf(a).state)).toBe(true)
  expect(textOf(a)).toBe('Hello you')
  expect(seen).toEqual(allHooks(historyOrigin))
})

it('names the undo of a peer as remote', async () => {
  const { a, b, seen } = await createPeers()
  serviceOf(a).connect()
  typeAtEnd(b, ' you')
  seen.length = 0
  undo(viewOf(b).state)
  expect(textOf(a)).toBe('Hello')
  expect(seen).toEqual(allHooks(remoteOrigin))
})

it('names the content of a snapshot, and the return to the document, as remote', async () => {
  const { a, docA, seen } = await createPeers()
  serviceOf(a).connect()
  const { binding } = ySyncPluginKey.getState(viewOf(a).state)
  const earlier = snapshot(docA)
  typeAtEnd(a, ' you')

  seen.length = 0
  binding.renderSnapshot(earlier, earlier)
  // The binding shows the snapshot in a timer.
  await vi.waitFor(() => expect(textOf(a)).toBe('Hello'))
  expect(seen).toEqual(allHooks(remoteOrigin))

  seen.length = 0
  binding.unrenderSnapshot()
  expect(textOf(a)).toBe('Hello you')
  expect(seen).toEqual(allHooks(remoteOrigin))
})

it('names the undo of another editor of the same document as remote', async () => {
  const { a, docA, seen } = await createPeers()
  serviceOf(a).connect()
  const other = await createEditor()
  onTestFinished(async () => {
    await other.destroy()
  })
  serviceOf(other).bindDoc(docA).connect()
  typeAtEnd(other, ' you')
  for (const [run, text] of [
    [undo, 'Hello'],
    [redo, 'Hello you'],
  ] as const) {
    seen.length = 0
    run(viewOf(other).state)
    expect(textOf(a)).toBe(text)
    expect(seen).toEqual(allHooks(remoteOrigin))
  }
})

it('keeps the origin of a change of the binding that already has one', async () => {
  const { a, seen } = await createPeers()
  serviceOf(a).connect()
  seen.length = 0
  const view = viewOf(a)
  view.dispatch(
    view.state.tr
      .insertText('x', 1)
      .setMeta(ySyncPluginKey, { isChangeOrigin: true })
      .setMeta(transactionOriginMeta, 'agent')
  )
  expect(seen).toEqual(allHooks('agent'))
})

it('keeps the origin that a transaction already has', async () => {
  const { a, seen } = await createPeers()
  serviceOf(a).connect()
  seen.length = 0
  const view = viewOf(a)
  view.dispatch(
    view.state.tr.insertText('x', 1).setMeta(transactionOriginMeta, 'agent')
  )
  expect(seen).toEqual(allHooks('agent'))
})

it('stays the first plugin after a reconnect and goes on disconnect', async () => {
  const { a, b, docA, seen } = await createPeers()
  const before = a.ctx.get(prosePluginsCtx)
  const leadingBefore = a.ctx.get(leadingProsePluginsCtx)
  const service = serviceOf(a).connect()
  service.setAwareness(createAwareness(docA))

  // Before the plugins of the leading registry too: a filter there must
  // see the origin.
  const plugins = a.ctx.get(leadingProsePluginsCtx)
  const isOrigin = (plugin: Plugin) => plugin.spec.key === CollabOriginPluginKey
  expect(plugins.map(isOrigin).indexOf(true)).toBe(0)
  expect(plugins.filter(isOrigin)).toHaveLength(1)
  expect(a.ctx.get(prosePluginsCtx).filter(isOrigin)).toHaveLength(0)

  seen.length = 0
  typeAtEnd(b, ' you')
  expect(seen).toEqual(allHooks(remoteOrigin))

  service.disconnect()
  expect(a.ctx.get(prosePluginsCtx)).toEqual(before)
  expect(a.ctx.get(leadingProsePluginsCtx)).toEqual(leadingBefore)
})
