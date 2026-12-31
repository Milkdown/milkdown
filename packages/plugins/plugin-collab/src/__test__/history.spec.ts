import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  Editor,
  editorHistoryCtx,
  editorStateOptionsCtx,
  prosePluginsCtx,
  suppressedProsePluginsCtx,
} from '@milkdown/core'
import { history, redoCommand, undoCommand } from '@milkdown/plugin-history'
import { commonmark } from '@milkdown/preset-commonmark'
import { undo as proseUndo } from '@milkdown/prose/history'
import { InputRule, undoInputRule } from '@milkdown/prose/inputrules'
import { Plugin, TextSelection } from '@milkdown/prose/state'
import { callCommand, $inputRule, $shortcut } from '@milkdown/utils'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ySyncPluginKey } from 'y-prosemirror'
import { Doc, UndoManager, XmlElement } from 'yjs'

import { collab } from '..'
import {
  createAwareness,
  createEditor,
  serviceOf,
  syncDocs,
  textOf,
  viewOf,
} from './test-utils'

async function createPeer(plugins = history) {
  const doc = new Doc()
  const editor = await createEditor('local', plugins)
  onTestFinished(async () => {
    await editor.destroy()
    doc.destroy()
  })
  serviceOf(editor).bindDoc(doc)
  return { doc, editor }
}

async function createPeers(plugins = history) {
  const a = await createPeer(plugins)
  const b = await createPeer(plugins)
  serviceOf(a.editor).applyTemplate('Hello').connect()
  onTestFinished(syncDocs(a.doc, b.doc))
  serviceOf(b.editor).connect()
  return { a: a.editor, b: b.editor, doc: a.doc }
}

function type(editor: Editor, text: string, pos = 1) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, pos))
}

const undo = (editor: Editor) => editor.action(callCommand(undoCommand.key))
const redo = (editor: Editor) => editor.action(callCommand(redoCommand.key))
const historyOf = (editor: Editor) => editor.ctx.get(editorHistoryCtx)!

function press(editor: Editor, key: string, shiftKey = false) {
  const mac = /Mac/.test(navigator.platform)
  const view = viewOf(editor)
  const event = new KeyboardEvent('keydown', {
    key,
    keyCode: key.toUpperCase().charCodeAt(0),
    ctrlKey: !mac,
    metaKey: mac,
    shiftKey,
  })
  return !!view.someProp('handleKeyDown', (handle) => handle(view, event))
}

it('undoes only the changes of this editor, also after a remote change', async () => {
  const { a, b } = await createPeers()
  type(a, 'A')
  type(b, 'B')
  expect(textOf(a)).toBe('BAHello')
  expect(undo(a)).toBe(true)
  expect(textOf(a)).toBe('BHello')
  expect(textOf(b)).toBe('BHello')
  expect(undo(a)).toBe(false)
  expect(redo(a)).toBe(true)
  expect(textOf(b)).toBe('BAHello')
  expect(redo(a)).toBe(false)
})

it.each([
  ['with plugin-history', history],
  ['without plugin-history', []],
])('undoes with the keys %s', async (_, plugins) => {
  const { a, b } = await createPeers(plugins)
  type(a, 'A')
  type(b, 'B')
  expect(press(a, 'z')).toBe(true)
  expect(textOf(a)).toBe('BHello')
  expect(press(a, 'y')).toBe(true)
  expect(textOf(a)).toBe('BAHello')
  expect(press(a, 'z')).toBe(true)
  expect(press(a, 'z', true)).toBe(true)
  expect(textOf(b)).toBe('BAHello')
})

it.each([
  ['with plugin-history', history],
  ['without plugin-history', []],
])(
  'lets a host undo an input rule before the collaborative undo %s',
  async (_, plugins) => {
    const rule = $inputRule(() => new InputRule(/--$/, '–'))
    const shortcut = $shortcut(() => ({
      UndoInputRule: {
        key: 'Mod-z',
        priority: 100,
        onRun: () => undoInputRule,
      },
    }))
    const { a, b } = await createPeers([...plugins, rule, shortcut])
    const view = viewOf(a)
    const typeText = (text: string) => {
      const { from, to } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, to, text, () => view.state.tr.insertText(text, from, to))
      )
      if (!handled) view.dispatch(view.state.tr.insertText(text, from, to))
    }
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))
    )
    typeText(' A')
    typeText('-')
    typeText('-')
    expect(textOf(a)).toBe('Hello A–')
    expect(undoInputRule(view.state)).toBe(true)
    expect(press(a, 'z')).toBe(true)
    expect(textOf(a)).toBe('Hello A--')
    expect(textOf(b)).toBe('Hello A--')
  }
)

