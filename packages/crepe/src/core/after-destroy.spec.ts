import { EditorStatus } from '@milkdown/kit/core'
import { listenerCtx } from '@milkdown/kit/plugin/listener'
import { describe, expect, test, vi } from 'vitest'

import { createCrepe } from '../__test__/create-crepe'
import { useCrepeLocale, useCrepeTheme } from './slice'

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

describe('a crepe editor between a destroy and the next create', () => {
  test('has no slice of the editor that was destroyed', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    await crepe.destroy()

    const { ctx } = crepe.editor
    expect(ctx.isInjected(listenerCtx)).toBe(false)
    expect(ctx.isInjected('CrepeThemeCtx')).toBe(false)
    expect(ctx.isInjected('CrepeLocaleCtx')).toBe(false)
    expect(ctx.isInjected('CrepeCtx')).toBe(false)
  })

  test('takes a theme, a locale and a listener for the next create', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    await crepe.destroy()
    expect(crepe.editor.status).toBe(EditorStatus.Destroyed)

    const mounted = vi.fn()
    expect(() => crepe.setTheme('nord-dark')).not.toThrow()
    expect(() => crepe.setLocale({ 'format.bold': 'Strong' })).not.toThrow()
    expect(() =>
      crepe.on((listener) => listener.mounted(mounted))
    ).not.toThrow()

    await crepe.create()
    const { ctx } = crepe.editor
    expect(useCrepeTheme(ctx)).toBe('nord-dark')
    expect(useCrepeLocale(ctx)['format.bold']).toBe('Strong')
    expect(mounted).toHaveBeenCalledTimes(1)
  })

  test('takes a theme and a locale when the host removed their slices', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const { ctx } = crepe.editor
    ctx.remove('CrepeThemeCtx')
    ctx.remove('CrepeLocaleCtx')

    expect(() => crepe.setTheme('nord-dark')).not.toThrow()
    expect(() => crepe.setLocale({ 'format.bold': 'Strong' })).not.toThrow()

    await crepe.destroy()
    await crepe.create()
    expect(useCrepeTheme(ctx)).toBe('nord-dark')
    expect(useCrepeLocale(ctx)['format.bold']).toBe('Strong')
    await crepe.destroy()
  })

  test('can be created and destroyed again and again', async () => {
    const crepe = createCrepe()
    for (let i = 0; i < 3; i++) {
      await crepe.create()
      expect(crepe.getMarkdown()).toBe('')
      await crepe.destroy()
    }
  })
})
