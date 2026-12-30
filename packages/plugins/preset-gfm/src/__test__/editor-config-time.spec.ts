import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  ConfigReady,
  defaultValueCtx,
  Editor,
  EditorStatus,
  serializerCtx,
  editorStateCtx,
} from '@milkdown/core'
import { createTimer } from '@milkdown/ctx'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

describe('the time that a config takes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('does not count for the timeouts of the plugins', async () => {
    const editor = Editor.make()
      .config(async (ctx) => {
        // Longer than the timeout of each timer, for example to load the
        // document.
        await sleep(10_000)
        ctx.set(defaultValueCtx, 'loaded\n')
      })
      .use(commonmark)
    const creating = editor.create()

    await vi.advanceTimersByTimeAsync(10_000)
    await creating
    expect(editor.status).toBe(EditorStatus.Created)
    const markdown = editor.action((ctx) =>
      ctx.get(serializerCtx)(ctx.get(editorStateCtx).doc)
    )
    expect(markdown).toBe('loaded\n')
    await editor.destroy()
  })

  it('still counts the time after the configs for a timer that is never done', async () => {
    const NeverReady = createTimer('NeverReady')
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.record(NeverReady)
      return async () => {
        await ctx.wait(ConfigReady)
        await ctx.wait(NeverReady)
      }
    }
    const editor = Editor.make()
      .config(() => sleep(10_000))
      .use(commonmark)
      .use(plugin)
    const creating = editor.create()
    const failed = vi.fn()
    creating.catch(failed)

    await vi.advanceTimersByTimeAsync(10_000 + 2999)
    expect(failed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await expect(creating).rejects.toThrow('Timing NeverReady timeout.')
    expect(editor.status).toBe(EditorStatus.Destroyed)
  })

  it('counts the time again in a create that follows a failed setup', async () => {
    let fails = true
    const NeverReady = createTimer('NeverReady')
    const broken: MilkdownPlugin = (ctx) => {
      if (fails) throw new Error('setup failed')
      ctx.record(NeverReady)
      return async () => {
        await ctx.wait(NeverReady)
      }
    }
    const editor = Editor.make().use(commonmark).use(broken)

    await expect(editor.create()).rejects.toThrow('setup failed')

    fails = false
    const creating = editor.create()
    const failed = vi.fn()
    creating.catch(failed)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(creating).rejects.toThrow('Timing NeverReady timeout.')
  })
})
