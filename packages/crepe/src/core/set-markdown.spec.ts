import { EditorStatus } from '@milkdown/kit/core'
import { listenerCtx } from '@milkdown/kit/plugin/listener'
import { describe, expect, it, vi } from 'vitest'

import { CrepeBuilder } from './builder'

// jsdom has no IntersectionObserver. A code block waits for one before it
// mounts its editor, so a stub that never fires keeps the block unmounted.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

describe('CrepeBuilder.setMarkdown', () => {
  it('sets the initial content before the editor is created', async () => {
    const builder = new CrepeBuilder({ defaultValue: '# Old\n' })

    expect(builder.setMarkdown('# New\n\ntext\n')).toBe(builder)
    await builder.create()
    try {
      expect(builder.getMarkdown()).toBe('# New\n\ntext\n')
    } finally {
      await builder.destroy()
    }
  })

  it('changes the content after the editor is created', async () => {
    const builder = new CrepeBuilder({ defaultValue: '# Title\n\nold text\n' })
    await builder.create()
    try {
      expect(builder.setMarkdown('# Title\n\nnew text\n')).toBe(builder)
      expect(builder.getMarkdown()).toBe('# Title\n\nnew text\n')
    } finally {
      await builder.destroy()
    }
  })

  it('sets the markdown that is given while the editor is being created', async () => {
    const builder = new CrepeBuilder({ defaultValue: '# Old\n' })
    const creating = builder.create()
    try {
      builder.setMarkdown('# New\n')
      await creating
      expect(builder.getMarkdown()).toBe('# New\n')

      // It was no config: a creation after this one starts from the
      // default value again.
      await builder.create()
      expect(builder.getMarkdown()).toBe('# Old\n')
    } finally {
      await builder.destroy()
    }
  })

  it('applies only the last markdown that is given during the creation', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    const creating = builder.create()
    try {
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      builder.setMarkdown('first\n')
      builder.setMarkdown('second\n')
      await creating
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())

      expect(builder.getMarkdown()).toBe('second\n')
      // The first one never was the content.
      expect(seen).toEqual(['second\n'])
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener that is given while the editor is being created', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    const creating = builder.create()
    try {
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      await creating

      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener that is given when the creation starts', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    // The `OnCreate` callback runs before the plugins are prepared.
    builder.editor.onStatusChange((status) => {
      if (status !== EditorStatus.OnCreate) return
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
    })
    await builder.create()
    try {
      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])

      // It was no config: a creation after this one has no such listener.
      builder.editor.onStatusChange(() => undefined)
      seen.length = 0
      await builder.create()
      builder.setMarkdown('c\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('keeps a markdown that is given once the editor is created over one given during the creation', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    // The `Created` callback runs before `create` comes back.
    builder.editor.onStatusChange((status) => {
      if (status === EditorStatus.Created) builder.setMarkdown('newer\n')
    })
    const creating = builder.create()
    try {
      builder.setMarkdown('older\n')
      await creating
      expect(builder.getMarkdown()).toBe('newer\n')
    } finally {
      await builder.destroy()
    }
  })

  it('keeps a markdown that is given during a recreation to that creation', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    await builder.create()
    try {
      // The recreation destroys the editor first.
      const creating = builder.create()
      builder.setMarkdown('temporary\n')
      await creating
      expect(builder.getMarkdown()).toBe('temporary\n')

      await builder.create()
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener that is given during a recreation to the new editor only', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    await builder.create()
    try {
      const creating = builder.create()
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      await creating
      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])

      seen.length = 0
      await builder.create()
      builder.setMarkdown('c\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('drops what was given for a recreation that a destroy takes back', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    await builder.create()
    try {
      // The recreation destroys the editor first, and waits for that.
      const creating = builder.create()
      builder.setMarkdown('taken back\n')
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      await Promise.all([creating, builder.destroy()])
      expect(builder.editor.status).toBe(EditorStatus.Destroyed)

      builder.setMarkdown('new\n')
      await builder.create()
      expect(builder.getMarkdown()).toBe('new\n')

      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('keeps what is given for a create that comes after the destroy', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    await builder.create()
    try {
      const takenBack = builder.create()
      builder.setMarkdown('taken back\n')
      const destroying = builder.destroy()
      // This one waits for the same teardown, and it is the one to start.
      const creating = builder.create()
      builder.setMarkdown('kept\n')
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      await Promise.all([takenBack, destroying, creating])
      await vi.waitFor(() =>
        expect(builder.editor.status).toBe(EditorStatus.Created)
      )
      expect(builder.getMarkdown()).toBe('kept\n')

      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])
    } finally {
      await builder.destroy()
    }
  })

  it('keeps what is given for a later create when an earlier one fails', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let fails = true
    builder.editor.use(() => async () => async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      if (fails) throw new Error('cleanup failed')
    })
    const seen: string[] = []
    await builder.create()
    try {
      // The recreation destroys the editor first, and that fails.
      const first = builder.create()
      const destroying = builder.destroy()
      const later = builder.create()
      builder.setMarkdown('kept\n')
      builder.on((listener) => {
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
      await expect(first).rejects.toThrow('cleanup failed')
      await Promise.all([destroying, later])
      await vi.waitFor(() =>
        expect(builder.editor.status).toBe(EditorStatus.Created)
      )
      expect(builder.getMarkdown()).toBe('kept\n')

      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])

      // It was no config: a creation after this one starts from the
      // default value again.
      fails = false
      await builder.create()
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      fails = false
      await builder.destroy()
    }
  })

  it('takes a markdown that is given after a destroy as one for a builder that is not created', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    await builder.create()
    try {
      // The recreation waits, and the destroy takes it back.
      const creating = builder.create()
      const destroying = builder.destroy()
      // The call of `create` has not come back yet.
      builder.setMarkdown('after the destroy\n')
      await Promise.all([creating, destroying])

      builder.setMarkdown('new\n')
      await builder.create()
      expect(builder.getMarkdown()).toBe('new\n')
    } finally {
      await builder.destroy()
    }
  })

  it('drops a markdown that was given for a creation that failed', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let fails = true
    builder.editor.use(() => {
      if (fails) throw new Error('create failed')
      return async () => {}
    })
    let retry: Promise<unknown> | undefined
    builder.editor.onStatusChange((status) => {
      if (status === EditorStatus.OnCreate && fails)
        builder.setMarkdown('for the one that fails\n')
      // The next creation is asked for while the first one is cleaned up.
      if (status === EditorStatus.Destroyed && !retry) {
        fails = false
        retry = builder.create()
      }
    })
    try {
      await expect(builder.create()).rejects.toThrow('create failed')
      await retry
      await vi.waitFor(() =>
        expect(builder.editor.status).toBe(EditorStatus.Created)
      )
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('keeps a markdown that is given when the creation after a failed one starts', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let fails = true
    builder.editor.use(() => {
      if (fails) throw new Error('create failed')
      return async () => {}
    })
    let retry: Promise<unknown> | undefined
    builder.editor.onStatusChange((status) => {
      if (status === EditorStatus.OnCreate)
        builder.setMarkdown(fails ? 'for the first\n' : 'for the second\n')
      if (status === EditorStatus.Destroyed && !retry) {
        fails = false
        retry = builder.create()
      }
    })
    try {
      await expect(builder.create()).rejects.toThrow('create failed')
      await retry
      await vi.waitFor(() =>
        expect(builder.editor.status).toBe(EditorStatus.Created)
      )
      expect(builder.getMarkdown()).toBe('for the second\n')
    } finally {
      await builder.destroy()
    }
  })

  it('keeps a markdown from the OnCreate callback of a retry on the editor itself', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let fails = true
    builder.editor.use(() => {
      if (fails) throw new Error('create failed')
      return async () => {}
    })
    builder.editor.onStatusChange((status) => {
      if (status === EditorStatus.OnCreate && !fails)
        builder.setMarkdown('for the retry\n')
    })
    try {
      // Both are started on the editor, not on the builder.
      await expect(builder.editor.create()).rejects.toThrow('create failed')
      fails = false
      await builder.editor.create()
      expect(builder.getMarkdown()).toBe('for the retry\n')
    } finally {
      await builder.destroy()
    }
  })

  it('drops what a plugin gave while it was prepared for a creation that failed', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    let fails = true
    // It is prepared after the plugin of the builder that tracks.
    builder.editor.use(() => {
      if (fails) {
        builder.setMarkdown('for the one that fails\n')
        builder.on((listener) => {
          listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
        })
        throw new Error('create failed')
      }
      return async () => {}
    })
    try {
      // Both are started on the editor, not on the builder.
      await expect(builder.editor.create()).rejects.toThrow('create failed')
      fails = false
      await builder.editor.create()
      expect(builder.getMarkdown()).toBe('a\n')

      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener that a waiting listener registers to the same creation', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    let registered = false
    builder.editor.onStatusChange((status) => {
      if (status !== EditorStatus.OnCreate || registered) return
      registered = true
      // The outer one waits for the listener manager. The inner one is
      // registered when the outer one runs.
      builder.on(() => {
        builder.on((listener) => {
          listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
        })
      })
    })
    await builder.create()
    try {
      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])

      // It was for that creation only.
      seen.length = 0
      await builder.create()
      builder.setMarkdown('c\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener from the OnCreate callback of a create that follows a destroy that failed', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    await builder.create()
    const mounted = vi.fn()
    builder.editor.onStatusChange((status) => {
      // The destroy rejects with this error. The plugins are still
      // cleaned up.
      if (status === EditorStatus.OnDestroy) throw new Error('status failed')
    })
    await expect(builder.destroy()).rejects.toThrow('status failed')

    builder.editor.onStatusChange((status) => {
      if (status === EditorStatus.OnCreate)
        builder.on((listener) => listener.mounted(mounted))
    })
    await builder.create()
    try {
      expect(mounted).toHaveBeenCalledTimes(1)
    } finally {
      builder.editor.onStatusChange(() => undefined)
      await builder.destroy()
    }
  })

  it('keeps a markdown that is given while a creation that failed is cleaned up', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let fails = true
    builder.editor.use(() => {
      if (fails) throw new Error('create failed')
      return async () => {}
    })
    let retry: Promise<unknown> | undefined
    builder.editor.onStatusChange((status) => {
      // It comes in the same turn as the failure, for the next creation.
      if (status === EditorStatus.OnDestroy && fails)
        builder.setMarkdown('for the retry\n')
      if (status === EditorStatus.Destroyed && !retry) {
        fails = false
        retry = builder.create()
      }
    })
    try {
      await expect(builder.create()).rejects.toThrow('create failed')
      await retry
      await vi.waitFor(() =>
        expect(builder.editor.status).toBe(EditorStatus.Created)
      )
      expect(builder.getMarkdown()).toBe('for the retry\n')

      // It was for that creation only.
      await builder.create()
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('attaches a listener that a later plugin gives while it is prepared', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    let given = false
    builder.editor.use(() => {
      if (!given) {
        given = true
        builder.on((listener) => {
          listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
        })
      }
      return async () => {}
    })
    await builder.create()
    try {
      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])

      seen.length = 0
      await builder.create()
      builder.setMarkdown('c\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('sets a markdown that a later plugin gives while it loads', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    let given = false
    builder.editor.use(() => async () => {
      if (given) return
      given = true
      builder.setMarkdown('from a plugin\n')
    })
    await builder.create()
    try {
      expect(builder.getMarkdown()).toBe('from a plugin\n')
      await builder.create()
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('adds a listener from the OnCreate callback of a recreation to the new editor', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    await builder.create()
    const seen: string[] = []
    const mounted: string[] = []
    builder.editor.onStatusChange((status) => {
      if (status !== EditorStatus.OnCreate) return
      builder.on((listener) => {
        listener.beforeMount(() => mounted.push('beforeMount'))
        listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
      })
    })
    try {
      await builder.create()
      // It came before any plugin ran.
      expect(mounted).toEqual(['beforeMount'])
      builder.setMarkdown('b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(seen).toEqual(['b\n'])
    } finally {
      await builder.destroy()
    }
  })

  it('sets the markdown that is given while the editor itself is being created', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    // A creation that is started on the editor, not on the builder.
    const creating = builder.editor.create()
    builder.setMarkdown('new\n')
    await creating
    try {
      expect(builder.getMarkdown()).toBe('new\n')

      // It was no config, and nothing waits: a recreation starts from the
      // default value again.
      await builder.create()
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('reports nothing for a change that stays out of the history', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    const seen: string[] = []
    builder.on((listener) => {
      listener.markdownUpdated((_ctx, markdown) => seen.push(markdown))
    })
    await builder.create()
    try {
      // The trailing plugin appends a paragraph after the list. That is
      // part of the same change.
      builder.setMarkdown('- a\n- b\n', { addToHistory: false })
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      expect(builder.getMarkdown()).toBe('- a\n- b\n')
      expect(seen).toEqual([])
    } finally {
      await builder.destroy()
    }
  })

  it('passes the options to the macro', async () => {
    const builder = new CrepeBuilder({
      defaultValue: 'a\n',
      preserveSource: true,
    })
    const origins: (readonly (string | undefined)[])[] = []
    builder.on((listener) => {
      listener.markdownUpdated((_ctx, _markdown, _prev, info) =>
        origins.push(info.origins)
      )
    })
    await builder.create()
    try {
      builder.setMarkdown('- a\n- b\n', { origin: 'host' })
      expect(builder.getMarkdown()).toBe('- a\n- b\n')
      builder.editor.action((ctx) => ctx.get(listenerCtx).flush())
      // The trailing plugin then adds an empty paragraph after the list, in
      // a transaction that it appends. That one counts for the same origin.
      expect(origins).toEqual([['host']])
    } finally {
      await builder.destroy()
    }
  })
})
