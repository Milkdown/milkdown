import type { MilkdownPlugin } from '@milkdown/ctx'
import type {
  MarkViewConstructor,
  NodeViewConstructor,
} from '@milkdown/prose/view'
import type {
  MarkSchema,
  NodeSchema,
  RemarkPlugin,
} from '@milkdown/transformer'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  inputRulesCtx,
  editorViewOptionsCtx,
  leadingProsePluginsCtx,
  marksCtx,
  markViewCtx,
  nodesCtx,
  nodeViewCtx,
  prosePluginsCtx,
  remarkPluginsCtx,
  SchemaReady,
  schemaTimerCtx,
} from '@milkdown/core'
import { createTimer } from '@milkdown/ctx'
import { commonmark } from '@milkdown/preset-commonmark'
import { InputRule } from '@milkdown/prose/inputrules'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { afterEach, describe, expect, it, vi } from 'vitest'

const create = (plugins: MilkdownPlugin[] = []) =>
  Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, 'text\n'))
    .use(commonmark)
    .use(plugins)
    .create()

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

const never = { match: () => false, runner: () => undefined }
const lateNode = (): [string, NodeSchema] => [
  'late',
  { content: 'text*', group: 'block', toMarkdown: never, parseMarkdown: never },
]
const lateMark = (): [string, MarkSchema] => [
  'late',
  { toMarkdown: never, parseMarkdown: never },
]
const lateRemark: RemarkPlugin = { plugin: () => undefined, options: {} }

