import type { Editor } from '@milkdown/core'

import { editorViewCtx, serializerCtx } from '@milkdown/core'
import { ErrorCode, MilkdownError } from '@milkdown/exception'
import { Plugin } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  AgentConfig,
  AgentSession,
  AgentToolDefinition,
  AgentToolResult,
  AgentToolRunContext,
  AgentToolsBuilder,
  JSONSchema,
} from '..'

import {
  agentSessionCtx,
  createAgentSession,
  resolveBlockRef,
  toAnthropicTools,
} from '..'
import { content, createEditor, createSession, failure } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
})

const builtIn = Object.freeze([
  'get_outline',
  'read_document',
  'search_document',
  'get_selection',
  'edit_block',
  'replace_blocks',
  'insert_blocks',
  'delete_blocks',
])

/// A read tool that counts the words of the document.
const wordCount = Object.freeze<AgentToolDefinition>({
  name: 'count_words',
  description: 'Count the words of the document.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  readOnly: true,
  run: (_input, { ctx }) => {
    const view = ctx.get(editorViewCtx)
    const markdown = ctx.get(serializerCtx)(view.state.doc)
    const words = markdown.split(/\s+/).filter(Boolean).length
    return { ok: true, content: `The document has ${words} words.` }
  },
})

/// A write tool that appends a paragraph after a block.
const appendNote = Object.freeze<AgentToolDefinition>({
  name: 'append_note',
  description: 'Add a note after a block.',
  inputSchema: {
    type: 'object',
    properties: { after: { type: 'string' } },
    required: ['after'],
    additionalProperties: false,
  },
  readOnly: false,
  run: (input, { ctx, dispatch }) => {
    const { after } = input as { after: string }
    const { state } = ctx.get(editorViewCtx)
    const block = resolveBlockRef(state, after)
    if (!block)
      return {
        ok: false,
        error: { code: 'unknown_block', message: `No block ${after}.` },
      }
    const note = state.schema.nodes.paragraph!.create(
      null,
      state.schema.text('Note')
    )
    const tr = state.tr.insert(block.pos + block.node.nodeSize, note)
    if (!dispatch(tr))
      return {
        ok: false,
        error: { code: 'editor_locked', message: 'The editor is locked.' },
      }
    return { ok: true, content: `Added a note after ${after}.` }
  },
})

