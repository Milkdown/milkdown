import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import {
  defaultValueCtx,
  documentSerializerCtx,
  Editor,
  editorViewCtx,
  nodesCtx,
  prosePluginsCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { EditorState, Plugin } from '@milkdown/prose/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ListenerConfig, ListenerManager, UpdateInfo } from '.'

import { key, listener, listenerConfigCtx, listenerCtx } from '.'

// A schema with documents of plain paragraphs, and a markdown for them.
const nodes: ReturnType<ReturnType<(typeof nodesCtx)['create']>['get']> = [
  [
    'doc',
    {
      content: 'paragraph+',
      parseMarkdown: {
        match: ({ type }) => type === 'root',
        runner: (state, node, type) => state.injectRoot(node, type),
      },
      toMarkdown: {
        match: (node) => node.type.name === 'doc',
        runner: (state, node) => state.openNode('root').next(node.content),
      },
    },
  ],
  [
    'paragraph',
    {
      content: 'text*',
      toDOM: () => ['p', 0],
      parseMarkdown: {
        match: ({ type }) => type === 'paragraph',
        runner: (state, node, type) =>
          state.openNode(type).next(node.children).closeNode(),
      },
      toMarkdown: {
        match: (node) => node.type.name === 'paragraph',
        runner: (state, node) =>
          state.openNode('paragraph').next(node.content).closeNode(),
      },
    },
  ],
  [
    'text',
    {
      parseMarkdown: {
        match: ({ type }) => type === 'text',
        runner: (state, node) => state.addText(node.value as string),
      },
      toMarkdown: {
        match: (node) => node.type.name === 'text',
        runner: (state, node) => state.addNode('text', undefined, node.text),
      },
    },
  ],
]
const paragraphs: MilkdownPlugin = (ctx) => async () => {
  ctx.update(nodesCtx, (prev) => [...prev, ...nodes])
}
paragraphs.meta = { package: 'test', displayName: 'Paragraphs' }

// A plugin that appends a `!` at the start of the document after every
// change that ends with `?`. `origin` is the origin that its transaction
// names, if any.
const follower = (origin?: string): MilkdownPlugin => {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    ctx.update(prosePluginsCtx, (prev) => [
      ...prev,
      new Plugin({
        appendTransaction: (trs, _oldState, state) => {
          if (!trs.some((tr) => tr.docChanged)) return
          if (!state.doc.textContent.endsWith('?')) return
          if (state.doc.textContent.includes('!')) return
          const tr = state.tr.insertText('!', 1)
          if (origin !== undefined) tr.setMeta(transactionOriginMeta, origin)
          return tr
        },
      }),
    ])
  }
  plugin.meta = { package: 'test', displayName: 'Follower' }
  return plugin
}

type Updated = [doc: Node, prevDoc: Node, info: UpdateInfo]
type MarkdownUpdated = [
  markdown: string,
  prevMarkdown: string,
  info: UpdateInfo,
]

async function createEditor(
  config?: Partial<ListenerConfig>,
  extra: MilkdownPlugin[] = []
) {
  const updated: Updated[] = []
  const markdownUpdated: MarkdownUpdated[] = []
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, 'a')
      if (config)
        ctx.update(listenerConfigCtx, (prev) => ({ ...prev, ...config }))
      ctx
        .get(listenerCtx)
        .updated((_, doc, prevDoc, info) => updated.push([doc, prevDoc, info]))
        .markdownUpdated((_, markdown, prevMarkdown, info) =>
          markdownUpdated.push([markdown, prevMarkdown, info])
        )
    })
    .use(paragraphs)
    .use(extra)
    .use(listener)
  await editor.create()

  const view = editor.ctx.get(editorViewCtx)
  // Type at the end of the document.
  const type = (text: string, origin?: string, addToHistory = true) => {
    const tr = view.state.tr.insertText(text, view.state.doc.content.size - 1)
    if (origin !== undefined) tr.setMeta(transactionOriginMeta, origin)
    if (!addToHistory) tr.setMeta('addToHistory', false)
    view.dispatch(tr)
  }
  const flush = () => editor.ctx.get(listenerCtx).flush()

  return { editor, view, updated, markdownUpdated, type, flush }
}

