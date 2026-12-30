import type { InspectEvent } from '@milkdown/core'
import type { Meta, MilkdownPlugin } from '@milkdown/ctx'

import { Editor, SchemaReady } from '@milkdown/core'
import { createSlice, createTimer } from '@milkdown/ctx'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it, vi } from 'vitest'

const named = (plugin: MilkdownPlugin, displayName: string): MilkdownPlugin => {
  const meta: Meta = { displayName, package: 'test' }
  return Object.assign(plugin, { meta })
}

describe('the inspection of an editor', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('tells which plugin injected, read, recorded and waited', async () => {
    const countCtx = createSlice(1, 'count')
    const CountReady = createTimer('CountReady')
    const owner = named((ctx) => {
      ctx.inject(countCtx).record(CountReady)
      return () => {
        ctx.done(CountReady)
      }
    }, 'Owner')
    const reader = named(
      (ctx) => async () => {
        await ctx.wait(CountReady)
        ctx.get(countCtx)
        ctx.get(countCtx)
      },
      'Reader'
    )
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use([owner, reader])
      .create()

    const inspection = editor.inspect()
    const find = (name: string) =>
      inspection.plugins.find((x) => x.meta?.displayName === name)!
    const ownerId = find('Owner').id
    const readerId = find('Reader').id

    expect(find('Owner')).toMatchObject({
      injected: ['count'],
      recorded: ['CountReady'],
    })
    expect(find('Reader')).toMatchObject({
      consumed: ['count'],
      waits: ['CountReady'],
    })
    expect(inspection.slices).toContainEqual({
      name: 'count',
      injectedBy: ownerId,
    })
    const timer = inspection.timers.find((x) => x.name === 'CountReady')!
    expect(timer).toMatchObject({ recordedBy: ownerId, status: 'resolved' })
    expect(timer.doneAt).toBeGreaterThanOrEqual(0)
    expect(timer.waits).toHaveLength(1)
    const wait = timer.waits[0]!
    expect(wait).toMatchObject({ plugin: readerId })
    expect(wait.to).toBeGreaterThanOrEqual(wait.from)

    // To read the same slice again is one event.
    const reads = inspection.events.filter(
      (x) => x.plugin === readerId && x.type === 'use' && x.name === 'count'
    )
    expect(reads).toHaveLength(1)
    // The times are in order.
    const times = inspection.events.map((x) => x.at)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(inspection.clockResumedAt).toBeGreaterThanOrEqual(0)

    await editor.destroy()
  })

  it('has the plugins of the editor itself, and a plugin without metadata', async () => {
    const anonymous: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(SchemaReady)
    }
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(anonymous)
      .create()

    const { plugins, timers } = editor.inspect()
    const schema = plugins.find((x) => x.meta?.displayName === 'Schema')!
    expect(schema.meta).toMatchObject({ package: '@milkdown/core' })
    expect(timers.find((x) => x.name === 'SchemaReady')).toMatchObject({
      recordedBy: schema.id,
      status: 'resolved',
    })

    const withoutMeta = plugins.filter((x) => !x.meta)
    expect(withoutMeta.map((x) => x.waits)).toEqual([['SchemaReady']])
    // The ids are not the same and do not change.
    expect(new Set(plugins.map((x) => x.id)).size).toBe(plugins.length)
    expect(editor.inspect().plugins.map((x) => x.id)).toEqual(
      plugins.map((x) => x.id)
    )

    await editor.destroy()
  })

  it('shows a wait that did not end', async () => {
    vi.useFakeTimers()
    try {
      const NeverReady = createTimer('NeverReady', 1000)
      const owner = named((ctx) => {
        ctx.record(NeverReady)
        return () => {}
      }, 'Owner')
      const waiter = named(
        (ctx) => async () => {
          await ctx.wait(NeverReady)
        },
        'Waiter'
      )
      const editor = Editor.make()
        .enableInspector()
        .use(commonmark)
        .use([owner, waiter])
      const creating = editor.create().catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(500)

      const during = editor.inspect()
      const waiterId = during.plugins.find(
        (x) => x.meta?.displayName === 'Waiter'
      )!.id
      const pending = during.timers.find((x) => x.name === 'NeverReady')!
      expect(pending.status).toBe('pending')
      expect(pending.doneAt).toBeNull()
      expect(pending.waits).toEqual([
        { plugin: waiterId, from: expect.any(Number), to: null },
      ])

      await vi.advanceTimersByTimeAsync(500)
      await creating
      // The editor removed the timer after the create failed. The events
      // still have it.
      const after = editor.inspect()
      expect(after.timers.map((x) => x.name)).not.toContain('NeverReady')
      expect(
        after.events.filter((x) => x.name === 'NeverReady').map((x) => x.type)
      ).toEqual(['record', 'wait', 'timeout', 'clear'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('can go through JSON and has no value of a slice', async () => {
    const secretCtx = createSlice({ secret: 'value' }, 'secret')
    const owner = named((ctx) => {
      ctx.inject(secretCtx)
      return () => {}
    }, 'Owner')
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(owner)
      .create()

    const inspection = editor.inspect()
    const text = JSON.stringify(inspection)
    expect(JSON.parse(text)).toEqual(inspection)
    expect(text).not.toContain('"secret":"value"')

    expect(editor.inspectSlice('secret')).toEqual({ secret: 'value' })
    expect(editor.inspectSlice('missing')).toBeUndefined()
    await editor.destroy()
    expect(editor.inspectSlice('secret')).toBeUndefined()
  })

  it('reads a slice that has no value yet as undefined', () => {
    const editor = Editor.make().use(commonmark)

    // `editorView` is a lazy slice. Nothing is in the ctx before the create.
    expect(editor.inspectSlice('editorView')).toBeUndefined()
  })

  it('calls a listener for each event until it is stopped', async () => {
    const countCtx = createSlice(1, 'count')
    const owner = named((ctx) => {
      ctx.inject(countCtx)
      return () => {}
    }, 'Owner')
    const events: InspectEvent[] = []
    const editor = Editor.make().enableInspector().use(commonmark).use(owner)
    const stop = editor.onInspect((event) => events.push(event))
    await editor.create()

    expect(events).toEqual(editor.inspect().events)
    expect(events.some((x) => x.type === 'inject' && x.name === 'count')).toBe(
      true
    )

    stop()
    const count = events.length
    await editor.destroy()
    expect(events).toHaveLength(count)
  })

  it('starts again when the editor is created again', async () => {
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .create()
    const first = editor.inspect()
    await editor.create()
    const second = editor.inspect()

    expect(second.plugins.length).toBe(first.plugins.length)
    expect(second.slices.map((x) => x.name).sort()).toEqual(
      first.slices.map((x) => x.name).sort()
    )
    expect(second.events.filter((x) => x.type === 'inject').length).toBe(
      first.events.filter((x) => x.type === 'inject').length
    )
    await editor.destroy()
  })

  it('follows a change that the ctx of an action makes', async () => {
    const countCtx = createSlice(1, 'count')
    const CountReady = createTimer('CountReady')
    const owner = named((ctx) => {
      ctx.inject(countCtx).record(CountReady)
      return () => {}
    }, 'Owner')
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(owner)
      .create()
    const timer = () =>
      editor.inspect().timers.find((x) => x.name === 'CountReady')

    expect(timer()).toMatchObject({ status: 'pending', doneAt: null })

    // No plugin ends the timer, so no event has the time.
    editor.action((ctx) => ctx.timer(CountReady).done())
    expect(timer()).toMatchObject({ status: 'resolved', doneAt: null })

    editor.action((ctx) => ctx.remove(countCtx).clearTimer(CountReady))
    const inspection = editor.inspect()
    expect(inspection.slices.map((x) => x.name)).not.toContain('count')
    expect(timer()).toBeUndefined()
    expect(
      inspection.plugins.find((x) => x.meta?.displayName === 'Owner')
    ).toMatchObject({ injected: [], recorded: [] })
    expect(inspection.events.map((x) => x.name)).toContain('count')
    await editor.destroy()
  })

  it('keeps a timer rejected when a plugin ends it after a timeout', async () => {
    const LateReady = createTimer('LateReady', 10)
    let end = () => {}
    const owner = named((ctx) => {
      ctx.record(LateReady)
      end = () => ctx.done(LateReady)
      return () => {}
    }, 'Owner')
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(owner)
      .create()

    // The ctx of an action has no observer.
    await expect(editor.action((ctx) => ctx.wait(LateReady))).rejects.toThrow()
    end()

    expect(
      editor.inspect().timers.find((x) => x.name === 'LateReady')
    ).toMatchObject({ status: 'rejected', doneAt: null })
    await editor.destroy()
  })

  it('tells of a slice of a removed plugin after the slice is removed', async () => {
    const countCtx = createSlice(1, 'count')
    const owner = named((ctx) => {
      ctx.inject(countCtx)
      return () => {}
    }, 'Owner')
    const editor = await Editor.make()
      .enableInspector()
      .use(commonmark)
      .use(owner)
      .create()
    const values: unknown[] = []
    editor.onInspect((event) => {
      if (event.type === 'remove' && event.name === 'count')
        values.push(editor.inspectSlice('count'))
    })

    expect(editor.inspectSlice('count')).toBe(1)
    await editor.remove(owner)

    expect(values).toEqual([undefined])
    await editor.destroy()
  })

  it('goes on when a listener throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const editor = Editor.make().enableInspector().use(commonmark)
    const events: InspectEvent[] = []
    editor.onInspect(() => {
      throw new Error('a listener that fails')
    })
    editor.onInspect((event) => events.push(event))

    await editor.create()

    expect(events.length).toBeGreaterThan(0)
    expect(events).toEqual(editor.inspect().events)
    expect(error).toHaveBeenCalled()
    await editor.destroy()
  })

  it('is empty and warns without the inspector', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const editor = await Editor.make().use(commonmark).create()

    expect(editor.inspect()).toEqual({
      clockResumedAt: null,
      plugins: [],
      slices: [],
      timers: [],
      events: [],
    })
    expect(warn).toHaveBeenCalledTimes(1)

    // It is too late to enable it.
    editor.enableInspector()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(editor.inspect().plugins).toEqual([])
    await editor.destroy()
  })
})