describe('agentConfig.buildTools', () => {
  it('starts with the tools of the package', async () => {
    const build = vi.fn((builder: AgentToolsBuilder) => {
      for (const name of builtIn) expect(builder.has(name)).toBe(true)
      expect(builder.has('count_words')).toBe(false)
    })
    const { session } = await createSession('Text', { buildTools: build })
    expect(build).toHaveBeenCalledTimes(1)
    expect(session.tools.map((tool) => tool.name)).toEqual(builtIn)
  })

  it('removes and filters tools', async () => {
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder
          .remove('get_selection')
          .remove('no_such_tool')
          .filter((tool) => tool.readOnly || tool.name === 'edit_block')
      },
    })
    expect(session.tools.map((tool) => tool.name)).toEqual([
      'get_outline',
      'read_document',
      'search_document',
      'edit_block',
    ])
    const error = failure(await session.call('delete_blocks', { from: 'b1' }))
    expect(error.code).toBe('unknown_tool')
    expect(error.message).toContain(
      'The tools are: get_outline, read_document, search_document, edit_block.'
    )
  })

  it('can remove all tools', async () => {
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.filter(() => false)
      },
    })
    expect(session.tools).toEqual([])
    expect(failure(await session.call('read_document', {})).message).toBe(
      'No tool has the name "read_document". The session has no tools.'
    )
  })

  it('adds a tool of the host after the other tools', async () => {
    const { session } = await createSession('One two three', {
      buildTools: (builder) => {
        builder.add(wordCount)
      },
    })
    const tool = session.tools[session.tools.length - 1]!
    expect(tool).toMatchObject({
      name: 'count_words',
      description: 'Count the words of the document.',
      inputSchema: wordCount.inputSchema,
      readOnly: true,
    })
    expect(content(await session.call('count_words', {}))).toBe(
      'The document has 3 words.'
    )
    expect(content(await tool.execute({}))).toBe('The document has 3 words.')
  })

  it('runs a write tool with the history adapter', async () => {
    const beginWrite = vi.fn()
    const endWrite = vi.fn()
    const { editor, session } = await createSession('First\n\nSecond', {
      history: { beginWrite, endWrite },
      buildTools: (builder) => {
        builder.add(appendNote)
      },
    })
    expect(content(await session.call('append_note', { after: 'b1' }))).toBe(
      'Added a note after b1.'
    )
    expect(beginWrite).toHaveBeenCalledTimes(1)
    expect(endWrite).toHaveBeenCalledTimes(1)
    const markdown = editor.action((ctx) =>
      ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)
    )
    expect(markdown).toBe('First\n\nNote\n\nSecond\n')
  })

  it('runs the checks of the session for a tool of the host', async () => {
    const run = vi.fn(wordCount.run)
    const canUse = vi.fn(() => false)
    const { session } = await createSession('Text', {
      canUse,
      buildTools: (builder) => {
        builder.add({ ...wordCount, run })
      },
    })
    expect(failure(await session.call('count_words', {})).code).toBe('denied')
    expect(canUse).toHaveBeenCalledWith(
      session.tools[session.tools.length - 1],
      {}
    )

    canUse.mockReturnValue(true)
    const controller = new AbortController()
    controller.abort()
    const aborted = await session.call(
      'count_words',
      {},
      { signal: controller.signal }
    )
    expect(failure(aborted).code).toBe('aborted')

    session.dispose()
    expect(failure(await session.call('count_words', {})).code).toBe(
      'session_closed'
    )
    expect(run).not.toHaveBeenCalled()
  })

  it('gives the signal of the call to the tool', async () => {
    const run = vi.fn(wordCount.run)
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({ ...wordCount, run })
      },
    })
    const { signal } = new AbortController()
    await session.call('count_words', {}, { signal })
    expect(run.mock.calls[0]![1].signal).toBe(signal)
  })

  it('turns an error of a tool of the host into an internal_error', async () => {
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder
          .add({
            ...wordCount,
            name: 'throws',
            run: () => {
              throw new Error('upload failed')
            },
          })
          .add({
            ...wordCount,
            name: 'bad_result',
            run: () => 'text' as never,
          })
          .add({
            ...appendNote,
            name: 'read_only_write',
            readOnly: true,
          })
      },
    })
    const thrown = failure(await session.call('throws', {}))
    expect(thrown.code).toBe('internal_error')
    expect(thrown.message).toContain('upload failed')

    const bad = failure(await session.call('bad_result', {}))
    expect(bad.code).toBe('internal_error')
    expect(bad.message).toContain('did not return a result')

    const readOnly = failure(
      await session.call('read_only_write', { after: 'b1' })
    )
    expect(readOnly.code).toBe('internal_error')
    expect(readOnly.message).toContain('readOnly: true')
  })

  it('throws for a duplicate name, and starts no session', async () => {
    const { editor } = await createEditor('Text', {
      buildTools: (builder) => {
        builder.add({ ...wordCount, name: 'read_document' })
      },
    })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      new TypeError(
        'The session already has a tool with the name "read_document". Each tool needs a different name.'
      )
    )
    expect(editor.ctx.get(agentSessionCtx.key)).toBeNull()
  })

  it('throws for a second tool with the same name', async () => {
    const { editor } = await createEditor('Text', {
      buildTools: (builder) => {
        builder.add(wordCount).add(wordCount)
      },
    })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      TypeError
    )
  })

  it('throws for a definition that is not valid', async () => {
    const cases: [Partial<AgentToolDefinition>, string][] = [
      [{ name: 'has space' }, '"name" must match'],
      [{ name: 'x'.repeat(65) }, '"name" must match'],
      [{ inputSchema: { type: 'string' } }, '"inputSchema" must be'],
      [{ readOnly: 'yes' as never }, '"readOnly" must be'],
      [{ run: undefined }, '"run" must be a function'],
    ]
    for (const [change, message] of cases) {
      const { editor } = await createEditor('Text', {
        buildTools: (builder) => {
          builder.add({ ...wordCount, ...change } as AgentToolDefinition)
        },
      })
      expect(() =>
        editor.action(createAgentSession({ mode: 'direct' }))
      ).toThrow(message)
    }
  })

  it('throws when the builder is used after the callback', async () => {
    let saved: AgentToolsBuilder | undefined
    await createSession('Text', {
      buildTools: (builder) => {
        saved = builder
      },
    })
    expect(() => saved!.add(wordCount)).toThrow(
      'AgentToolsBuilder.add was called after agentConfig.buildTools returned.'
    )
    expect(() => saved!.has('read_document')).toThrow(TypeError)
  })
})