describe('stateUpdated', () => {
  // Replace the whole state. ProseMirror makes new plugin views for a new
  // list of plugins, and does not update the ones it has.
  const replaceState = (
    view: EditorView,
    text: string,
    plugins = view.state.plugins
  ) => {
    const { schema } = view.state
    view.updateState(
      EditorState.create({
        schema,
        doc: schema.node('doc', null, [
          schema.node('paragraph', null, [schema.text(text)]),
        ]),
        plugins: [...plugins],
      })
    )
  }

  it('reports every new state synchronously, after the view has it', async () => {
    const { editor, view, type } = await createEditor()
    const seen: string[] = []
    editor.ctx.get(listenerCtx).stateUpdated((ctx, state, prevState) => {
      expect(ctx.get(editorViewCtx).state).toBe(state)
      seen.push(`${prevState.doc.textContent}>${state.doc.textContent}`)
    })

    type('b')
    expect(seen).toEqual(['a>ab'])

    // Neither the document nor the selection changes here.
    view.dispatch(view.state.tr.setStoredMarks([]))
    expect(seen).toEqual(['a>ab', 'ab>ab'])

    // The view updates, but its state stays.
    view.setProps({ editable: () => false })
    expect(seen).toHaveLength(2)
    await editor.destroy()
  })

  it('gives no listener an older state after a newer one', async () => {
    const { editor, view, type } = await createEditor()
    const first: string[] = []
    const second: string[] = []
    const texts = (state: EditorState, prevState: EditorState) =>
      `${prevState.doc.textContent}>${state.doc.textContent}`
    editor.ctx
      .get(listenerCtx)
      .stateUpdated((_, state, prevState) => {
        first.push(texts(state, prevState))
        // Dispatch from the listener, once.
        if (state.doc.textContent === 'ab') type('c')
      })
      .stateUpdated((ctx, state, prevState) => {
        expect(ctx.get(editorViewCtx).state).toBe(state)
        second.push(texts(state, prevState))
      })

    type('b')

    expect(view.state.doc.textContent).toBe('abc')
    expect(first).toEqual(['a>ab', 'ab>abc'])
    expect(second).toEqual(['ab>abc'])
    await editor.destroy()
  })

  it('does not report a state that replaces the whole state', async () => {
    const { editor, view, type } = await createEditor()
    const seen: string[] = []
    editor.ctx.get(listenerCtx).stateUpdated((ctx, state, prevState) => {
      expect(ctx.get(editorViewCtx).state).toBe(state)
      seen.push(`${prevState.doc.textContent}>${state.doc.textContent}`)
    })

    replaceState(view, 'z')
    expect(seen).toEqual([])

    // The next change starts from the state that replaced the other.
    type('y')
    expect(seen).toEqual(['z>zy'])
    await editor.destroy()
  })

  it('stops a round when a listener replaces the whole state', async () => {
    const { editor, view, type } = await createEditor()
    const seen: string[] = []
    editor.ctx
      .get(listenerCtx)
      .stateUpdated((_, state) => {
        if (state.doc.textContent === 'ab') replaceState(view, 'z')
      })
      .stateUpdated((_, state) => seen.push(state.doc.textContent))

    type('b')
    expect(seen).toEqual([])

    type('y')
    expect(seen).toEqual(['zy'])
    await editor.destroy()
  })

  it('stops a round when a listener replaces the state with one without the plugin', async () => {
    const { editor, view, updated, markdownUpdated, type } = await createEditor(
      { debounce: 0 }
    )
    const seen: string[] = []
    editor.ctx
      .get(listenerCtx)
      .stateUpdated((_, state) => {
        if (state.doc.textContent !== 'ab') return
        const others = view.state.plugins.filter(
          (plugin) => plugin.spec.key !== key
        )
        replaceState(view, 'z', others)
      })
      .stateUpdated((_, state) => seen.push(state.doc.textContent))

    type('b')

    expect(view.state.doc.textContent).toBe('z')
    expect(seen).toEqual([])
    // The change that the state replaced is not reported either.
    expect(updated).toHaveLength(0)
    expect(markdownUpdated).toHaveLength(0)
    await editor.destroy()
  })

  it('stops a round and does not report when a listener destroys the view', async () => {
    const { editor, view, updated, markdownUpdated, type } = await createEditor(
      { debounce: 0 }
    )
    const seen: string[] = []
    editor.ctx
      .get(listenerCtx)
      .stateUpdated(() => view.destroy())
      .stateUpdated((_, state) => seen.push(state.doc.textContent))

    type('b')

    expect(seen).toEqual([])
    expect(updated).toHaveLength(0)
    expect(markdownUpdated).toHaveLength(0)
    await editor.destroy()
  })

  it('does not report a change that a replaced state came after', async () => {
    const { editor, view, updated, markdownUpdated, type, flush } =
      await createEditor({ debounce: 0 })
    editor.ctx.get(listenerCtx).stateUpdated((_, state) => {
      if (state.doc.textContent === 'ab') replaceState(view, 'z')
    })

    type('b')
    flush()

    expect(updated).toHaveLength(0)
    expect(markdownUpdated).toHaveLength(0)

    // The next change is reported from the state that replaced the other.
    type('y')
    expect(
      updated.map(([doc, prev]) => [prev.textContent, doc.textContent])
    ).toEqual([['z', 'zy']])
    await editor.destroy()
  })

  it('goes on when a listener updates the view without a new state', async () => {
    const { editor, view, type } = await createEditor()
    const seen: string[] = []
    editor.ctx
      .get(listenerCtx)
      .stateUpdated(() => view.setProps({ editable: () => false }))
      .stateUpdated((_, state) => seen.push(state.doc.textContent))

    type('b')

    expect(seen).toEqual(['ab'])
    await editor.destroy()
  })

  it('calls the other listeners and reports when a listener throws', async () => {
    const { editor, updated, type } = await createEditor({ debounce: 0 })
    const seen: string[] = []
    editor.ctx
      .get(listenerCtx)
      .stateUpdated(() => {
        throw new Error('first')
      })
      .stateUpdated((_, state) => seen.push(state.doc.textContent))

    expect(() => type('b')).toThrow('first')

    expect(seen).toEqual(['ab'])
    expect(updated).toHaveLength(1)
    await editor.destroy()
  })
})

