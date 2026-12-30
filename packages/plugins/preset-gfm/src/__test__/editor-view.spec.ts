import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { NodeViewConstructor } from '@milkdown/prose/view'

import {
  defaultValueCtx,
  Editor,
  editorStateCtx,
  EditorStatus,
  editorViewCtx,
  editorViewOptionsCtx,
  nodeViewCtx,
  rootCtx,
  rootDOMCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { Plugin } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const markdown = 'First paragraph\n\nSecond paragraph\n'

const withMarkdown = (ctx: Ctx) => {
  ctx.set(defaultValueCtx, markdown)
}

describe('editor view', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('creates a view in the body by default', async () => {
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .create()

    editor.action((ctx) => {
      expect(ctx.get(rootCtx)).toBeNull()

      const view = ctx.get(editorViewCtx)
      expect(view.state).toBe(ctx.get(editorStateCtx))
      expect(view.dom.classList.contains('editor')).toBe(true)

      const container = ctx.get(rootDOMCtx)
      expect(container.className).toBe('milkdown')
      expect(container.parentElement).toBe(document.body)
      expect(container.contains(view.dom)).toBe(true)
    })
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await editor.destroy()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('creates a view in the root', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)

    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .config((ctx) => {
        ctx.set(rootCtx, root)
      })
      .create()

    expect(root.querySelector('.milkdown .editor')).not.toBeNull()
    await editor.destroy()
  })

  it('creates no view and no element when the view is disabled', async () => {
    const editor = await Editor.make()
      .enableView(false)
      .config(withMarkdown)
      .use(commonmark)
      .create()

    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.body.childElementCount).toBe(0)
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.get(serializerCtx)(ctx.get(editorStateCtx).doc)).toBe(markdown)
    })

    await editor.destroy()
  })

  it('reads the flag when the editor is created', async () => {
    const editor = Editor.make().config(withMarkdown).use(commonmark)
    editor.enableView(false)
    await editor.create()
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
    })

    editor.enableView()
    await editor.create()
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(true)
    })
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await editor.destroy()
  })
})

describe('editor view after a destroy', () => {
  it('does not throw for a transaction that comes late', async () => {
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .create()
    const view = editor.ctx.get(editorViewCtx)

    await editor.destroy()

    // A debounced callback or an animation frame can dispatch after the
    // editor is destroyed.
    const { state } = view
    expect(() => view.dispatch(state.tr.insertText('a', 1))).not.toThrow()
    expect(view.state).toBe(state)
  })

  it('drops a late transaction when the view failed to destroy', async () => {
    const failing = $prose(
      () =>
        new Plugin({
          view: () => ({
            destroy: () => {
              throw new Error('plugin view failed')
            },
          }),
        })
    )
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(failing)
      .create()
    const view = editor.ctx.get(editorViewCtx)

    await expect(editor.destroy()).rejects.toThrow('plugin view failed')

    expect(() => view.dispatch(view.state.tr.insertText('a', 1))).not.toThrow()
  })
})

