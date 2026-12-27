import type { MilkdownPlugin } from '@milkdown/kit/ctx'

import { ConfigReady, rootAttrsCtx, rootDOMCtx } from '@milkdown/kit/core'
import { describe, expect, test, vi } from 'vitest'

import { createCrepe } from '../__test__/create-crepe'
import { CrepeBuilder } from './builder'
import { onCrepeTheme, useCrepeTheme } from './slice'

const themeOf = (crepe: CrepeBuilder) =>
  crepe.editor.ctx.get(rootDOMCtx).getAttribute('data-crepe-theme')

describe('theme', () => {
  test('is not set by default', async () => {
    const crepe = createCrepe()
    await crepe.create()

    expect(crepe.theme).toBeUndefined()
    expect(useCrepeTheme(crepe.editor.ctx)).toBeUndefined()
    expect(themeOf(crepe)).toBeNull()
  })

  test('is set on the container when the editor is created', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()

    expect(crepe.theme).toBe('nord')
    expect(useCrepeTheme(crepe.editor.ctx)).toBe('nord')
    expect(themeOf(crepe)).toBe('nord')
  })

  test('is set on the container of a builder', async () => {
    const crepe = new CrepeBuilder({ theme: 'frame-dark' })
    await crepe.create()

    expect(themeOf(crepe)).toBe('frame-dark')
    await crepe.destroy()
  })

  test('without a theme, keeps an attribute of the theme that a plugin set', async () => {
    const crepe = createCrepe()
    // A plugin is prepared before the configs run.
    crepe.editor.use((ctx) => {
      ctx.update(rootAttrsCtx, (attrs) => ({
        ...attrs,
        'data-crepe-theme': 'frame',
      }))
      return () => {}
    })
    await crepe.create()

    expect(themeOf(crepe)).toBe('frame')
  })

  test('a plugin reads the theme and its changes once the configs ran', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    const names: Array<string | undefined> = []
    // As in the examples of `useCrepeTheme` and `onCrepeTheme`.
    const plugin: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(ConfigReady)
      names.push(useCrepeTheme(ctx))
      onCrepeTheme(ctx, (name) => names.push(name))
    }
    crepe.editor.use(plugin)
    await crepe.create()
    crepe.setTheme('nord-dark')

    expect(names).toEqual(['nord', 'nord-dark'])
  })

  test('keeps the attributes of the host on the container', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    crepe.editor.config((ctx) => {
      ctx.update(rootAttrsCtx, (attrs) => ({ ...attrs, id: 'note' }))
    })
    await crepe.create()

    const container = crepe.editor.ctx.get(rootDOMCtx)
    expect(container.id).toBe('note')
    expect(container.getAttribute('data-crepe-theme')).toBe('nord')
  })
})

describe('setTheme', () => {
  test('before the creation, sets the theme that the editor starts with', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    expect(crepe.setTheme('nord-dark')).toBe(crepe)
    expect(crepe.theme).toBe('nord-dark')
    await crepe.create()

    expect(useCrepeTheme(crepe.editor.ctx)).toBe('nord-dark')
    expect(themeOf(crepe)).toBe('nord-dark')
  })

  test('after the creation, sets the theme right away', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    crepe.setTheme('classic-dark')

    expect(crepe.theme).toBe('classic-dark')
    expect(useCrepeTheme(crepe.editor.ctx)).toBe('classic-dark')
    expect(themeOf(crepe)).toBe('classic-dark')
  })

  test('after the creation, sets a theme on an editor without one', async () => {
    const crepe = createCrepe()
    await crepe.create()
    crepe.setTheme('frame')

    expect(themeOf(crepe)).toBe('frame')
  })

  test('during the creation, sets the theme of that creation', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    const creating = crepe.create()
    await Promise.resolve()
    crepe.setTheme('nord-dark')
    await creating

    expect(useCrepeTheme(crepe.editor.ctx)).toBe('nord-dark')
    expect(themeOf(crepe)).toBe('nord-dark')
  })

  test('with undefined, takes the attribute off', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    crepe.setTheme(undefined)

    expect(crepe.theme).toBeUndefined()
    expect(useCrepeTheme(crepe.editor.ctx)).toBeUndefined()
    expect(themeOf(crepe)).toBeNull()
  })

  test('takes a theme of the host', async () => {
    const crepe = createCrepe()
    await crepe.create()
    crepe.setTheme('mine')

    expect(themeOf(crepe)).toBe('mine')
  })

  test('is kept after a destroy for the next creation', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    await crepe.destroy()
    crepe.setTheme('frame')

    expect(crepe.theme).toBe('frame')
    await crepe.create()

    expect(useCrepeTheme(crepe.editor.ctx)).toBe('frame')
    expect(themeOf(crepe)).toBe('frame')
  })

  test('is kept when the editor is created again', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    crepe.setTheme('nord-dark')
    await crepe.create()

    expect(themeOf(crepe)).toBe('nord-dark')
  })

  test('tells the watchers of the theme', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const watcher = vi.fn()
    onCrepeTheme(crepe.editor.ctx, watcher)
    crepe.setTheme('nord-dark')
    crepe.setTheme(undefined)

    expect(watcher.mock.calls).toEqual([['nord-dark'], [undefined]])
  })

  test('with the theme that is set, does nothing', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const watcher = vi.fn()
    onCrepeTheme(crepe.editor.ctx, watcher)
    crepe.setTheme('nord')

    expect(watcher).not.toHaveBeenCalled()
  })

  test('a watcher sees the container with the new theme', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const seen: Array<string | null> = []
    onCrepeTheme(crepe.editor.ctx, () => seen.push(themeOf(crepe)))
    crepe.setTheme('nord-dark')

    expect(seen).toEqual(['nord-dark'])
  })

  test('a watcher of the attributes can set the theme again', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const { ctx } = crepe.editor
    let once = true
    ctx.use(rootAttrsCtx).on(() => {
      if (!once) return
      once = false
      crepe.setTheme('frame')
    })
    crepe.setTheme('nord-dark')

    expect(crepe.theme).toBe('frame')
    expect(useCrepeTheme(ctx)).toBe('frame')
    expect(themeOf(crepe)).toBe('frame')
    expect(ctx.get(rootAttrsCtx)['data-crepe-theme']).toBe('frame')
  })

  test('a watcher gets each theme once when another sets it again', async () => {
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const { ctx } = crepe.editor
    onCrepeTheme(ctx, (name) => {
      if (name === 'nord-dark') crepe.setTheme('frame')
    })
    const watcher = vi.fn()
    onCrepeTheme(ctx, watcher)
    crepe.setTheme('nord-dark')

    expect(watcher.mock.calls).toEqual([['frame']])
  })

  test('a watcher that throws does not stop the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const crepe = createCrepe({ theme: 'nord' })
    await crepe.create()
    const watcher = vi.fn()
    onCrepeTheme(crepe.editor.ctx, () => {
      throw new Error('watcher')
    })
    onCrepeTheme(crepe.editor.ctx, watcher)
    crepe.setTheme('nord-dark')

    expect(watcher).toHaveBeenCalledWith('nord-dark')
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})