it.each([
  ['history before collab', [...history, collab]],
  ['collab before history', [collab, ...history]],
])('restores Shift-Mod-z after disconnect with %s', async (_, plugins) => {
  const doc = new Doc()
  const editor = await Editor.make().use(commonmark).use(plugins).create()
  onTestFinished(async () => {
    await editor.destroy()
    doc.destroy()
  })
  const service = serviceOf(editor)
    .bindDoc(doc)
    .applyTemplate('Hello')
    .connect()
  service.disconnect()
  type(editor, 'A')
  expect(press(editor, 'z')).toBe(true)
  expect(textOf(editor)).toBe('Hello')
  expect(press(editor, 'z', true)).toBe(true)
  expect(textOf(editor)).toBe('AHello')
})

it('does not handle undo or redo when disconnected without history', async () => {
  const { editor } = await createPeer([])
  const service = serviceOf(editor).applyTemplate('Hello').connect()
  service.disconnect()
  type(editor, 'A')
  expect(press(editor, 'z')).toBe(false)
  expect(press(editor, 'y')).toBe(false)
  expect(press(editor, 'z', true)).toBe(false)
  expect(textOf(editor)).toBe('AHello')
})

it('undoes with the menu of the browser', async () => {
  const { a, b } = await createPeers()
  type(a, 'A')
  type(b, 'B')
  const input = (inputType: string) => {
    const event = new InputEvent('beforeinput', { inputType, cancelable: true })
    viewOf(a).dom.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(input('historyUndo')).toBe(true)
  expect(textOf(a)).toBe('BHello')
  // Nothing is left to undo, but the browser must not undo either.
  expect(input('historyUndo')).toBe(true)
  expect(input('historyRedo')).toBe(true)
  expect(textOf(a)).toBe('BAHello')
  expect(input('insertText')).toBe(false)
})

it('keeps a suppression of the old history that other code made', async () => {
  const { editor } = await createPeer()
  const old = historyOf(editor)
  editor.ctx.update(suppressedProsePluginsCtx, (suppressed) => [
    ...suppressed,
    ...old.plugins!,
  ])
  const service = serviceOf(editor).applyTemplate('Hello').connect()
  service.disconnect()
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual(old.plugins)
})

it('does nothing in a dry run', async () => {
  const { a } = await createPeers()
  const { state } = viewOf(a)
  expect(historyOf(a).undo(state)).toBe(false)
  type(a, 'A')
  expect(historyOf(a).undo(viewOf(a).state)).toBe(true)
  expect(textOf(a)).toBe('AHello')
})

it('removes the old history while connected, and puts it back at its place', async () => {
  const { editor } = await createPeer()
  const before = editor.ctx.get(prosePluginsCtx)
  const stateBefore = viewOf(editor).state.plugins
  const old = historyOf(editor)
  expect(stateBefore).toContain(old.plugins![0])
  const service = serviceOf(editor).applyTemplate('Hello').connect()
  expect(historyOf(editor)).not.toBe(old)
  // The plugin stays in the plugins of the editor, but not in the state.
  expect(editor.ctx.get(prosePluginsCtx)).toContain(old.plugins![0])
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual(old.plugins)
  expect(viewOf(editor).state.plugins).not.toContain(old.plugins![0])
  type(editor, 'A')
  expect(proseUndo(viewOf(editor).state)).toBe(false)

  // A reconnect does not change the history.
  const own = historyOf(editor)
  service.setAwareness(createAwareness(new Doc()))
  expect(historyOf(editor)).toBe(own)

  service.disconnect()
  expect(historyOf(editor)).toBe(old)
  expect(editor.ctx.get(prosePluginsCtx)).toEqual(before)
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual([])
  expect(viewOf(editor).state.plugins).toEqual(stateBefore)
  expect(undo(editor)).toBe(false)
  type(editor, 'B')
  expect(undo(editor)).toBe(true)
  expect(textOf(editor)).toBe('AHello')

  service.connect()
  expect(textOf(editor)).toBe('AHello')
  type(editor, 'C')
  expect(undo(editor)).toBe(true)
  expect(textOf(editor)).toBe('AHello')
})

it('groups changes, and gives the capture timeout back', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const { editor, doc } = await createPeer()
  const fragment = doc.getXmlFragment('prosemirror')
  const service = serviceOf(editor).applyTemplate('Hello')
  service.connect().disconnect()
  const manager = new UndoManager(fragment, {
    trackedOrigins: new Set([(await import('y-prosemirror')).ySyncPluginKey]),
  })
  service.setOptions({ yUndoOpts: { undoManager: manager } }).connect()

  type(editor, 'A')
  const group = historyOf(editor).startGroup()
  const view = viewOf(editor)
  for (const char of 'BCD') {
    view.dispatch(group.add(view.state.tr.insertText(char, 1)))
    vi.advanceTimersByTime(700)
    // It must not end the group.
    view.dispatch(historyOf(editor).closeGroup(view.state.tr))
  }
  expect(group.end(view.state)).toBeNull()
  expect(manager.captureTimeout).toBe(500)
  type(editor, 'E')
  view.dispatch(historyOf(editor).closeGroup(view.state.tr.insertText('F', 1)))

  const texts = [textOf(editor)]
  while (undo(editor)) texts.push(textOf(editor))
  expect(texts).toEqual([
    'FEDCBAHello',
    'EDCBAHello',
    'DCBAHello',
    'AHello',
    'Hello',
  ])

  // A new group ends the group before it, which then has no effect.
  const first = historyOf(editor).startGroup()
  const second = historyOf(editor).startGroup()
  first.end(view.state)
  expect(manager.captureTimeout).toBeGreaterThan(500)
  second.end(view.state)
  expect(manager.captureTimeout).toBe(500)
})