describe('editor view after a failed destroy', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('removes the view, and a create without a view has none', async () => {
    const failing: MilkdownPlugin = () => async () => () => {
      throw new Error('cleanup failed')
    }
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(failing)
      .create()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await expect(editor.destroy()).rejects.toThrow('cleanup failed')
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(editor.ctx.isInjected(editorViewCtx)).toBe(false)

    await editor.remove(failing)
    await editor.enableView(false).create()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.get(serializerCtx)(ctx.get(editorStateCtx).doc)).toBe(markdown)
    })

    await editor.destroy()
  })

  it('destroys the editor when a node view fails to destroy', async () => {
    let destroys = 0
    const editor = await Editor.make()
      .config(withMarkdown)
      .config((ctx) => {
        const failing: NodeViewConstructor = () => {
          const dom = document.createElement('p')
          return {
            dom,
            contentDOM: dom,
            destroy: () => {
              destroys += 1
              // The first paragraph is fine, the second one fails.
              if (destroys > 1) throw new Error('node view failed')
            },
          }
        }
        ctx.update(nodeViewCtx, (views) =>
          views.concat([['paragraph', failing]])
        )
      })
      .use(commonmark)
      .create()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    await expect(editor.destroy()).rejects.toThrow('node view failed')
    // No node view is destroyed twice.
    expect(destroys).toBe(2)
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(editor.ctx.isInjected(editorViewCtx)).toBe(false)
    expect(editor.ctx.isInjected(schemaCtx)).toBe(false)

    // The editor can be created again.
    await editor.enableView(false).create()
    expect(editor.status).toBe(EditorStatus.Created)
    await editor.destroy()
  })

  it('takes the editor out of the page when a plugin view fails to destroy', async () => {
    const destroyed: string[] = []
    const pluginWithView = (name: string, fails: boolean) =>
      $prose(
        () =>
          new Plugin({
            view: () => ({
              destroy: () => {
                destroyed.push(name)
                if (fails) throw new Error(`${name} failed`)
              },
            }),
          })
      )
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(pluginWithView('first', true))
      .use(pluginWithView('second', false))
      .use(pluginWithView('third', true))
      .create()
    const view = editor.ctx.get(editorViewCtx)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    // The first error in time is the one to report.
    await expect(editor.destroy()).rejects.toThrow('third failed')
    // Every plugin view is destroyed once, the last one first.
    expect(destroyed).toEqual(['third', 'second', 'first'])
    expect(view.isDestroyed).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.querySelectorAll('.editor')).toHaveLength(0)
    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('goes on when a plugin view takes the editor out of the page and fails', async () => {
    const destroyed: string[] = []
    const first = $prose(
      () =>
        new Plugin({
          view: () => ({ destroy: () => void destroyed.push('first') }),
        })
    )
    const last = $prose(
      () =>
        new Plugin({
          view: (view) => ({
            destroy: () => {
              view.dom.remove()
              throw new Error('last failed')
            },
          }),
        })
    )
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(first)
      .use(last)
      .create()
    const view = editor.ctx.get(editorViewCtx)

    await expect(editor.destroy()).rejects.toThrow('last failed')
    expect(destroyed).toEqual(['first'])
    expect(view.isDestroyed).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('destroys the views of the plugins of the view options', async () => {
    const destroyed: string[] = []
    const direct = (name: string) =>
      new Plugin({
        view: () => ({
          destroy: () => {
            destroyed.push(name)
            throw new Error(`${name} failed`)
          },
        }),
      })
    const editor = await Editor.make()
      .config(withMarkdown)
      .config((ctx) => {
        ctx.set(editorViewOptionsCtx, {
          plugins: [direct('first'), direct('second')],
        })
      })
      .use(commonmark)
      .create()
    const view = editor.ctx.get(editorViewCtx)

    await expect(editor.destroy()).rejects.toThrow('second failed')
    expect(destroyed).toEqual(['second', 'first'])
    expect(view.isDestroyed).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.querySelectorAll('.editor')).toHaveLength(0)
  })

  it('goes on when the plugins of the view were replaced', async () => {
    const destroyed: string[] = []
    let failing = false
    const pluginWithView = (name: string, fails: boolean) =>
      $prose(
        () =>
          new Plugin({
            view: () => ({
              destroy: () => {
                destroyed.push(name)
                if (fails && failing) throw new Error(`${name} failed`)
              },
            }),
          })
      )
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(pluginWithView('first', false))
      .use(pluginWithView('second', true))
      .create()
    const view = editor.ctx.get(editorViewCtx)
    // The plugin views are all made again.
    view.setProps({ plugins: [] })
    destroyed.length = 0
    failing = true

    await expect(editor.destroy()).rejects.toThrow('second failed')
    expect(destroyed).toEqual(['second', 'first'])
    expect(view.isDestroyed).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.querySelectorAll('.editor')).toHaveLength(0)
  })

  it('goes on when a plugin was put before the plugins of the view', async () => {
    const destroyed: string[] = []
    let failing = false
    const extra = new Plugin({
      view: () => ({
        destroy: () => {
          destroyed.push('extra')
          if (failing) throw new Error('extra failed')
        },
      }),
    })
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .create()
    const view = editor.ctx.get(editorViewCtx)
    view.setProps({ plugins: [extra, ...(view.props.plugins ?? [])] })
    destroyed.length = 0
    failing = true

    await expect(editor.destroy()).rejects.toThrow('extra failed')
    expect(destroyed).toEqual(['extra'])
    expect(view.isDestroyed).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
    expect(document.querySelectorAll('.editor')).toHaveLength(0)
  })

  it('reports the error of the view, not one of the status callback', async () => {
    const failing = $prose(
      () =>
        new Plugin({
          view: () => ({
            destroy: () => {
              throw new Error('plugin view failed')
            },
          }),
        })
    )
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(failing)
      .create()
    editor.onStatusChange((status) => {
      if (status === EditorStatus.Destroyed) throw new Error('callback failed')
    })

    await expect(editor.destroy()).rejects.toThrow('plugin view failed')
    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('lets every plugin cleanup end before the internal cleanup', async () => {
    const failing: MilkdownPlugin = () => async () => () => {
      throw new Error('cleanup failed')
    }
    let schemaWasThere = false
    const slow: MilkdownPlugin = (ctx) => async () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      schemaWasThere = ctx.isInjected(schemaCtx)
    }
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(failing)
      .use(slow)
      .create()

    await expect(editor.destroy()).rejects.toThrow('cleanup failed')
    expect(schemaWasThere).toBe(true)
    expect(editor.ctx.isInjected(schemaCtx)).toBe(false)
  })

  it('has no view slices without a view after a failed create with one', async () => {
    const failing = () => {
      throw new Error('config failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .config(failing)
      .use(commonmark)

    vi.useFakeTimers()
    try {
      const created = expect(editor.create()).rejects.toThrow('config failed')
      await vi.runAllTimersAsync()
      await created
    } finally {
      vi.useRealTimers()
    }

    await editor.removeConfig(failing).enableView(false).create()
    editor.action((ctx) => {
      expect(ctx.isInjected(editorViewCtx)).toBe(false)
      expect(ctx.isInjected(rootDOMCtx)).toBe(false)
    })

    await editor.destroy()
  })
})

describe('editor that is created while it is destroyed', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  // A plugin with a cleanup that ends when `release` is called.
  const slowCleanup = () => {
    let release = () => {}
    const plugin: MilkdownPlugin = () => async () => () =>
      new Promise<void>((resolve) => {
        release = resolve
      })
    return { plugin, release: () => release() }
  }

  it('waits for the destroy to end', async () => {
    const slow = slowCleanup()
    const statuses: EditorStatus[] = []
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .create()
    editor.onStatusChange((status) => statuses.push(status))

    const destroying = editor.destroy()
    const creating = editor.create()
    await new Promise((resolve) => setTimeout(resolve, 10))
    // The create has not started: the old view is still there.
    expect(statuses).toEqual([EditorStatus.OnDestroy])
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    slow.release()
    await destroying
    await creating

    expect(statuses).toEqual([
      EditorStatus.OnDestroy,
      EditorStatus.Destroyed,
      EditorStatus.OnCreate,
      EditorStatus.Created,
    ])
    expect(editor.ctx.isInjected(editorViewCtx)).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    // The cleanups of the new create are there to run.
    const destroyingAgain = editor.destroy()
    slow.release()
    await destroyingAgain
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(editor.ctx.isInjected(schemaCtx)).toBe(false)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('creates once when it is asked twice', async () => {
    const slow = slowCleanup()
    let created = 0
    const counter: MilkdownPlugin = () => async () => {
      created += 1
    }
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(counter)
      .create()
    expect(created).toBe(1)

    const destroying = editor.destroy()
    const creating = [editor.create(), editor.create()]
    slow.release()
    await destroying
    await Promise.all(creating)
    // The second one comes back while the first one still creates.
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.Created))

    expect(created).toBe(2)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    const destroyingAgain = editor.destroy()
    slow.release()
    await destroyingAgain
  })

  it('creates after a destroy that fails', async () => {
    const failing: MilkdownPlugin = () => async () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      throw new Error('cleanup failed')
    }
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(failing)
      .create()

    const destroying = editor.destroy()
    const creating = editor.create()

    // The error is for the one that asked for the destroy.
    await expect(destroying).rejects.toThrow('cleanup failed')
    await creating
    expect(editor.status).toBe(EditorStatus.Created)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)
  })

  it('waits when a status callback asks for the create', async () => {
    const slow = slowCleanup()
    const statuses: EditorStatus[] = []
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .create()

    let creating: Promise<Editor> | undefined
    editor.onStatusChange((status) => {
      statuses.push(status)
      if (status === EditorStatus.OnDestroy && !creating)
        creating = editor.create()
    })

    const destroying = editor.destroy()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(statuses).toEqual([EditorStatus.OnDestroy])

    slow.release()
    await destroying
    await creating

    expect(statuses).toEqual([
      EditorStatus.OnDestroy,
      EditorStatus.Destroyed,
      EditorStatus.OnCreate,
      EditorStatus.Created,
    ])
    expect(editor.ctx.isInjected(editorViewCtx)).toBe(true)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    const destroyingAgain = editor.destroy()
    slow.release()
    await destroyingAgain
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('does not create when a destroy is asked for after the create', async () => {
    const slow = slowCleanup()
    const statuses: EditorStatus[] = []
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .create()
    editor.onStatusChange((status) => statuses.push(status))

    const destroying = editor.destroy()
    const creating = editor.create()
    // The one that asked for the create went away before it started.
    const destroyingAgain = editor.destroy()
    slow.release()
    await Promise.all([destroying, creating, destroyingAgain])
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(statuses).toEqual([EditorStatus.OnDestroy, EditorStatus.Destroyed])
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)

    // A create that is asked for after that starts as usual.
    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)
  })

  // A plugin that counts how often it is loaded.
  const counting = () => {
    const count = { loaded: 0 }
    const plugin: MilkdownPlugin = () => async () => {
      count.loaded += 1
    }
    return { plugin, count }
  }

  it('creates once when a second create comes while the first one destroys', async () => {
    const slow = slowCleanup()
    const counter = counting()
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(counter.plugin)
      .create()

    // The first one destroys the created editor itself.
    const creating = [editor.create(), editor.create()]
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))
    slow.release()
    await Promise.all(creating)
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.Created))
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(counter.count.loaded).toBe(2)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)

    const destroying = editor.destroy()
    slow.release()
    await destroying
  })

  it('does not start a create that was taken back when a later one waits', async () => {
    const slow = slowCleanup()
    const failing = { on: false }
    const mayFail: MilkdownPlugin = () => async () => {
      if (failing.on) throw new Error('create failed')
    }
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(mayFail)
      .create()

    const destroying = editor.destroy()
    const takenBack = editor.create()
    await editor.destroy()
    const later = editor.create()
    failing.on = true
    slow.release()
    await destroying

    // The error is for the create that started, not for the other one.
    await expect(takenBack).resolves.toBe(editor)
    const rejected = expect(later).rejects.toThrow('create failed')
    // The create that failed cleans up the plugins that did load.
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))
    slow.release()
    await rejected
    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('destroys when the create ends, without a timer', async () => {
    const editor = Editor.make().config(withMarkdown).use(commonmark)
    const statuses: EditorStatus[] = []
    editor.onStatusChange((status) => statuses.push(status))

    vi.useFakeTimers()
    try {
      const creating = editor.create()
      const destroying = editor.destroy()
      // No timer runs here: the destroy waits for the create itself.
      await creating
      await destroying
    } finally {
      vi.useRealTimers()
    }

    expect(statuses).toEqual([
      EditorStatus.OnCreate,
      EditorStatus.Created,
      EditorStatus.OnDestroy,
      EditorStatus.Destroyed,
    ])
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('stays when a create is asked for after a destroy, while it is created', async () => {
    const editor = Editor.make().config(withMarkdown).use(commonmark)
    const statuses: EditorStatus[] = []
    editor.onStatusChange((status) => statuses.push(status))

    const creating = editor.create()
    const destroying = editor.destroy()
    const creatingAgain = editor.create()
    await Promise.all([creating, destroying, creatingAgain])
    await new Promise((resolve) => setTimeout(resolve, 80))

    expect(statuses).toEqual([EditorStatus.OnCreate, EditorStatus.Created])
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)
    await editor.destroy()
  })

  it('destroys once when two destroys wait for the create', async () => {
    const editor = Editor.make().config(withMarkdown).use(commonmark)
    const statuses: EditorStatus[] = []
    editor.onStatusChange((status) => statuses.push(status))

    const creating = editor.create()
    await Promise.all([creating, editor.destroy(), editor.destroy()])
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.Destroyed))

    expect(statuses).toEqual([
      EditorStatus.OnCreate,
      EditorStatus.Created,
      EditorStatus.OnDestroy,
      EditorStatus.Destroyed,
    ])
  })

  it('waits for the create when a plugin is removed', async () => {
    const extra: MilkdownPlugin = () => async () => {}
    const editor = Editor.make().config(withMarkdown).use(commonmark).use(extra)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers()
    try {
      const creating = editor.create()
      const removing = editor.remove(extra)
      await creating
      await removing
    } finally {
      vi.useRealTimers()
      warn.mockRestore()
    }
    expect(editor.status).toBe(EditorStatus.Created)
  })

  it('waits for the cleanup of a create that fails', async () => {
    const slow = slowCleanup()
    const failing: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      throw new Error('create failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(failing)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const creating = editor.create()
    const ended: string[] = []
    const destroying = editor.destroy().then(() => ended.push('destroy'))
    const removing = editor.remove(failing).then(() => ended.push('remove'))
    const rejected = expect(creating).rejects.toThrow('create failed')

    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))
    await new Promise((resolve) => setTimeout(resolve, 10))
    // The cleanup of the plugins that did load still runs.
    expect(ended).toEqual([])

    slow.release()
    await Promise.all([rejected, destroying, removing])
    warn.mockRestore()
    expect(ended).toEqual(['destroy', 'remove'])
    expect(editor.status).toBe(EditorStatus.Destroyed)

    // The next create is not held up by the one that failed.
    await editor.remove(slow.plugin)
    await expect(editor.create()).resolves.toBe(editor)
    expect(editor.status).toBe(EditorStatus.Created)
    await editor.destroy()
  })

  it('gives way to a create that is asked for while a failed create is cleaned up', async () => {
    const slow = slowCleanup()
    let fails = true
    const failing: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      if (fails) throw new Error('create failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(failing)

    const ended: string[] = []
    const rejected = expect(editor.create()).rejects.toThrow('create failed')
    const destroying = editor.destroy().then(() => ended.push('destroy'))
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))

    fails = false
    const creating = editor.create().then(() => ended.push('create'))
    slow.release()
    await Promise.all([rejected, destroying, creating])

    // The destroy does not wait for the create that took its place.
    expect(ended).toEqual(['destroy', 'create'])
    expect(editor.status).toBe(EditorStatus.Created)

    const destroyingAgain = editor.destroy()
    slow.release()
    await destroyingAgain
  })

  it('gives way to a later create also when a destroy follows that create', async () => {
    const slow = slowCleanup()
    let fails = true
    const failing: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      if (fails) throw new Error('create failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(failing)

    const ended: string[] = []
    const rejected = expect(editor.create()).rejects.toThrow('create failed')
    const first = editor.destroy().then(() => ended.push('first destroy'))
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))

    fails = false
    let second: Promise<unknown> | undefined
    editor.onStatusChange((status) => {
      if (status === EditorStatus.OnCreate && !second)
        second = editor.destroy().then(() => ended.push('second destroy'))
    })
    const creating = editor.create().then(() => ended.push('create'))
    slow.release()
    await Promise.all([rejected, first, creating])
    // The second destroy is the one that destroys the editor.
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))
    slow.release()
    await second

    expect(ended).toEqual(['first destroy', 'create', 'second destroy'])
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('does not recreate when a destroy is asked for in the meantime', async () => {
    const slow = slowCleanup()
    const counter = counting()
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(slow.plugin)
      .use(counter.plugin)
      .create()

    const creating = editor.create()
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.OnDestroy))
    const destroying = editor.destroy()
    slow.release()
    await Promise.all([creating, destroying])
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(counter.count.loaded).toBe(1)
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })
})