describe('the dispatch of a host tool', () => {
  /// A write tool that waits for `gate`, then appends a note.
  function waitingTool(
    gate: Promise<void>,
    kept: { dispatch?: () => boolean }
  ) {
    return {
      ...appendNote,
      name: 'wait_and_write',
      run: async (_input: unknown, context: AgentToolRunContext) => {
        const write = () => {
          const { state } = context.ctx.get(editorViewCtx)
          const note = state.schema.nodes.paragraph!.create(
            null,
            state.schema.text('Late')
          )
          return context.dispatch(state.tr.insert(state.doc.content.size, note))
        }
        kept.dispatch = write
        await gate
        write()
        return { ok: true as const, content: 'Wrote the note.' }
      },
    } satisfies AgentToolDefinition
  }

  const markdownOf = (editor: Editor) =>
    editor.action((ctx) =>
      ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)
    )

  it('throws after the session is disposed during the call', async () => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => (open = resolve))
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add(waitingTool(gate, {}))
      },
    })
    const pending = session.call('wait_and_write', {})
    session.dispose()
    open()
    const error = failure(await pending)
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain('The agent session is closed')
    expect(markdownOf(editor)).toBe('Text\n')
  })

  it('returns false in a read-only editor, and works again after it', async () => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => (open = resolve))
    let applied: boolean | undefined
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'wait_and_write',
          run: async (_input, { getState, dispatch }) => {
            await gate
            const state = getState()
            const note = state.schema.nodes.paragraph!.create(
              null,
              state.schema.text('Late')
            )
            applied = dispatch(state.tr.insert(state.doc.content.size, note))
            return { ok: true, content: String(applied) }
          },
        })
      },
    })
    const view = editor.ctx.get(editorViewCtx)
    // The editor becomes read-only while the tool waits.
    const pending = session.call('wait_and_write', {})
    view.setProps({ editable: () => false })
    open()
    expect(content(await pending)).toBe('false')
    expect(markdownOf(editor)).toBe('Text\n')

    view.setProps({ editable: () => true })
    expect(content(await session.call('wait_and_write', {}))).toBe('true')
    expect(markdownOf(editor)).toBe('Text\n\nLate\n')
  })

  it('throws after the call has ended', async () => {
    const kept: { dispatch?: () => boolean } = {}
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add(waitingTool(Promise.resolve(), kept))
      },
    })
    expect(content(await session.call('wait_and_write', {}))).toBe(
      'Wrote the note.'
    )
    expect(markdownOf(editor)).toBe('Text\n\nLate\n')
    expect(() => kept.dispatch!()).toThrow(
      'The call of wait_and_write has ended, so it cannot change the document.'
    )
    expect(markdownOf(editor)).toBe('Text\n\nLate\n')
  })

  it('throws for a dispatch that a synchronous run leaves in a microtask', async () => {
    const errors: unknown[] = []
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'write_later',
          run: (_input, { ctx, dispatch }) => {
            const { state } = ctx.get(editorViewCtx)
            const note = state.schema.nodes.paragraph!.create(
              null,
              state.schema.text('Late')
            )
            const tr = state.tr.insert(state.doc.content.size, note)
            queueMicrotask(() => {
              try {
                dispatch(tr)
              } catch (error) {
                errors.push(error)
              }
            })
            return { ok: true, content: 'Done.' }
          },
        })
      },
    })
    expect(content(await session.call('write_later', {}))).toBe('Done.')
    await new Promise((resolve) => setTimeout(resolve))
    expect(errors).toHaveLength(1)
    expect(String(errors[0])).toContain(
      'The call of write_later has ended, so it cannot change the document.'
    )
    expect(markdownOf(editor)).toBe('Text\n')
  })

  it('throws for a dispatch after the promise of run resolves', async () => {
    const errors: unknown[] = []
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'write_later',
          run: (_input, { ctx, dispatch }) => {
            const { state } = ctx.get(editorViewCtx)
            const note = state.schema.nodes.paragraph!.create(
              null,
              state.schema.text('Late')
            )
            const tr = state.tr.insert(state.doc.content.size, note)
            const result = Promise.resolve({
              ok: true as const,
              content: 'Done.',
            })
            void result.then(() =>
              setTimeout(() => {
                try {
                  dispatch(tr)
                } catch (error) {
                  errors.push(error)
                }
              })
            )
            return result
          },
        })
      },
    })
    expect(content(await session.call('write_later', {}))).toBe('Done.')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(errors).toHaveLength(1)
    expect(String(errors[0])).toContain('The call of write_later has ended')
    expect(markdownOf(editor)).toBe('Text\n')
  })

  it('applies a dispatch in a reaction to the promise of run', async () => {
    // The documented limit: a reaction that `run` adds to its own promise
    // before it returns runs before the session ends the call. Thus
    // `dispatch` still applies there.
    const applied: boolean[] = []
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'write_in_reaction',
          run: (_input, { ctx, dispatch }) => {
            const { state } = ctx.get(editorViewCtx)
            const note = state.schema.nodes.paragraph!.create(
              null,
              state.schema.text('Late')
            )
            const tr = state.tr.insert(state.doc.content.size, note)
            const result = Promise.resolve({
              ok: true as const,
              content: 'Done.',
            })
            void result.then(() => applied.push(dispatch(tr)))
            return result
          },
        })
      },
    })
    expect(content(await session.call('write_in_reaction', {}))).toBe('Done.')
    expect(applied).toEqual([true])
    expect(markdownOf(editor)).toBe('Text\n\nLate\n')
  })

  it('ends the call when the check of the result throws', async () => {
    const kept: { dispatch?: () => boolean } = {}
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'bad_then',
          run: (_input, { ctx, dispatch }) => {
            kept.dispatch = () => {
              const { state } = ctx.get(editorViewCtx)
              const note = state.schema.nodes.paragraph!.create(
                null,
                state.schema.text('Late')
              )
              return dispatch(state.tr.insert(state.doc.content.size, note))
            }
            return {
              ok: true,
              content: '',
              // The test needs a `then` getter that throws.
              // oxlint-disable-next-line unicorn/no-thenable
              get then() {
                throw new Error('The then getter failed')
              },
            } as AgentToolResult
          },
        })
      },
    })
    const error = failure(await session.call('bad_then', {}))
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain('The then getter failed')
    expect(() => kept.dispatch!()).toThrow(
      'The call of bad_then has ended, so it cannot change the document.'
    )
    expect(markdownOf(editor)).toBe('Text\n')
  })

  it('returns true when an error occurs after the change', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = false
    const throwing = $prose(
      () =>
        new Plugin({
          view: () => ({
            update: () => {
              if (!fail) return
              fail = false
              throw new Error('A plugin view failed')
            },
          }),
        })
    )
    const results: boolean[] = []
    const { editor } = await createEditor(
      'First',
      {
        buildTools: (builder) => {
          builder.add({
            ...appendNote,
            run: (input, context) => {
              const { dispatch } = context
              const recorded: AgentToolRunContext = {
                ...context,
                dispatch: (tr) => {
                  const applied = dispatch(tr)
                  results.push(applied)
                  return applied
                },
              }
              return appendNote.run(input, recorded)
            },
          })
        },
      },
      [throwing]
    )
    const session = editor.action(createAgentSession({ mode: 'direct' }))
    fail = true
    expect(content(await session.call('append_note', { after: 'b1' }))).toBe(
      'Added a note after b1.'
    )
    expect(results).toEqual([true])
    expect(markdownOf(editor)).toBe('First\n\nNote\n')
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(consoleError.mock.calls[0]![0]).toBe(
      '[Milkdown]: The agent tool append_note changed the document, but an error occurred after the change.'
    )
    expect(String(consoleError.mock.calls[0]![1])).toContain(
      'A plugin view failed'
    )
  })

  it('throws for an error before the change', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const throwing = $prose(
      () =>
        new Plugin({
          filterTransaction: (tr) => {
            if (tr.docChanged) throw new Error('A filter failed')
            return true
          },
        })
    )
    const { editor } = await createEditor(
      'First',
      {
        buildTools: (builder) => {
          builder.add(appendNote)
        },
      },
      [throwing]
    )
    const session = editor.action(createAgentSession({ mode: 'direct' }))
    const error = failure(await session.call('append_note', { after: 'b1' }))
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain('A filter failed')
    expect(markdownOf(editor)).toBe('First\n')
    expect(consoleError).not.toHaveBeenCalled()
  })
})