describe('listener', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('by default', () => {
    it('reports 200ms after the last change', async () => {
      const { editor, updated, markdownUpdated, type } = await createEditor()

      type('b')
      vi.advanceTimersByTime(150)
      type('c')
      vi.advanceTimersByTime(199)
      expect(updated).toHaveLength(0)

      vi.advanceTimersByTime(1)
      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toEqual([
        ['abc\n', 'a\n', { origins: [undefined] }],
      ])
      await editor.destroy()
    })

    it('does not report a change with addToHistory set to false', async () => {
      const { editor, updated, markdownUpdated, type } = await createEditor()

      type('b', undefined, false)
      vi.advanceTimersByTime(1000)

      expect(updated).toHaveLength(0)
      expect(markdownUpdated).toHaveLength(0)
      await editor.destroy()
    })
  })

  describe('a listener that throws', () => {
    it('does not keep the report from the listeners after it', async () => {
      const { editor, updated, markdownUpdated, type, flush } =
        await createEditor()
      const manager = editor.ctx.get(listenerCtx)
      const later: string[] = []
      manager.listeners.updated.unshift(() => {
        throw new Error('first')
      })
      manager.markdownUpdated(() => {
        throw new Error('second')
      })
      manager.markdownUpdated((_, markdown) => later.push(markdown))

      type('b')
      expect(flush).toThrow('first')

      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toHaveLength(1)
      expect(later).toEqual(['ab\n'])
      // The report is taken: nobody gets it a second time.
      expect(flush).not.toThrow()
      expect(later).toHaveLength(1)
      await editor.destroy()
    })
  })

  describe('a listener that throws with no wait', () => {
    it('does not keep back the report of what it dispatched', async () => {
      const { editor, view, markdownUpdated, type } = await createEditor({
        debounce: 0,
      })
      let thrown = false
      editor.ctx.get(listenerCtx).updated(() => {
        if (thrown) return
        thrown = true
        view.dispatch(view.state.tr.insertText('!', 1))
        throw new Error('listener')
      })

      expect(() => type('b')).toThrow('listener')

      expect(markdownUpdated.map(([markdown]) => markdown)).toEqual([
        'ab\n',
        '!ab\n',
      ])
      await editor.destroy()
    })
  })

  describe('a replaced state', () => {
    it('drops the report that waited for the state before', async () => {
      const { editor, view, updated, markdownUpdated, type, flush } =
        await createEditor()
      type('b')
      const { schema, plugins } = view.state
      view.updateState(
        EditorState.create({
          schema,
          doc: schema.node('doc', null, [
            schema.node('paragraph', null, [schema.text('z')]),
          ]),
          plugins: [...plugins],
        })
      )
      // The new plugin view has no timer for it. `flush` would find it.
      flush()

      expect(updated).toHaveLength(0)
      expect(markdownUpdated).toHaveLength(0)
      await editor.destroy()
    })
  })

  describe('flush', () => {
    it('still flushes after the plugins are reconfigured', async () => {
      const { editor, view, updated, type, flush } = await createEditor()

      // ProseMirror destroys and recreates every plugin view then.
      view.updateState(view.state.reconfigure({ plugins: view.state.plugins }))
      type('b')
      flush()
      expect(updated).toHaveLength(1)
      await editor.destroy()
    })

    it('delivers the pending report at once, and only once', async () => {
      const { editor, updated, markdownUpdated, type, flush } =
        await createEditor()

      type('b')
      flush()
      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toEqual([
        ['ab\n', 'a\n', { origins: [undefined] }],
      ])

      vi.advanceTimersByTime(1000)
      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toHaveLength(1)
      await editor.destroy()
    })

    it('calls nobody when nothing is pending', async () => {
      const { editor, updated, markdownUpdated, flush } = await createEditor()

      flush()

      expect(updated).toHaveLength(0)
      expect(markdownUpdated).toHaveLength(0)
      await editor.destroy()
    })

    it('does nothing before the editor is created', async () => {
      let manager: ListenerManager | undefined
      const editor = Editor.make()
        .config((ctx) => {
          manager = ctx.get(listenerCtx)
          expect(() => manager!.flush()).not.toThrow()
        })
        .use(paragraphs)
        .use(listener)
      await editor.create()
      expect(manager).toBeDefined()
      await editor.destroy()
    })

    it('does nothing after the editor is destroyed', async () => {
      const { editor, updated, type } = await createEditor()
      const manager = editor.ctx.get(listenerCtx)
      type('b')
      await editor.destroy()

      // The slice of the manager is gone with the editor. The manager
      // that was read before still takes the call.
      expect(editor.ctx.isInjected(listenerCtx)).toBe(false)
      expect(() => manager.flush()).not.toThrow()
      vi.advanceTimersByTime(1000)
      expect(updated).toHaveLength(0)
    })

    it('can be called from inside a listener', async () => {
      const { editor, view, markdownUpdated, type, flush } =
        await createEditor()
      let nested = false
      editor.ctx.get(listenerCtx).markdownUpdated(() => {
        if (nested) return
        nested = true
        // A change from a listener, reported right away.
        view.dispatch(view.state.tr.insertText('!', 1))
        flush()
      })

      type('b')
      flush()

      expect(markdownUpdated.map(([markdown]) => markdown)).toEqual([
        'ab\n',
        '!ab\n',
      ])
      expect(markdownUpdated[1]![1]).toBe('ab\n')
      vi.advanceTimersByTime(1000)
      expect(markdownUpdated).toHaveLength(2)
      await editor.destroy()
    })
  })

  describe('listenerConfigCtx', () => {
    it('reports synchronously with debounce set to 0', async () => {
      const { editor, updated, markdownUpdated, type } = await createEditor({
        debounce: 0,
      })

      type('b')
      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toEqual([
        ['ab\n', 'a\n', { origins: [undefined] }],
      ])

      type('c', 'agent')
      expect(markdownUpdated).toHaveLength(2)
      expect(markdownUpdated[1]).toEqual([
        'abc\n',
        'ab\n',
        { origins: ['agent'] },
      ])
      await editor.destroy()
    })

    it('lets a listener dispatch with debounce set to 0', async () => {
      const { editor, view, markdownUpdated, type } = await createEditor({
        debounce: 0,
      })
      let nested = false
      editor.ctx.get(listenerCtx).updated(() => {
        if (nested) return
        nested = true
        view.dispatch(view.state.tr.insertText('!', 1))
      })

      type('b')

      expect(markdownUpdated.map(([markdown]) => markdown)).toEqual([
        'ab\n',
        '!ab\n',
      ])
      await editor.destroy()
    })

    it('waits for a custom time', async () => {
      const { editor, updated, type } = await createEditor({ debounce: 500 })

      type('b')
      vi.advanceTimersByTime(499)
      expect(updated).toHaveLength(0)
      vi.advanceTimersByTime(1)
      expect(updated).toHaveLength(1)
      await editor.destroy()
    })
  })

  describe('origins', () => {
    it('lists the origins of the reported changes in order, each once', async () => {
      const { editor, updated, markdownUpdated, type } = await createEditor()

      type('b', 'agent')
      type('c')
      type('d', 'remote')
      type('e', 'agent')
      type('f')
      vi.advanceTimersByTime(200)

      const origins = ['agent', undefined, 'remote']
      expect(updated[0]![2]).toEqual({ origins })
      expect(markdownUpdated[0]![2]).toEqual({ origins })
      await editor.destroy()
    })

    it('starts again for the next report', async () => {
      const { editor, markdownUpdated, type } = await createEditor()

      type('b', 'agent')
      vi.advanceTimersByTime(200)
      type('c')
      vi.advanceTimersByTime(200)

      expect(markdownUpdated.map(([, , info]) => info.origins)).toEqual([
        ['agent'],
        [undefined],
      ])
      await editor.destroy()
    })

    it('counts an appended transaction for the origin of the one it follows', async () => {
      const { editor, markdownUpdated, type } = await createEditor(undefined, [
        follower(),
      ])

      type('?', 'host')
      vi.advanceTimersByTime(200)

      expect(markdownUpdated).toEqual([['!a?\n', 'a\n', { origins: ['host'] }]])
      await editor.destroy()
    })

    it('has no origin for a transaction appended to one without an origin', async () => {
      const { editor, markdownUpdated, type } = await createEditor(undefined, [
        follower(),
      ])

      type('?')
      vi.advanceTimersByTime(200)

      expect(markdownUpdated).toEqual([
        ['!a?\n', 'a\n', { origins: [undefined] }],
      ])
      await editor.destroy()
    })

    it('keeps the origin that an appended transaction names itself', async () => {
      const { editor, markdownUpdated, type } = await createEditor(undefined, [
        follower('plugin'),
      ])

      type('?', 'host')
      vi.advanceTimersByTime(200)

      expect(markdownUpdated).toEqual([
        ['!a?\n', 'a\n', { origins: ['host', 'plugin'] }],
      ])
      await editor.destroy()
    })

    it('takes the origin of the first transaction of a chain', async () => {
      // The first transaction names `host` and changes no text, so it is
      // not reported itself. A plugin appends `!` and names `plugin`.
      // Another plugin then appends `z` and names nothing. That last one
      // counts for `host`, the first of the chain, and not for `plugin`,
      // the one right before it.
      const chain: MilkdownPlugin = (ctx) => async () => {
        ctx.update(prosePluginsCtx, (prev) => [
          ...prev,
          new Plugin({
            appendTransaction: (trs, _oldState, state) => {
              if (!trs.some((tr) => tr.getMeta('kick'))) return
              return state.tr
                .insertText('!', 1)
                .setMeta(transactionOriginMeta, 'plugin')
            },
          }),
          new Plugin({
            appendTransaction: (_trs, _oldState, state) => {
              const text = state.doc.textContent
              if (!text.includes('!') || text.includes('z')) return
              return state.tr.insertText('z', 1)
            },
          }),
        ])
      }
      chain.meta = { package: 'test', displayName: 'Chain' }
      const { editor, view, markdownUpdated } = await createEditor(undefined, [
        chain,
      ])

      view.dispatch(
        view.state.tr
          .setMeta('kick', true)
          .setMeta(transactionOriginMeta, 'host')
      )
      vi.advanceTimersByTime(200)

      expect(view.state.doc.textContent).toBe('z!a')
      expect(markdownUpdated).toEqual([
        ['z!a\n', 'a\n', { origins: ['plugin', 'host'] }],
      ])
      await editor.destroy()
    })

    it('leaves out what a plugin appends to a change that is not reported', async () => {
      const { editor, view, updated, markdownUpdated, type } =
        await createEditor(undefined, [follower()])

      type('?', undefined, false)
      vi.advanceTimersByTime(1000)

      expect(view.state.doc.textContent).toBe('!a?')
      expect(updated).toHaveLength(0)
      expect(markdownUpdated).toHaveLength(0)
      await editor.destroy()
    })

    it('reports a change that stays out of the history when it has an origin', async () => {
      const { editor, updated, markdownUpdated, type } = await createEditor(
        undefined,
        [follower()]
      )

      type('?', 'remote', false)
      vi.advanceTimersByTime(200)

      expect(updated).toHaveLength(1)
      expect(markdownUpdated).toEqual([
        ['!a?\n', 'a\n', { origins: ['remote'] }],
      ])
      await editor.destroy()
    })

    it('does not hold back a change of this editor while a peer types', async () => {
      const { editor, markdownUpdated, type } = await createEditor()

      type('b')
      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(50)
        type('c', 'remote', false)
      }
      expect(markdownUpdated).toEqual([
        ['abccc\n', 'a\n', { origins: [undefined, 'remote'] }],
      ])
      vi.advanceTimersByTime(200)
      expect(markdownUpdated).toHaveLength(2)
      expect(markdownUpdated[1]![2]).toEqual({ origins: ['remote'] })
      await editor.destroy()
    })

    it('tries a report that failed again at the next remote change', async () => {
      const { editor, markdownUpdated, type } = await createEditor()
      const serialize = editor.ctx.get(documentSerializerCtx)
      editor.ctx.set(documentSerializerCtx, () => {
        throw new Error('The serializer failed')
      })
      type('b')
      expect(() => vi.advanceTimersByTime(200)).toThrow('The serializer failed')

      editor.ctx.set(documentSerializerCtx, serialize)
      type('c', 'remote', false)
      vi.advanceTimersByTime(200)
      expect(markdownUpdated).toEqual([
        ['abc\n', 'a\n', { origins: [undefined, 'remote'] }],
      ])
      await editor.destroy()
    })

    it('reports a change that waits when the plugins change', async () => {
      const { editor, view, markdownUpdated, type } = await createEditor()

      type('b')
      const { plugins } = view.state
      view.updateState(
        view.state.reconfigure({ plugins: [...plugins, new Plugin({})] })
      )
      vi.advanceTimersByTime(200)
      expect(markdownUpdated).toEqual([
        ['ab\n', 'a\n', { origins: [undefined] }],
      ])
      await editor.destroy()
    })

    it('reports an appended change that names an origin itself', async () => {
      const { editor, markdownUpdated, type } = await createEditor(undefined, [
        follower('plugin'),
      ])

      type('?', undefined, false)
      vi.advanceTimersByTime(200)

      expect(markdownUpdated).toEqual([
        ['!a?\n', 'a\n', { origins: ['plugin'] }],
      ])
      await editor.destroy()
    })

    it('leaves out changes that are not reported', async () => {
      const { editor, markdownUpdated, type } = await createEditor()

      type('b', undefined, false)
      type('c', 'agent')
      vi.advanceTimersByTime(200)

      expect(markdownUpdated).toEqual([
        ['abc\n', 'a\n', { origins: ['agent'] }],
      ])
      await editor.destroy()
    })
  })
})