describe('editor whose plugin waits for the editor itself', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('gives up a create that a cleanup waits for', async () => {
    let editor: Editor | undefined
    const waits: MilkdownPlugin = () => async () => async () => {
      // The create waits for the teardown, which waits for this cleanup.
      await editor!.create()
    }
    editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(waits)
      .create()

    vi.useFakeTimers()
    const destroying = editor.destroy()
    const rejected = expect(destroying).rejects.toMatchObject({
      code: 'lifecycleWaitTimeout',
    })
    await vi.advanceTimersByTimeAsync(10_000)
    await rejected

    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('gives up a destroy that the cleanup of a failed create waits for', async () => {
    let destroying: Promise<unknown> | undefined
    const waits: MilkdownPlugin = () => async () => async () => {
      await destroying
    }
    const failing: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      throw new Error('create failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(waits)
      .use(failing)

    vi.useFakeTimers()
    const created = expect(editor.create()).rejects.toThrow('create failed')
    destroying = editor.destroy()
    const destroyed = expect(destroying).rejects.toMatchObject({
      code: 'lifecycleWaitTimeout',
    })
    await vi.advanceTimersByTimeAsync(10_010)
    await Promise.all([created, destroyed])

    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('gives up a remove that the cleanup of a failed create waits for', async () => {
    let removing: Promise<unknown> | undefined
    const waits: MilkdownPlugin = () => async () => async () => {
      await removing
    }
    const failing: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      throw new Error('create failed')
    }
    const editor = Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .use(waits)
      .use(failing)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers()
    const created = expect(editor.create()).rejects.toThrow('create failed')
    removing = editor.remove(waits)
    const removed = expect(removing).rejects.toMatchObject({
      code: 'lifecycleWaitTimeout',
    })
    await vi.advanceTimersByTimeAsync(10_010)
    await Promise.all([created, removed])
    warn.mockRestore()

    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('still destroys when a create ends after the destroy gave up', async () => {
    // A create that is slow, with no plugin that waits for the editor.
    const slow: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 11_000))
    }
    const editor = Editor.make().config(withMarkdown).use(commonmark).use(slow)

    vi.useFakeTimers()
    const creating = editor.create()
    const destroyed = expect(editor.destroy()).rejects.toMatchObject({
      code: 'lifecycleWaitTimeout',
    })
    await vi.advanceTimersByTimeAsync(10_000)
    await destroyed
    expect(editor.status).toBe(EditorStatus.OnCreate)

    await vi.advanceTimersByTimeAsync(1_000)
    await creating
    await vi.waitFor(() => expect(editor.status).toBe(EditorStatus.Destroyed))
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)
  })

  it('still removes when a create ends after the remove gave up', async () => {
    let cleaned = 0
    const slow: MilkdownPlugin = () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 11_000))
      return () => {
        cleaned += 1
      }
    }
    const editor = Editor.make().config(withMarkdown).use(commonmark).use(slow)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers()
    const creating = editor.create()
    const removed = expect(editor.remove(slow)).rejects.toMatchObject({
      code: 'lifecycleWaitTimeout',
    })
    await vi.advanceTimersByTimeAsync(10_000)
    await removed
    await vi.advanceTimersByTimeAsync(1_000)
    await creating
    warn.mockRestore()

    await vi.waitFor(() => expect(cleaned).toBe(1))
    expect(editor.status).toBe(EditorStatus.Created)
    vi.useRealTimers()
    await editor.destroy()
    expect(cleaned).toBe(1)
  })

  it('leaves no timer behind when the wait ends in time', async () => {
    const editor = await Editor.make()
      .config(withMarkdown)
      .use(commonmark)
      .create()

    vi.useFakeTimers()
    const destroying = editor.destroy()
    const creating = editor.create()
    await destroying
    await creating
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()

    await editor.destroy()
  })
})