describe('an error of a host tool after a change', () => {
  /// A tool that appends a note, then fails in the way of `fail`.
  function failingTool(fail: 'throw' | 'reject' | 'bad_result' | 'none') {
    return {
      ...appendNote,
      name: 'write_then_fail',
      run: (input: unknown, context: AgentToolRunContext) => {
        if (fail !== 'none') void appendNote.run(input, context)
        const error = new Error('The upload failed')
        if (fail === 'reject') return Promise.reject(error)
        if (fail === 'bad_result') return 'text' as never
        throw error
      },
    } satisfies AgentToolDefinition
  }

  const changedMessage = (reason: string) =>
    `write_then_fail changed the document, but an internal error occurred after the change: ${reason}. Do not call write_then_fail again for this change. Read the document again with read_document before you change it.`

  for (const fail of ['throw', 'reject'] as const) {
    it(`tells the model about the change for a ${fail} after it`, async () => {
      const { editor, session } = await createSession('First', {
        buildTools: (builder) => {
          builder.add(failingTool(fail))
        },
      })
      const error = failure(
        await session.call('write_then_fail', { after: 'b1' })
      )
      expect(error).toEqual({
        code: 'internal_error',
        message: changedMessage('The upload failed'),
      })
      expect(
        editor.action((ctx) =>
          ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)
        )
      ).toBe('First\n\nNote\n')
    })
  }

  it('tells the model about the change for a bad result after it', async () => {
    const { session } = await createSession('First', {
      buildTools: (builder) => {
        builder.add(failingTool('bad_result'))
      },
    })
    const error = failure(
      await session.call('write_then_fail', { after: 'b1' })
    )
    expect(error.code).toBe('internal_error')
    expect(error.message).toMatch(
      /^write_then_fail changed the document, but an internal error occurred after the change: the tool did not return a result/
    )
  })

  it('keeps the message when no change was applied', async () => {
    const { session } = await createSession('First', {
      buildTools: (builder) => {
        builder.add(failingTool('none'))
      },
    })
    const error = failure(
      await session.call('write_then_fail', { after: 'b1' })
    )
    expect(error).toEqual({
      code: 'internal_error',
      message:
        'write_then_fail failed with an internal error: The upload failed. The cause is not your input. The same call can fail again. Try a different call, or tell the user.',
    })
  })
})