it('keeps a group when the undo manager changes in it', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const { editor } = await createPeer()
  const service = serviceOf(editor).applyTemplate('Hello').connect()
  const view = viewOf(editor)
  const group = historyOf(editor).startGroup()
  const add = (text: string) => {
    view.dispatch(group.add(view.state.tr.insertText(text, 1)))
    vi.advanceTimersByTime(700)
  }
  add('A')
  service.mergeOptions({ yUndoOpts: {} })
  add('B')
  add('C')
  group.end(view.state)
  type(editor, 'D')
  expect(undo(editor)).toBe(true)
  expect(textOf(editor)).toBe('CBAHello')
  expect(undo(editor)).toBe(true)
  expect(textOf(editor)).toBe('AHello')
})

it('returns false when a peer already removed the change', async () => {
  const { a, b } = await createPeers()
  type(a, 'A')
  const view = viewOf(b)
  view.dispatch(view.state.tr.delete(1, 2))
  expect(undo(a)).toBe(false)
  expect(textOf(a)).toBe('Hello')
})

it('is not connected after an error in the connect, and can connect again', async () => {
  const { doc, editor } = await createPeer()
  const view = viewOf(editor)
  let fail = true
  view.setProps({
    dispatchTransaction: (tr) => {
      view.updateState(view.state.apply(tr))
      if (!fail) return
      fail = false
      throw new Error('A listener failed')
    },
  })
  const old = historyOf(editor)
  const before = view.state.plugins
  const service = serviceOf(editor).applyTemplate('Hello')
  expect(() => service.connect()).toThrow('A listener failed')
  expect(historyOf(editor)).toBe(old)
  expect(view.state.plugins).toEqual(before)
  // The binding does not listen any more.
  const fragment = doc.getXmlFragment('prosemirror')
  expect(() => fragment.insert(0, [new XmlElement('paragraph')])).not.toThrow()
  fragment.delete(0, 1)

  service.connect()
  expect(textOf(editor)).toBe('Hello')
  type(editor, 'A')
  expect(undo(editor)).toBe(true)
  expect(textOf(editor)).toBe('Hello')
})

it('does not connect an editor that has no view', async () => {
  const editor = Editor.make()
    .enableView(false)
    .use(commonmark)
    .use(history)
    .use(collab)
  await editor.create()
  onTestFinished(() => void editor.destroy())
  const old = historyOf(editor)
  const service = serviceOf(editor).bindDoc(new Doc())

  expect(() => service.connect()).toThrow()
  expect(historyOf(editor)).toBe(old)
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual([])
})

it('can disconnect again when the state could not be built', async () => {
  const { editor } = await createPeer()
  const service = serviceOf(editor).applyTemplate('Hello').connect()
  const isSync = (plugin: Plugin) => plugin.spec.key === ySyncPluginKey

  let fails = true
  editor.ctx.set(editorStateOptionsCtx, (options) => {
    if (fails) throw new Error('override failed')
    return options
  })
  const own = historyOf(editor)
  const suppressed = editor.ctx.get(suppressedProsePluginsCtx)
  expect(() => service.disconnect()).toThrow('override failed')
  expect(viewOf(editor).state.plugins.some(isSync)).toBe(true)
  // The service is still connected, with the history of Yjs.
  expect(historyOf(editor)).toBe(own)
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual(suppressed)

  fails = false
  service.disconnect()
  expect(viewOf(editor).state.plugins.some(isSync)).toBe(false)
})

it('is disconnected when a plugin view throws after the state changed', async () => {
  let fails = false
  const thrower: MilkdownPlugin = (ctx) => () => {
    ctx.update(prosePluginsCtx, (plugins) => [
      ...plugins,
      new Plugin({
        view: () => {
          if (fails) throw new Error('view failed')
          return {}
        },
      }),
    ])
  }
  const { editor } = await createPeer([history, thrower].flat())
  const old = historyOf(editor)
  const service = serviceOf(editor).applyTemplate('Hello').connect()

  fails = true
  expect(() => service.disconnect()).toThrow('view failed')
  fails = false
  // The state has no collab plugins, so the old history is back.
  expect(
    viewOf(editor).state.plugins.some((x) => x.spec.key === ySyncPluginKey)
  ).toBe(false)
  expect(historyOf(editor)).toBe(old)
  expect(editor.ctx.get(suppressedProsePluginsCtx)).toEqual([])
})