describe('editor that uses a plugin again', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  const spyPlugin = () => {
    const log: string[] = []
    const plugin: MilkdownPlugin = () => {
      log.push('prepare')
      return async () => {
        log.push('load')
        return () => {
          log.push('cleanup')
        }
      }
    }
    return { log, plugin }
  }

  it('runs the cleanup of the plugin when it is destroyed', async () => {
    const { log, plugin } = spyPlugin()
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    editor.use(plugin)
    expect(log).toEqual(['prepare', 'load'])

    await editor.destroy()
    expect(log).toEqual(['prepare', 'load', 'cleanup'])
  })

  it('runs the cleanup of the plugin when the plugin is removed', async () => {
    const { log, plugin } = spyPlugin()
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    editor.use(plugin)
    await editor.remove(plugin)
    expect(log).toEqual(['prepare', 'load', 'cleanup'])

    await editor.destroy()
  })

  it('loads the plugin one time when it is created again', async () => {
    const { log, plugin } = spyPlugin()
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    editor.use(plugin)
    await editor.create()
    expect(log).toEqual(['prepare', 'load', 'cleanup', 'prepare', 'load'])

    await editor.destroy()
  })

  it('keeps the value of a slice of the plugin', async () => {
    const slice = $ctx('default', 'usedAgainSlice')
    const editor = await Editor.make().use(commonmark).use(slice).create()
    editor.ctx.set(slice.key, 'configured')

    editor.use(slice)
    expect(editor.ctx.get(slice.key)).toBe('configured')

    await editor.destroy()
  })

  it('prepares a plugin one time when it is used two times', async () => {
    const { log, plugin } = spyPlugin()
    const editor = await Editor.make().use(commonmark).create()

    editor.use(plugin).use([plugin, plugin])
    expect(log).toEqual(['prepare'])

    await editor.create()
    expect(log).toEqual(['prepare', 'prepare', 'load'])

    await editor.destroy()
    expect(log).toEqual(['prepare', 'prepare', 'load', 'cleanup'])
  })

  it('uses a plugin again after the plugin is removed', async () => {
    const { log, plugin } = spyPlugin()
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    await editor.remove(plugin)
    editor.use(plugin)
    await editor.create()
    expect(log).toEqual([
      'prepare',
      'load',
      'cleanup',
      'prepare',
      'prepare',
      'load',
    ])

    await editor.destroy()
  })
})
