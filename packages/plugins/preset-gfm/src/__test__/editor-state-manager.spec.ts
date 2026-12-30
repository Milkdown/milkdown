import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  editorStateManagerCtx,
  editorStateOptionsCtx,
  editorViewCtx,
  leadingProsePluginsCtx,
  prosePluginsCtx,
  SchemaReady,
  suppressedProsePluginsCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import {
  EditorState,
  Plugin,
  PluginKey,
  TextSelection,
} from '@milkdown/prose/state'
import { afterEach, describe, expect, it } from 'vitest'

/// A plugin that counts the transactions it saw.
const counterKey = new PluginKey<number>('COUNTER')
const counter = () =>
  new Plugin({
    key: counterKey,
    state: { init: () => 0, apply: (_tr, value) => value + 1 },
  })

/// Add ProseMirror plugins the way `$prose` does.
const prose =
  (...plugins: Plugin[]): MilkdownPlugin =>
  (ctx) =>
  async () => {
    await ctx.wait(SchemaReady)
    ctx.update(prosePluginsCtx, (xs) => [...xs, ...plugins])
  }

const create = (plugins: MilkdownPlugin[] = [], view = true) =>
  Editor.make()
    .enableView(view)
    .config((ctx) => ctx.set(defaultValueCtx, 'text\n'))
    .use(commonmark)
    .use(plugins)
    .create()

const managerOf = (editor: Editor) => editor.ctx.get(editorStateManagerCtx)
const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const type = (editor: Editor, text: string) => {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, 1))
}