describe('hostile values from a host tool', () => {
  const markdownOf = (editor: Editor) =>
    editor.action((ctx) =>
      ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)
    )
  /// A value that `String` cannot convert.
  const noText = () => Object.create(null) as unknown
  /// An object whose `toString` throws.
  const badText = () => ({
    toString: () => {
      throw new Error('toString failed')
    },
  })
  const thrown: [string, () => unknown][] = [
    ['an Error', () => new Error('The upload failed')],
    ['a string', () => 'The upload failed'],
    ['an object without a prototype', noText],
    ['an object whose toString throws', badText],
  ]
  /// An object whose `then` getter throws at the read `failAt`.
  const badThen = (failAt: number) => {
    let reads = 0
    const value = { ok: true, content: 'Done.' }
    // The test needs a `then` getter that throws.
    // oxlint-disable-next-line unicorn/no-thenable
    Object.defineProperty(value, 'then', {
      get: () => {
        reads++
        if (reads >= failAt) throw new Error('The then getter failed')
        return (resolve: (value: unknown) => void) => resolve(value)
      },
    })
    return value
  }

  type Case = {
    name: string
    // What `run` returns, or throws when `throws` is set. `write` is the
    // `dispatch` of the call with a new note.
    make: (write: () => boolean) => unknown
    throws?: boolean
    code: string
    // The start of the message when no change was applied.
    message?: string
  }
  const cases: Case[] = [
    ...thrown.map(([label, make]) => ({
      name: `throws ${label}`,
      make,
      throws: true,
      code: 'internal_error',
    })),
    ...thrown.map(([label, make]) => ({
      name: `rejects with ${label}`,
      make: () => Promise.reject(make()),
      code: 'internal_error',
    })),
    {
      name: 'returns a then getter that throws at the first read',
      make: () => badThen(1),
      code: 'internal_error',
    },
    {
      name: 'returns a then getter that throws at the second read',
      make: () => badThen(2),
      code: 'internal_error',
    },
    {
      name: 'returns a promise whose then getter throws at the second read',
      make: () => {
        const promise = Promise.resolve({ ok: true, content: 'Done.' })
        const then = promise.then.bind(promise)
        let reads = 0
        // The test needs a `then` getter that throws.
        // oxlint-disable-next-line unicorn/no-thenable, typescript/no-floating-promises
        Object.defineProperty(promise, 'then', {
          get: () => {
            reads++
            if (reads >= 2) throw new Error('The then getter failed')
            return then
          },
        })
        return promise
      },
      code: 'internal_error',
    },
    {
      name: 'returns a content getter that throws',
      make: () => ({
        ok: true,
        get content(): string {
          throw new Error('The content getter failed')
        },
      }),
      code: 'internal_error',
    },
    {
      name: 'returns an error getter that throws',
      make: () => ({
        ok: false,
        get error(): never {
          throw new Error('The error getter failed')
        },
      }),
      code: 'internal_error',
    },
    {
      name: 'returns an error.message getter that throws',
      make: () => ({
        ok: false,
        error: {
          code: 'denied',
          get message(): string {
            throw new Error('The message getter failed')
          },
        },
      }),
      code: 'internal_error',
    },
    { name: 'returns a non-object', make: () => 42, code: 'internal_error' },
    {
      name: 'returns a then getter that dispatches',
      make: (write) => ({
        ok: true,
        content: 'Done.',
        // The test needs a `then` getter.
        // oxlint-disable-next-line unicorn/no-thenable
        get then() {
          write()
          throw new Error('The then getter failed')
        },
      }),
      code: 'internal_error',
    },
    {
      name: 'returns a valid error result',
      make: () => ({
        ok: false,
        error: { code: 'unknown_block', message: 'No block b9.' },
      }),
      code: 'unknown_block',
      message: 'No block b9.',
    },
  ]

  const warning =
    'hostile changed the document, but an internal error occurred after the change'
  const errorNotice =
    'hostile changed the document before this error, so read the document again with read_document before you repeat the call.'

  for (const item of cases) {
    for (const change of [true, false]) {
      it(`${item.name}, ${change ? 'after a change' : 'without a change'}`, async () => {
        const kept: { dispatch?: () => boolean } = {}
        const { editor, session } = await createSession('Text', {
          buildTools: (builder) => {
            builder.add({
              ...appendNote,
              name: 'hostile',
              run: (_input, { ctx, dispatch }) => {
                kept.dispatch = () => {
                  const { state } = ctx.get(editorViewCtx)
                  const note = state.schema.nodes.paragraph!.create(
                    null,
                    state.schema.text('Late')
                  )
                  return dispatch(state.tr.insert(state.doc.content.size, note))
                }
                if (change) expect(kept.dispatch()).toBe(true)
                const value = item.make(kept.dispatch)
                if (item.throws) throw value
                return value as AgentToolResult
              },
            })
          },
        })
        const error = failure(await session.call('hostile', {}))
        expect(error.code).toBe(item.code)
        if (item.code === 'internal_error') {
          expect(error.message.startsWith(warning)).toBe(change)
          if (!change)
            expect(error.message).toMatch(
              /^hostile failed with an internal error: .+\. The cause is not your input\./
            )
        } else {
          expect(error.message).toBe(
            change ? `${item.message} ${errorNotice}` : item.message
          )
        }
        expect(() => kept.dispatch!()).toThrow(
          'The call of hostile has ended, so it cannot change the document.'
        )
        expect(markdownOf(editor)).toBe(change ? 'Text\n\nLate\n' : 'Text\n')
      })
    }
  }

  for (const change of [true, false]) {
    it(`passes a success through, ${change ? 'after a change' : 'without a change'}`, async () => {
      const kept: { dispatch?: () => boolean } = {}
      const { session } = await createSession('Text', {
        buildTools: (builder) => {
          builder.add({
            ...appendNote,
            name: 'hostile',
            run: (_input, context) => {
              kept.dispatch = () =>
                context.dispatch(context.ctx.get(editorViewCtx).state.tr)
              return change
                ? appendNote.run({ after: 'b1' }, context)
                : { ok: true, content: 'Nothing.' }
            },
          })
        },
      })
      expect(await session.call('hostile', {})).toEqual({
        ok: true,
        content: change ? 'Added a note after b1.' : 'Nothing.',
      })
      expect(() => kept.dispatch!()).toThrow('The call of hostile has ended')
    })
  }

  it('caps the reason of a long error', async () => {
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'hostile',
          run: () => {
            throw new Error('x'.repeat(5000))
          },
        })
      },
    })
    const error = failure(await session.call('hostile', {}))
    expect(error.message.length).toBeLessThan(1000)
    expect(error.message).toContain('x'.repeat(500))
  })
})