describe('a registry after the step that uses it', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  describe('of the schema', () => {
    it('throws for a node that comes after the schema is made', async () => {
      const editor = await create()
      const { ctx } = editor

      expect(() =>
        ctx.update(nodesCtx, (nodes) => [...nodes, lateNode()])
      ).toThrow(
        'Cannot add to "nodes" or change its order: the schema is already made.'
      )
      await editor.destroy()
    })

    it('throws for a node that is put in the list of the registry itself', async () => {
      const editor = await create()
      const { ctx } = editor

      expect(() =>
        ctx.update(nodesCtx, (nodes) => {
          nodes.push(lateNode())
          return nodes
        })
      ).toThrow(
        'Cannot add to "nodes" or change its order: the schema is already made.'
      )
      await editor.destroy()
    })

    it('throws for a mark and for a remark plugin that come late', async () => {
      const editor = await create()
      const { ctx } = editor

      expect(() =>
        ctx.update(marksCtx, (marks) => [...marks, lateMark()])
      ).toThrow('Cannot add to "marks"')
      expect(() =>
        ctx.update(remarkPluginsCtx, (plugins) => [...plugins, lateRemark])
      ).toThrow('Cannot add to "remarkPlugins"')
      await editor.destroy()
    })

    it('throws when the order changes late', async () => {
      const editor = await create()
      const { ctx } = editor

      expect(() =>
        ctx.update(marksCtx, (marks) => [...marks].reverse())
      ).toThrow('Cannot add to "marks" or change its order')
      await editor.destroy()
    })

    it('gives the error to the plugin that is late', async () => {
      const late: MilkdownPlugin = (ctx) => async () => {
        await ctx.wait(SchemaReady)
        ctx.update(nodesCtx, (nodes) => [...nodes, lateNode()])
      }

      await expect(create([late])).rejects.toThrow('Cannot add to "nodes"')
    })

    it('lets a plugin take its item out', async () => {
      const editor = await create()
      const { ctx } = editor

      expect(() =>
        ctx.update(marksCtx, (marks) => marks.slice(1))
      ).not.toThrow()
      await editor.destroy()
    })

    it('takes a node of a plugin that put its timer before the schema', async () => {
      const LateReady = createTimer('LateReady')
      const late: MilkdownPlugin = (ctx) => {
        ctx.record(LateReady)
        ctx.update(schemaTimerCtx, (timers) => [...timers, LateReady])
        return async () => {
          await new Promise((resolve) => setTimeout(resolve, 10))
          ctx.update(nodesCtx, (nodes) => [...nodes, lateNode()])
          ctx.done(LateReady)
        }
      }
      const editor = await create([late])

      expect(viewOf(editor).state.schema.nodes.late).toBeDefined()
      await editor.destroy()
    })
  })

  describe('of the state', () => {
    it('puts a plugin that comes late in the state, one time for many', async () => {
      const editor = await create()
      const view = viewOf(editor)
      const updateState = vi.spyOn(view, 'updateState')
      const first = new Plugin({ key: new PluginKey('FIRST') })
      const second = new Plugin({ key: new PluginKey('SECOND') })

      editor.ctx.update(prosePluginsCtx, (xs) => [...xs, first])
      editor.ctx.update(prosePluginsCtx, (xs) => [...xs, second])
      expect(view.state.plugins).not.toContain(first)

      await Promise.resolve()
      expect(view.state.plugins).toContain(first)
      expect(view.state.plugins).toContain(second)
      expect(updateState).toHaveBeenCalledTimes(1)
      await editor.destroy()
    })

    it('puts a leading plugin that comes late before the other ones', async () => {
      const editor = await create()
      const view = viewOf(editor)
      const leading = new Plugin({ key: new PluginKey('LEADING') })
      const registry = editor.ctx.get(prosePluginsCtx)

      editor.ctx.update(leadingProsePluginsCtx, (xs) => [...xs, leading])
      await Promise.resolve()

      const inState = view.state.plugins
      expect(inState).toContain(leading)
      expect(inState.indexOf(leading)).toBeLessThan(
        inState.indexOf(registry[0]!)
      )
      await editor.destroy()
    })

    it('does not build the state again when a plugin takes its item out', async () => {
      const mine = new Plugin({ key: new PluginKey('MINE') })
      const prose: MilkdownPlugin = (ctx) => async () => {
        await ctx.wait(SchemaReady)
        ctx.update(prosePluginsCtx, (xs) => [...xs, mine])
      }
      const editor = await create([prose])
      const view = viewOf(editor)
      const updateState = vi.spyOn(view, 'updateState')

      editor.ctx.update(prosePluginsCtx, (xs) => xs.filter((x) => x !== mine))
      await Promise.resolve()
      expect(updateState).not.toHaveBeenCalled()
      await editor.destroy()
    })

    it('uses an input rule that comes late', async () => {
      const editor = await create()
      const view = viewOf(editor)
      const rule = new InputRule(/->$/, '→')

      editor.ctx.update(inputRulesCtx, (rules) => [...rules, rule])
      await Promise.resolve()

      const { from, to } = view.state.selection
      view.dispatch(view.state.tr.insertText('-', from, to))
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, view.state.selection.from, view.state.selection.to, '>', () =>
          view.state.tr.insertText('>')
        )
      )
      expect(handled).toBe(true)
      expect(view.state.doc.textContent).toContain('→')
      await editor.destroy()
    })
  })

  describe('of the view', () => {
    it('uses a node view that comes late', async () => {
      const editor = await create()
      const view = viewOf(editor)
      const paragraph = view.state.schema.nodes.paragraph!

      const lateView: NodeViewConstructor = () => {
        const dom = document.createElement('p')
        dom.className = 'late-view'
        return { dom, contentDOM: dom }
      }
      editor.ctx.update(nodeViewCtx, (views) => [
        ...views,
        [paragraph.name, lateView] as [string, NodeViewConstructor],
      ])
      expect(view.dom.querySelector('.late-view')).toBeNull()

      await Promise.resolve()
      expect(view.dom.querySelector('.late-view')?.textContent).toBe('text')
      await editor.destroy()
    })

    const lateStrong: MarkViewConstructor = () => {
      const dom = document.createElement('strong')
      dom.className = 'late-mark'
      return { dom, contentDOM: dom }
    }
    const addLateStrong = (editor: Editor) =>
      editor.ctx.update(markViewCtx, (views) => [
        ...views,
        ['strong', lateStrong] as [string, MarkViewConstructor],
      ])

    it('keeps a node view that the host gave to the view', async () => {
      const editor = await Editor.make()
        .config((ctx) => ctx.set(defaultValueCtx, '**text**\n'))
        .use(commonmark)
        .create()
      const view = viewOf(editor)
      const hostView: NodeViewConstructor = () => {
        const dom = document.createElement('p')
        dom.className = 'host-view'
        return { dom, contentDOM: dom }
      }
      view.setProps({ nodeViews: { paragraph: hostView } })
      expect(view.dom.querySelector('.host-view')).not.toBeNull()

      addLateStrong(editor)
      await Promise.resolve()
      expect(view.dom.querySelector('.late-mark')).not.toBeNull()
      expect(view.dom.querySelector('.host-view')).not.toBeNull()
      await editor.destroy()
    })

    it('uses a mark view that comes late when the options have node views', async () => {
      const editor = await Editor.make()
        .config((ctx) => {
          ctx.set(defaultValueCtx, '**text**\n')
          ctx.set(editorViewOptionsCtx, { nodeViews: {} })
        })
        .use(commonmark)
        .create()
      const view = viewOf(editor)

      addLateStrong(editor)
      await Promise.resolve()
      expect(view.dom.querySelector('.late-mark')?.textContent).toBe('text')
      await editor.destroy()
    })
  })
})