describe('editor state manager', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps the plugins of the editor itself out of the registry', async () => {
    const mine = counter()
    const editor = await create([prose(mine)])
    const registry = editor.ctx.get(prosePluginsCtx)
    const inState = viewOf(editor).state.plugins

    expect(registry).toContain(mine)
    expect(inState.length).toBeGreaterThan(registry.length)
    // The plugins of the registry are in the state, in the same order.
    expect(inState.filter((plugin) => registry.includes(plugin))).toEqual(
      registry
    )
    await editor.destroy()
  })

  it('puts the plugins of the leading registry before the other ones', async () => {
    const mine = counter()
    const leading = new Plugin({ key: new PluginKey('LEADING') })
    const lead: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(SchemaReady)
      ctx.update(leadingProsePluginsCtx, (xs) => [...xs, leading])
    }
    const editor = await create([prose(mine), lead])
    const inState = viewOf(editor).state.plugins

    expect(editor.ctx.get(prosePluginsCtx)).not.toContain(leading)
    expect(inState.indexOf(leading)).toBeGreaterThanOrEqual(0)
    expect(inState.indexOf(leading)).toBeLessThan(inState.indexOf(mine))
    // The plugin of the view that makes the container is there too, and
    // a plugin can find it and go before it.
    expect(editor.ctx.get(leadingProsePluginsCtx)).toHaveLength(2)
    await editor.destroy()
  })

  it('gives the state of the view, also after the host set a state', async () => {
    const editor = await create()
    const view = viewOf(editor)
    expect(managerOf(editor).get()).toBe(view.state)

    const other = EditorState.create({
      schema: view.state.schema,
      plugins: [],
    })
    view.updateState(other)
    expect(managerOf(editor).get()).toBe(other)
    await editor.destroy()
  })

  it('makes a state with the plugins of the editor and replaces the current one', async () => {
    const editor = await create([prose(counter())])
    const manager = managerOf(editor)
    const view = viewOf(editor)
    type(editor, 'a')
    expect(counterKey.getState(view.state)).toBe(1)

    const doc = view.state.schema.node('doc', null, [
      view.state.schema.node('paragraph', null, [
        view.state.schema.text('new'),
      ]),
    ])
    const state = manager.create(doc, {
      selection: TextSelection.create(doc, 2),
    })
    // To make a state does not change the editor.
    expect(view.state.doc.textContent).toBe('atext')
    expect(state.plugins).toEqual(view.state.plugins)
    expect(state.selection.from).toBe(2)

    manager.replace(state)
    expect(view.state).toBe(state)
    expect(editor.ctx.get(editorStateCtx)).toBe(state)
    // A new state starts the state fields again.
    expect(counterKey.getState(view.state)).toBe(0)
    await editor.destroy()
  })

  it('applies a change of the registry and keeps the state fields', async () => {
    const editor = await create([prose(counter())])
    const view = viewOf(editor)
    type(editor, 'a')

    const lateKey = new PluginKey<string>('LATE')
    const late = new Plugin({
      key: lateKey,
      state: { init: () => 'here', apply: (_tr, value) => value },
    })
    editor.ctx.update(prosePluginsCtx, (xs) => [...xs, late])
    expect(view.state.plugins).not.toContain(late)

    managerOf(editor).reconfigure()
    expect(view.state.plugins).toContain(late)
    expect(lateKey.getState(view.state)).toBe('here')
    expect(counterKey.getState(view.state)).toBe(1)
    expect(view.state.doc.textContent).toBe('atext')
    expect(editor.ctx.get(editorStateCtx)).toBe(view.state)
    await editor.destroy()
  })

  it('starts the state fields of the keys to reset again', async () => {
    const editor = await create([prose(counter())])
    const view = viewOf(editor)
    type(editor, 'a')
    type(editor, 'b')
    expect(counterKey.getState(view.state)).toBe(2)

    managerOf(editor).reconfigure({ reset: [counterKey] })
    expect(counterKey.getState(view.state)).toBe(0)
    expect(view.state.doc.textContent).toBe('batext')
    await editor.destroy()
  })

  it('starts the field of a new plugin after the fields to reset', async () => {
    const editor = await create([prose(counter())])
    const view = viewOf(editor)
    type(editor, 'a')
    expect(counterKey.getState(view.state)).toBe(1)

    // The new plugin reads the counter when its field starts.
    const readerKey = new PluginKey<number>('READER')
    const reader = new Plugin({
      key: readerKey,
      state: {
        init: (_, instance) => counterKey.getState(instance) ?? -1,
        apply: (_, value) => value,
      },
    })
    editor.ctx.update(prosePluginsCtx, (plugins) => [...plugins, reader])
    managerOf(editor).reconfigure({ reset: [counterKey] })
    expect(counterKey.getState(view.state)).toBe(0)
    expect(readerKey.getState(view.state)).toBe(0)
    await editor.destroy()
  })

  it('leaves a suppressed plugin out and puts it back at its place', async () => {
    const otherKey = new PluginKey('OTHER')
    const mine = counter()
    const other = new Plugin({ key: otherKey })
    const editor = await create([prose(mine, other)])
    const view = viewOf(editor)
    const before = view.state.plugins
    type(editor, 'a')

    editor.ctx.set(suppressedProsePluginsCtx, [mine])
    managerOf(editor).reconfigure()
    expect(view.state.plugins).not.toContain(mine)
    expect(view.state.plugins).toContain(other)
    expect(editor.ctx.get(prosePluginsCtx)).toContain(mine)

    editor.ctx.set(suppressedProsePluginsCtx, [])
    managerOf(editor).reconfigure()
    expect(view.state.plugins).toEqual(before)
    // The plugin was out of the state, so its state field starts again.
    expect(counterKey.getState(view.state)).toBe(0)
    await editor.destroy()
  })

  it('calls the override of the state options with the full list each time', async () => {
    const seen: number[] = []
    const first = new Plugin({ key: new PluginKey('FIRST') })
    const editor = await Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, 'text\n')
        ctx.set(editorStateOptionsCtx, (options) => {
          seen.push(options.plugins?.length ?? 0)
          return { ...options, plugins: [first, ...(options.plugins ?? [])] }
        })
      })
      .use(commonmark)
      .create()
    const view = viewOf(editor)
    const manager = managerOf(editor)
    const registry = editor.ctx.get(prosePluginsCtx)
    // The list has the plugins of the editor itself too.
    expect(seen[0]).toBeGreaterThan(registry.length)
    expect(view.state.plugins[0]).toBe(first)

    manager.reconfigure()
    expect(view.state.plugins[0]).toBe(first)
    expect(view.state.plugins.filter((x) => x === first)).toHaveLength(1)

    manager.replace(manager.create(view.state.doc))
    expect(view.state.plugins[0]).toBe(first)
    expect(seen).toHaveLength(3)
    await editor.destroy()
  })

  it('works without a view', async () => {
    const editor = await create([prose(counter())], false)
    const manager = managerOf(editor)
    const state = editor.ctx.get(editorStateCtx)
    expect(manager.get()).toBe(state)

    const next = state.apply(state.tr.insertText('a', 1))
    manager.replace(next)
    expect(manager.get()).toBe(next)
    expect(editor.ctx.get(editorStateCtx)).toBe(next)

    manager.reconfigure({ reset: [counterKey] })
    expect(manager.get().doc.textContent).toBe('atext')
    expect(counterKey.getState(manager.get())).toBe(0)
    await editor.destroy()
  })

  it('is gone after the editor is destroyed', async () => {
    const editor = await create()
    await editor.destroy()

    expect(editor.ctx.isInjected(editorStateManagerCtx)).toBe(false)
    expect(editor.ctx.isInjected(suppressedProsePluginsCtx)).toBe(false)
  })
})