describe('the inspection of a result', () => {
  it('refuses a dispatch in a then getter of a synchronous result', async () => {
    const errors: unknown[] = []
    const { editor, session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          name: 'getter_write',
          run: (_input, { ctx, dispatch }) => {
            const { state } = ctx.get(editorViewCtx)
            const note = state.schema.nodes.paragraph!.create(
              null,
              state.schema.text('Late')
            )
            const tr = state.tr.insert(state.doc.content.size, note)
            return {
              ok: true,
              content: 'Done.',
              // The test needs a `then` getter.
              // oxlint-disable-next-line unicorn/no-thenable
              get then() {
                try {
                  dispatch(tr)
                } catch (error) {
                  errors.push(error)
                }
                return undefined
              },
            } as AgentToolResult
          },
        })
      },
    })
    expect(content(await session.call('getter_write', {}))).toBe('Done.')
    expect(errors.length).toBeGreaterThan(0)
    expect(String(errors[0])).toContain(
      'The run function of getter_write has returned, so it cannot change the document.'
    )
    expect(
      editor.action((ctx) =>
        ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)
      )
    ).toBe('Text\n')
  })
})

describe('the read hint of a session', () => {
  /// A tool that appends a note, then fails as `fail` says.
  const writeThenFail = (fail: 'throw' | 'error') => ({
    ...appendNote,
    name: 'write_then_fail',
    run: (input: unknown, context: AgentToolRunContext) => {
      void appendNote.run(input, context)
      if (fail === 'throw') throw new Error('The upload failed')
      return {
        ok: false as const,
        error: { code: 'denied' as const, message: 'No upload.' },
      }
    },
  })

  for (const keep of [true, false]) {
    it(`${keep ? 'names' : 'does not name'} read_document ${keep ? 'with' : 'without'} the tool`, async () => {
      const { session } = await createSession('First', {
        buildTools: (builder) => {
          if (!keep) builder.filter((tool) => !tool.readOnly)
          builder
            .add(writeThenFail('throw'))
            .add({ ...writeThenFail('error'), name: 'write_then_deny' })
        },
      })
      const thrown = failure(
        await session.call('write_then_fail', { after: 'b1' })
      )
      expect(thrown.message).toBe(
        keep
          ? 'write_then_fail changed the document, but an internal error occurred after the change: The upload failed. Do not call write_then_fail again for this change. Read the document again with read_document before you change it.'
          : 'write_then_fail changed the document, but an internal error occurred after the change: The upload failed. Do not call write_then_fail again for this change. Read the document again before you change it.'
      )
      const denied = failure(
        await session.call('write_then_deny', { after: 'b1' })
      )
      expect(denied).toEqual({
        code: 'denied',
        message: keep
          ? 'No upload. write_then_deny changed the document before this error, so read the document again with read_document before you repeat the call.'
          : 'No upload. write_then_deny changed the document before this error, so do not repeat the call, and read the document again before you change it.',
      })
    })

    it(`${keep ? 'names' : 'does not name'} read_document after an error of a write tool`, async () => {
      let fail = false
      const throwing = $prose(
        () =>
          new Plugin({
            view: () => ({
              update: () => {
                if (!fail) return
                fail = false
                throw new Error('A plugin view failed')
              },
            }),
          })
      )
      const { editor } = await createEditor(
        'A',
        keep
          ? {}
          : {
              buildTools: (builder) => {
                builder.remove('read_document')
              },
            },
        [throwing]
      )
      const session = editor.action(createAgentSession({ mode: 'direct' }))
      expect(content(await session.call('get_outline', {}))).toContain('b1')
      fail = true
      const lines = content(
        await session.call('insert_blocks', { after: 'b1', markdown: 'B' })
      ).split('\n')
      expect(lines[0]).toContain('insert_blocks changed the document.')
      expect(lines.at(-1)).toBe(
        keep
          ? 'Read block b2 with read_document before you change it.'
          : 'Read block b2 again before you change it.'
      )
    })
  }
})

