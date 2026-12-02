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
