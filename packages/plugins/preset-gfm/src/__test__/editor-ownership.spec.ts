import type { MilkdownPlugin } from '@milkdown/ctx'

import { Editor, EditorStatus, editorViewCtx, schemaCtx } from '@milkdown/core'
import { createSlice, createTimer } from '@milkdown/ctx'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('slices and timers that a plugin leaves in the ctx', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('removes what a plugin injected in its setup and did not remove', async () => {
    const leftCtx = createSlice(0, 'left')
    const LeftReady = createTimer('LeftReady')
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1).record(LeftReady)
      return () => {
        ctx.done(LeftReady)
      }
    }
    const editor = await Editor.make().use(commonmark).use(plugin).create()
    expect(editor.ctx.get(leftCtx)).toBe(1)

    await editor.destroy()
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)
    expect(editor.ctx.isRecorded(LeftReady)).toBe(false)

    // The second create does not find the slice of the first one.
    await editor.create()
    expect(editor.ctx.get(leftCtx)).toBe(1)
    await editor.destroy()
  })

  it('removes what a config injected', async () => {
    const leftCtx = createSlice(0, 'left')
    const editor = await Editor.make()
      .config((ctx) => {
        ctx.inject(leftCtx, 1)
      })
      .use(commonmark)
      .create()
    expect(editor.ctx.get(leftCtx)).toBe(1)

    await editor.destroy()
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)

    await editor.create()
    expect(editor.ctx.get(leftCtx)).toBe(1)
    await editor.destroy()
  })

  it('keeps a slice that is injected after the setup', async () => {
    const lateCtx = createSlice(0, 'late')
    const plugin: MilkdownPlugin = (ctx) => async () => {
      await Promise.resolve()
      ctx.inject(lateCtx, 1)
    }
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    await editor.destroy()
    // It has no owner. The code that injected it must remove it.
    expect(editor.ctx.get(lateCtx)).toBe(1)
    editor.ctx.remove(lateCtx)
  })

  it('keeps a slice that is injected from outside of a plugin', async () => {
    const outerCtx = createSlice(0, 'outer')
    const editor = Editor.make().use(commonmark)
    editor.ctx.inject(outerCtx, 1)
    await editor.create()

    await editor.destroy()
    expect(editor.ctx.get(outerCtx)).toBe(1)
  })

  it('lets the cleanup of a plugin read the slice of another plugin', async () => {
    const ownedCtx = createSlice(0, 'owned')
    const owner: MilkdownPlugin = (ctx) => {
      ctx.inject(ownedCtx, 1)
      return () => {}
    }
    const seen: unknown[] = []
    const reader: MilkdownPlugin = (ctx) => () => async () => {
      await Promise.resolve()
      seen.push(ctx.get(ownedCtx), ctx.get(schemaCtx).topNodeType.name)
    }
    const editor = await Editor.make()
      .use(commonmark)
      .use(reader)
      .use(owner)
      .create()

    await editor.destroy()
    expect(seen).toEqual([1, 'doc'])
    expect(editor.ctx.isInjected(ownedCtx)).toBe(false)
  })

  it('removes the slices of a plugin when the plugin is removed', async () => {
    const leftCtx = createSlice(0, 'left')
    const otherCtx = createSlice(0, 'other')
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      return () => {}
    }
    const other: MilkdownPlugin = (ctx) => {
      ctx.inject(otherCtx, 2)
      return () => {}
    }
    const editor = await Editor.make()
      .use(commonmark)
      .use(plugin)
      .use(other)
      .create()

    await editor.remove(plugin)
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)
    expect(editor.ctx.get(otherCtx)).toBe(2)

    // The plugin can be used again in the editor that runs.
    editor.use(plugin)
    expect(editor.ctx.get(leftCtx)).toBe(1)
    await editor.destroy()
  })

  it('keeps what a plugin injects when it is used again while its cleanup runs', async () => {
    const leftCtx = createSlice(0, 'left')
    let endCleanup = () => {}
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      return () => () =>
        new Promise<void>((resolve) => {
          endCleanup = resolve
        })
    }
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    const removed = editor.remove(plugin)
    await Promise.resolve()
    editor.ctx.remove(leftCtx)
    editor.use(plugin)
    expect(editor.ctx.get(leftCtx)).toBe(1)

    endCleanup()
    await removed
    // The slice is the one of the second preparation.
    expect(editor.ctx.get(leftCtx)).toBe(1)
    await editor.destroy()
  })

  it('lets a cleanup of a removal read its slice when a destroy starts', async () => {
    const leftCtx = createSlice(0, 'left')
    let endCleanup = () => {}
    let read: number | undefined
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      return () => async () => {
        await new Promise<void>((resolve) => {
          endCleanup = resolve
        })
        read = ctx.get(leftCtx)
      }
    }
    const editor = await Editor.make().use(commonmark).use(plugin).create()

    const removed = editor.remove(plugin)
    await Promise.resolve()
    const destroyed = editor.destroy()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(editor.status).toBe(EditorStatus.OnDestroy)

    endCleanup()
    await removed
    await destroyed
    expect(read).toBe(1)
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)
  })

  it('keeps the slice of a removal for the cleanups of a destroy', async () => {
    const leftCtx = createSlice(0, 'left')
    let endRemoval = () => {}
    let endCleanup = () => {}
    let read: number | undefined
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      return () => () =>
        new Promise<void>((resolve) => {
          endRemoval = resolve
        })
    }
    const reader: MilkdownPlugin = (ctx) => () => async () => {
      await new Promise<void>((resolve) => {
        endCleanup = resolve
      })
      read = ctx.get(leftCtx)
    }
    const editor = await Editor.make()
      .use(commonmark)
      .use(plugin)
      .use(reader)
      .create()

    const removed = editor.remove(plugin)
    await Promise.resolve()
    const destroyed = editor.destroy()
    await new Promise((resolve) => setTimeout(resolve, 0))

    endRemoval()
    await removed
    endCleanup()
    await destroyed
    expect(read).toBe(1)
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)
  })

  it('inspects the plugins after a slice that one of them used is gone', async () => {
    const leftCtx = createSlice(0, 'left')
    const LeftReady = createTimer('LeftReady')
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1).record(LeftReady)
      return () => {
        ctx.done(LeftReady)
      }
    }
    const reader: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(LeftReady)
      ctx.get(leftCtx)
    }
    reader.meta = { displayName: 'reader', package: 'test' }
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(plugin)
      .use(reader)
      .create()
    const slices = () => editor.inspect().slices.map((x) => x.name)
    const timers = () => editor.inspect().timers.map((x) => x.name)
    const inspectReader = () =>
      editor.inspect().plugins.find((x) => x.meta?.displayName === 'reader')
    expect(inspectReader()?.consumed).toContain('left')
    expect(inspectReader()?.waits).toContain('LeftReady')
    expect(slices()).toContain('left')
    expect(timers()).toContain('LeftReady')

    // The plugin did not remove them itself: the editor did.
    await editor.remove(plugin)
    expect(slices()).not.toContain('left')
    expect(timers()).not.toContain('LeftReady')
    // What the reader did is still known.
    expect(inspectReader()?.consumed).toContain('left')
    await editor.destroy()
  })

  it('removes what a setup injected before it threw', async () => {
    const leftCtx = createSlice(0, 'left')
    let fails = true
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      if (fails) throw new Error('setup failed')
      return () => {}
    }
    const editor = await Editor.make().use(commonmark).create()

    expect(() => editor.use(plugin)).toThrow('setup failed')
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)

    // The plugin can be used again when its setup no longer fails.
    fails = false
    await editor.remove(plugin)
    editor.use(plugin)
    expect(editor.ctx.get(leftCtx)).toBe(1)
    await editor.destroy()
  })

  it('leaves nothing behind when a create fails', async () => {
    const leftCtx = createSlice(0, 'left')
    let fails = true
    const plugin: MilkdownPlugin = (ctx) => {
      ctx.inject(leftCtx, 1)
      return () => {
        if (fails) throw new Error('create failed')
      }
    }
    const editor = Editor.make().use(commonmark).use(plugin)

    await expect(editor.create()).rejects.toThrow('create failed')
    expect(editor.ctx.isInjected(leftCtx)).toBe(false)
    expect(editor.ctx.isInjected(schemaCtx)).toBe(false)
    expect(editor.ctx.isInjected(editorViewCtx)).toBe(false)

    fails = false
    await editor.create()
    expect(editor.status).toBe(EditorStatus.Created)
    await editor.destroy()
  })

  it('rejects a second slice of the same type in one editor', async () => {
    const twiceCtx = createSlice(0, 'twice')
    const first: MilkdownPlugin = (ctx) => {
      ctx.inject(twiceCtx, 1)
      return () => {}
    }
    const second: MilkdownPlugin = (ctx) => {
      ctx.inject(twiceCtx, 2)
      return () => {}
    }
    const editor = Editor.make().use(commonmark).use(first).use(second)

    await expect(editor.create()).rejects.toThrow(
      'Slice "twice" is already in the ctx.'
    )
    expect(editor.ctx.isInjected(twiceCtx)).toBe(false)
  })

  it('cleans up the plugins when the status callback throws on a destroy', async () => {
    const cleanup = vi.fn()
    const plugin: MilkdownPlugin = () => () => cleanup
    const editor = await Editor.make().use(commonmark).use(plugin).create()
    editor.onStatusChange((status) => {
      if (status === EditorStatus.OnDestroy) throw new Error('status failed')
    })

    await expect(editor.destroy()).rejects.toThrow('status failed')
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(editor.status).toBe(EditorStatus.Destroyed)
    expect(document.querySelectorAll('.milkdown')).toHaveLength(0)

    editor.onStatusChange(() => undefined)
    await editor.create()
    expect(document.querySelectorAll('.milkdown')).toHaveLength(1)
    await editor.destroy()
  })
})