describe('the approved state of a host tool', () => {
  it('is the state when run starts without canUse', async () => {
    const states: boolean[] = []
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({
          ...wordCount,
          run: (input, context) => {
            states.push(
              context.approvedState === context.ctx.get(editorViewCtx).state
            )
            return wordCount.run(input, context)
          },
        })
      },
    })
    await session.call('count_words', {})
    expect(states).toEqual([true])
  })

  it('is the state before the wait for canUse', async () => {
    let allow!: (value: boolean) => void
    const { editor, session } = await createSession('First\n\nSecond', {
      canUse: () => new Promise<boolean>((resolve) => (allow = resolve)),
      buildTools: (builder) => {
        builder.add({
          ...appendNote,
          run: (input, context) => {
            const { after } = input as { after: string }
            const { state } = context.ctx.get(editorViewCtx)
            const now = resolveBlockRef(state, after)
            const approved = resolveBlockRef(context.approvedState, after)
            if (!now || approved?.rev !== now.rev)
              return {
                ok: false,
                error: { code: 'stale', message: `Block ${after} changed.` },
              }
            return appendNote.run(input, context)
          },
        })
      },
    })
    const view = editor.ctx.get(editorViewCtx)
    const before = view.state

    const pending = session.call('append_note', { after: 'b1' })
    view.dispatch(view.state.tr.insertText('!', 6))
    allow(true)
    expect(failure(await pending)).toEqual({
      code: 'stale',
      message: 'Block b1 changed.',
    })

    const other = session.call('append_note', { after: 'b2' })
    view.dispatch(view.state.tr.insertText('!', 2))
    allow(true)
    expect(content(await other)).toBe('Added a note after b2.')
    expect(view.state).not.toBe(before)
  })
})

