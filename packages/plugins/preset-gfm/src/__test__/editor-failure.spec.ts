import type { Meta, MilkdownPlugin } from '@milkdown/ctx'

import { Editor, EditorStatus } from '@milkdown/core'
import { createSlice, createTimer } from '@milkdown/ctx'
import { MilkdownError } from '@milkdown/exception'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it } from 'vitest'

const named = (plugin: MilkdownPlugin, displayName: string): MilkdownPlugin => {
  const meta: Meta = { displayName, package: 'test' }
  return Object.assign(plugin, { meta })
}

const failure = async (editor: Editor): Promise<MilkdownError> => {
  const error = await editor.create().then(
    () => undefined,
    (reason: unknown) => reason
  )
  expect(error).toBeInstanceOf(MilkdownError)
  expect(editor.status).toBe(EditorStatus.Destroyed)
  return error as MilkdownError
}

describe('the error of a create that a plugin fails', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('names the plugins that waited for a timer and the plugin that recorded it', async () => {
    const NeverReady = createTimer('NeverReady', 10)
    const owner = named((ctx) => {
      ctx.record(NeverReady)
      return () => {}
    }, 'Owner')
    const first = named(
      (ctx) => async () => {
        await ctx.wait(NeverReady)
      },
      'First'
    )
    const second = named(
      (ctx) => async () => {
        await ctx.wait(NeverReady)
      },
      'Second'
    )

    const error = await failure(
      Editor.make().use(commonmark).use([owner, first, second])
    )

    expect(error.code).toBe('timerTimeout')
    expect(error.subject).toBe('NeverReady')
    expect(error.message).toBe(
      [
        'Timer "NeverReady" was not done in 10ms.',
        '  Waited by: First (test), Second (test)',
        '  Recorded by: Owner (test)',
      ].join('\n')
    )
    expect(error.cause).toMatchObject({
      code: 'timerTimeout',
      message: 'Timer "NeverReady" was not done in 10ms.',
    })
  })

  it('names a config that recorded the timer', async () => {
    const NeverReady = createTimer('NeverReady', 10)
    const waiter: MilkdownPlugin = (ctx) => async () => {
      await ctx.wait(NeverReady)
    }

    const error = await failure(
      Editor.make()
        .config((ctx) => {
          ctx.record(NeverReady)
        })
        .use(commonmark)
        .use(waiter)
    )

    expect(error.message).toContain('Waited by: a plugin without metadata')
    expect(error.message).toContain('Recorded by: a config of the editor')
  })

  it('says that it does not know who recorded a timer after the setup', async () => {
    const NeverReady = createTimer('NeverReady', 10)
    const late = named(
      (ctx) => async () => {
        ctx.record(NeverReady)
        await ctx.wait(NeverReady)
      },
      'Late'
    )

    const error = await failure(Editor.make().use(commonmark).use(late))

    expect(error.message).toContain('Waited by: Late (test)')
    expect(error.message).toContain(
      'Recorded by: unknown. It was not added in the setup of a plugin.'
    )
  })

  it('names the plugin that asked for a slice that is not there', async () => {
    const missing = createSlice(0, 'missing')
    const reader = named(
      (ctx) => async () => {
        ctx.get(missing)
      },
      'Reader'
    )

    const error = await failure(Editor.make().use(commonmark).use(reader))

    expect(error.code).toBe('contextNotFound')
    expect(error.message).toBe(
      [
        'Context "missing" not found, do you forget to inject it?',
        '  Asked by: Reader (test)',
      ].join('\n')
    )
  })

  it('names the two plugins that inject the same slice', async () => {
    const twice = createSlice(0, 'twice')
    const first = named((ctx) => {
      ctx.inject(twice)
      return () => {}
    }, 'First')
    const second = named((ctx) => {
      ctx.inject(twice)
      return () => {}
    }, 'Second')

    const error = await failure(
      Editor.make().use(commonmark).use([first, second])
    )

    expect(error.code).toBe('sliceAlreadyInjected')
    expect(error.message).toContain('Injected again by: Second (test)')
    expect(error.message).toContain('Injected first by: First (test)')
  })

  it('gives the error of a plugin as it is', async () => {
    const own = new Error('my own error')
    const broken = named(
      () => async () => {
        throw own
      },
      'Broken'
    )
    const editor = Editor.make().use(commonmark).use(broken)

    await expect(editor.create()).rejects.toBe(own)
  })

  it('gives an error with a code that the editor does not know as it is', async () => {
    // `toString` is a name of `Object.prototype`. It is not a code of the
    // editor.
    const own = new MilkdownError('toString', 'my own error')
    const broken = named(
      () => async () => {
        throw own
      },
      'Broken'
    )
    const editor = Editor.make().use(commonmark).use(broken)

    await expect(editor.create()).rejects.toBe(own)
  })

  it('names the plugin that fails when it is used after the create', async () => {
    const twice = createSlice(0, 'twice')
    const first = named((ctx) => {
      ctx.inject(twice)
      return () => {}
    }, 'First')
    const second = named((ctx) => {
      ctx.inject(twice)
      return () => {}
    }, 'Second')
    const editor = await Editor.make().use(commonmark).use(first).create()

    expect(() => editor.use(second)).toThrow(
      /Injected again by: Second \(test\)\n {2}Injected first by: First \(test\)/
    )
    await editor.destroy()
  })
})
