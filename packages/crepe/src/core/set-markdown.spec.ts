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

  it('drops a markdown that waits for a creation of the editor when it is destroyed', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    // A creation that is started on the editor, not on the builder.
    const creating = builder.editor.create()
    builder.setMarkdown('stale\n')
    await creating
    await builder.destroy()

    await builder.create()
    try {
      expect(builder.getMarkdown()).toBe('a\n')
    } finally {
      await builder.destroy()
    }
  })

  it('drops a markdown that waits for a creation of the editor when the builder recreates it', async () => {
    const builder = new CrepeBuilder({ defaultValue: 'a\n' })
    // A creation that is started on the editor, not on the builder.
    const creating = builder.editor.create()
    builder.setMarkdown('stale\n')
    await creating

    // The recreation destroys that editor first.
    await builder.create()
    try {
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