describe('the tool list of a session', () => {
  it('throws for an async buildTools, and starts no session', async () => {
    const { editor } = await createEditor('Text', {
      buildTools: async (builder) => {
        builder.add(wordCount)
      },
    })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      new TypeError(
        'agentConfig.buildTools must be synchronous. It returned a promise. Add the tools before the callback returns.'
      )
    )
    expect(editor.ctx.get(agentSessionCtx.key)).toBeNull()
  })

  it('handles the rejection of an async buildTools', async () => {
    const callbacks: AgentConfig['buildTools'][] = [
      async () => {
        throw new Error('The tools failed')
      },
      async (builder) => {
        await Promise.resolve()
        builder.add(wordCount)
      },
    ]
    for (const buildTools of callbacks) {
      const { editor } = await createEditor('Text', { buildTools })
      expect(() =>
        editor.action(createAgentSession({ mode: 'direct' }))
      ).toThrow('agentConfig.buildTools must be synchronous.')
      expect(editor.ctx.get(agentSessionCtx.key)).toBeNull()
    }
    // An unhandled rejection fails the test run.
    await new Promise((resolve) => setTimeout(resolve))
  })

  it('throws when buildTools opens a session on the same editor', async () => {
    let nested: AgentSession | undefined
    let opened = false
    const { editor } = await createEditor('Text', {
      buildTools: () => {
        if (opened) return
        opened = true
        nested = editor.action(createAgentSession({ mode: 'direct' }))
      },
    })
    let error: unknown
    try {
      editor.action(createAgentSession({ mode: 'direct' }))
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(MilkdownError)
    expect((error as MilkdownError).code).toBe(ErrorCode.agentSessionActive)
    expect(editor.ctx.get(agentSessionCtx.key)).toBe(nested)
    expect(content(await nested!.call('get_outline', {}))).toContain('b1')
  })

  it('leaves no part of the session when buildTools throws', async () => {
    let nested: AgentSession | undefined
    let opened = false
    const { editor } = await createEditor('Text', {
      buildTools: () => {
        if (opened) return
        opened = true
        nested = editor.action(createAgentSession({ mode: 'direct' }))
        throw new Error('The tools failed')
      },
    })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      'The tools failed'
    )
    expect(editor.ctx.get(agentSessionCtx.key)).toBe(nested)
    nested!.dispose()
    expect(editor.ctx.get(agentSessionCtx.key)).toBeNull()
    const session = editor.action(createAgentSession({ mode: 'direct' }))
    expect(editor.ctx.get(agentSessionCtx.key)).toBe(session)
  })

  it('keeps the fields of a definition from the time of add', async () => {
    const definition = { ...wordCount }
    const { session } = await createSession('One two', {
      buildTools: (builder) => {
        builder.add(definition)
      },
    })
    Object.assign(definition, {
      description: 'Changed.',
      run: () => ({ ok: true, content: 'Changed.' }),
    })
    const tool = session.tools.find((item) => item.name === 'count_words')!
    expect(tool.description).toBe('Count the words of the document.')
    expect(content(await session.call('count_words', {}))).toBe(
      'The document has 2 words.'
    )
  })

  it('freezes the list and each tool', async () => {
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add(wordCount)
      },
    })
    expect(Object.isFrozen(session.tools)).toBe(true)
    for (const tool of session.tools) expect(Object.isFrozen(tool)).toBe(true)
    expect(() => {
      ;(session.tools[0] as { name: string }).name = 'other'
    }).toThrow(TypeError)
  })

  it('accepts a schema with other keywords', async () => {
    const inputSchema: JSONSchema = {
      type: 'object',
      properties: {
        size: { type: ['integer', 'null'], default: null },
        url: { type: 'string', format: 'uri' },
        mode: { anyOf: [{ const: 'a' }, { const: 'b' }] },
      },
      additionalProperties: false,
    }
    const { session } = await createSession('Text', {
      buildTools: (builder) => {
        builder.add({ ...wordCount, inputSchema })
      },
    })
    const tool = session.tools.find((item) => item.name === 'count_words')!
    expect(tool.inputSchema).toBe(inputSchema)
    expect(toAnthropicTools([tool])[0]!.input_schema).toEqual(inputSchema)
  })
})
