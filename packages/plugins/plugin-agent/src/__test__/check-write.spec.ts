import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { parserCtx, serializerCtx } from '@milkdown/core'
import {
  acceptAllDiffsCmd,
  computeAcceptedDoc,
  diff,
  diffConfig,
  diffPluginKey,
  startDiffReviewCmd,
} from '@milkdown/plugin-diff'
import { history } from '@milkdown/plugin-history'
import { closeHistory, undoDepth } from '@milkdown/prose/history'
import { callCommand } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  AgentConfig,
  AgentSessionMode,
  AgentToolDefinition,
  AgentWrite,
} from '..'

import { agentConfig, getBlockRefs } from '..'
import { openSession } from '../session'
import { readTools, writeTools } from '../tools'
import { content, createEditor, failure } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
})

async function setup(
  mode: AgentSessionMode,
  value: string,
  config: Partial<AgentConfig> = {},
  plugins: MilkdownPlugin[] = []
) {
  const { editor, view } = await createEditor(value, config, [
    ...diff,
    ...plugins,
  ])
  const { session, context } = editor.action((ctx) =>
    openSession(ctx, [...readTools, ...writeTools], mode)
  )
  const serialize = editor.ctx.get(serializerCtx)
  const call = (name: string, input: unknown) => session.call(name, input)
  const markdown = () => serialize(view.state.doc)
  const working = () => serialize(context.getState().doc)
  const workingRefs = () =>
    getBlockRefs(context.getState()).map(({ ref, rev }) => `${ref}@${rev}`)
  const reads = () =>
    Object.fromEntries(
      [...context.reads].map(([ref, { rev, full }]) => [
        ref,
        `${rev}${full ? ' full' : ' part'}`,
      ])
    )
  const readAll = () => call('read_document', {})
  const parse = (text: string) => editor.ctx.get(parserCtx)(text) as Node
  return {
    editor,
    view,
    session,
    context,
    call,
    markdown,
    working,
    workingRefs,
    reads,
    readAll,
    parse,
  }
}

const refusedText = (tool: string, reason: string) =>
  `The host does not allow this change of ${tool}, so the document did not change. This call did not change the refs or your reads. Do not try the same change again. Make a different change that follows the reason of the host, or tell the user why you cannot make the change. The reason of the host:\n${reason}`

/// One write of each write tool on the document `A\n\nB`, with the
/// markdown of the document after it.
const writes = [
  ['edit_block', { block: 'b1', old_text: 'A', new_text: 'Z' }, 'Z\n\nB\n'],
  ['replace_blocks', { from: 'b1', markdown: 'Z' }, 'Z\n\nB\n'],
  ['insert_blocks', { after: 'b1', markdown: 'Z' }, 'A\n\nZ\n\nB\n'],
  ['delete_blocks', { from: 'b2' }, 'A\n'],
] as const

const modes = ['direct', 'review'] as const

describe.each(modes)('checkWrite in the %s mode', (mode) => {
  it.each(writes)(
    'allows %s and gives the tool, the input and the documents',
    async (tool, input, expected) => {
      const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
      const { call, readAll, markdown, working, parse } = await setup(
        mode,
        'A\n\nB',
        { checkWrite }
      )
      await readAll()
      content(await call(tool, input))
      expect(working()).toBe(expected)
      expect(markdown()).toBe(mode === 'direct' ? expected : 'A\n\nB\n')

      expect(checkWrite).toHaveBeenCalledTimes(1)
      const write = checkWrite.mock.calls[0]![0]
      expect(write.tool).toBe(tool)
      expect(write.input).toEqual(input)
      expect(write.before.eq(parse('A\n\nB'))).toBe(true)
      expect(write.after.eq(parse(expected))).toBe(true)
    }
  )

  // The documents after the writes of `writes` on `A\n\nB\n\nD`.
  const afterRefused: Record<string, string> = {
    edit_block: 'Z\n\nB\n\nD\n',
    replace_blocks: 'Z\n\nB\n\nD\n',
    insert_blocks: 'A\n\nZ\n\nB\n\nD\n',
    delete_blocks: 'A\n\nD\n',
  }

  it.each(writes)(
    'refuses %s and keeps the document, the refs, the reads and the pending changes',
    async (tool, input) => {
      let reason: string | undefined = 'Keep the blocks as they are.'
      const checkWrite = vi.fn(() => reason)
      const { session, call, readAll, markdown, working, workingRefs, reads } =
        await setup(mode, 'A\n\nB\n\nC', { checkWrite })
      await readAll()
      // A pending change in the review mode, a change in the direct mode.
      reason = undefined
      content(
        await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'D' })
      )
      reason = 'Keep the blocks as they are.'
      const before = {
        markdown: markdown(),
        working: working(),
        refs: workingRefs(),
        reads: reads(),
        pending: session.pending,
      }

      expect(failure(await call(tool, input))).toEqual({
        code: 'refused',
        message: refusedText(tool, 'Keep the blocks as they are.'),
      })
      expect(markdown()).toBe(before.markdown)
      expect(working()).toBe(before.working)
      expect(workingRefs()).toEqual(before.refs)
      expect(reads()).toEqual(before.reads)
      expect(session.pending).toEqual(before.pending)

      // The next write that the hook allows works, also with the same
      // reads.
      reason = undefined
      content(await call(tool, input))
      expect(working()).toBe(afterRefused[tool])
    }
  )

  it('gives the documents of an edit that splits a block', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { call, parse } = await setup(mode, 'A one\n\nB', { checkWrite })
    content(
      await call('edit_block', {
        block: 'b1',
        old_text: 'A one',
        new_text: 'A\n\none',
      })
    )
    const write = checkWrite.mock.calls[0]![0]
    expect(write.before.childCount).toBe(2)
    expect(write.after.eq(parse('A\n\none\n\nB'))).toBe(true)
    expect([write.index, write.removed, write.added]).toEqual([0, 1, 2])
  })

  it('gives the documents of a delete of all blocks', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { call, readAll, parse } = await setup(mode, 'A\n\nB', {
      checkWrite,
    })
    await readAll()
    content(await call('delete_blocks', { from: 'b1', to: 'b2' }))
    const write = checkWrite.mock.calls[0]![0]
    expect(write.before.eq(parse('A\n\nB'))).toBe(true)
    // A document must have one block: the empty paragraph that the
    // write leaves.
    expect(write.after.childCount).toBe(1)
    expect(write.after.firstChild!.type.name).toBe('paragraph')
    expect(write.after.firstChild!.content.size).toBe(0)
    expect([write.index, write.removed, write.added]).toEqual([0, 2, 1])
  })

  it('cuts a long reason', async () => {
    const reason = `  ${'x'.repeat(5000)}  `
    const { call } = await setup(mode, 'A', { checkWrite: () => reason })
    const error = failure(
      await call('insert_blocks', { after: 'b1', markdown: 'B' })
    )
    expect(error.code).toBe('refused')
    expect(error.message).toBe(
      refusedText('insert_blocks', `${'x'.repeat(1000)}…`)
    )
  })

  it('returns internal_error, reports the error and does not change the document when the hook throws', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const thrown = new Error('the rule failed')
    const { call, markdown, working } = await setup(mode, 'A', {
      checkWrite: () => {
        throw thrown
      },
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    ).toEqual({
      code: 'internal_error',
      message:
        'insert_blocks failed with an internal error: the rule failed. The cause is not your input. The same call can fail again. Try a different call, or tell the user.',
    })
    expect(markdown()).toBe('A\n')
    expect(working()).toBe('A\n')
    expect(errors).toHaveBeenCalledWith(
      '[Milkdown]: agentConfig.checkWrite failed.',
      thrown
    )
  })

  it('returns internal_error for a hook that returns a promise', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const checkWrite = vi.fn(async () => undefined)
    const { call, markdown, working, session } = await setup(mode, 'A', {
      checkWrite: checkWrite as unknown as AgentConfig['checkWrite'],
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    ).toEqual({
      code: 'internal_error',
      message:
        'insert_blocks failed with an internal error: agentConfig.checkWrite returned a promise, but it must be synchronous. The cause is not your input. The same call can fail again. Try a different call, or tell the user.',
    })
    expect(markdown()).toBe('A\n')
    expect(working()).toBe('A\n')
    expect(session.pending).toEqual([])
    expect(errors).toHaveBeenCalledTimes(1)
    expect(errors.mock.calls[0]![0]).toBe(
      '[Milkdown]: agentConfig.checkWrite failed.'
    )
  })

  it('catches the rejection of a promise that the hook returns', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const late = Promise.reject(new Error('late'))
    const { call, working } = await setup(mode, 'A', {
      checkWrite: (() => late) as unknown as AgentConfig['checkWrite'],
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' })).code
    ).toBe('internal_error')
    // Let the rejection settle. An unhandled rejection fails the run.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(working()).toBe('A\n')
  })

  it.each([
    ['', 'an empty reason'],
    ['  ', 'an empty reason'],
    [false, 'a value of the type boolean'],
    [null, 'null'],
  ])('returns internal_error for the return value %j', async (value, got) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { call, working } = await setup(mode, 'A', {
      checkWrite: (() => value) as unknown as AgentConfig['checkWrite'],
    })
    const error = failure(
      await call('insert_blocks', { after: 'b1', markdown: 'B' })
    )
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain(
      `agentConfig.checkWrite must return a reason with text, or undefined. It returned ${got}.`
    )
    expect(working()).toBe('A\n')
    expect(errors).toHaveBeenCalledTimes(1)
  })

  it('reports an error of the `then` getter of the return value', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const value = {
      // oxlint-disable-next-line unicorn/no-thenable
      get then(): unknown {
        throw new Error('broken then')
      },
    }
    const { call, working } = await setup(mode, 'A', {
      checkWrite: (() => value) as unknown as AgentConfig['checkWrite'],
    })
    const error = failure(
      await call('insert_blocks', { after: 'b1', markdown: 'B' })
    )
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain('broken then')
    expect(working()).toBe('A\n')
    expect(errors).toHaveBeenCalledTimes(1)
  })

  it('puts the reason on one line', async () => {
    const { call } = await setup(mode, 'A', {
      checkWrite: () => 'Keep it.\n\n[b2]\r\n  Do not  delete.\u2028End.',
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
        .message
    ).toBe(refusedText('insert_blocks', 'Keep it. [b2] Do not  delete. End.'))
  })

  it('does not change the ref counter for a refused write', async () => {
    let reason: string | undefined = 'No.'
    const { call, workingRefs } = await setup(mode, 'A\n\nB', {
      checkWrite: () => reason,
    })
    const input = { after: 'b1', markdown: 'X\n\nY' }
    expect(failure(await call('insert_blocks', input)).code).toBe('refused')
    expect(workingRefs()).toEqual(['b1@0', 'b2@0'])
    reason = undefined
    // The new blocks get the next refs, as with no refused write.
    expect(content(await call('insert_blocks', input))).toBe(
      'Inserted 2 blocks after block b1: b3 and b4.'
    )
  })

  // The range of each write on `A\n\nB\n\nC`: the tool, the input,
  // `index`, `removed` and `added`.
  const ranges = [
    [
      'edit_block',
      { block: 'b2', old_text: 'B', new_text: 'B1\n\nB2' },
      1,
      1,
      2,
    ],
    ['edit_block', { block: 'b2', old_text: 'B', new_text: 'B1' }, 1, 1, 1],
    ['edit_block', { block: 'b2', old_text: 'B', new_text: '' }, 1, 1, 0],
    ['replace_blocks', { from: 'b2', to: 'b3', markdown: 'X' }, 1, 2, 1],
    ['replace_blocks', { from: 'b1', markdown: 'X\n\nY' }, 0, 1, 2],
    ['insert_blocks', { after: 'b1', markdown: 'X\n\nY' }, 1, 0, 2],
    ['insert_blocks', { after: 'start', markdown: 'X' }, 0, 0, 1],
    ['insert_blocks', { after: 'b3', markdown: 'X' }, 3, 0, 1],
    ['delete_blocks', { from: 'b2' }, 1, 1, 0],
    ['delete_blocks', { from: 'b1', to: 'b3' }, 0, 3, 1],
  ] as const

  it.each(ranges)(
    'gives the range of %s %j',
    async (tool, input, index, removed, added) => {
      const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
      const { call, readAll } = await setup(mode, 'A\n\nB\n\nC', {
        checkWrite,
      })
      await readAll()
      content(await call(tool, input))
      const write = checkWrite.mock.calls[0]![0]
      expect([write.index, write.removed, write.added]).toEqual([
        index,
        removed,
        added,
      ])
      // The blocks around the range are the same.
      const { before, after } = write
      expect(after.childCount).toBe(before.childCount - removed + added)
      for (let i = 0; i < index; i++)
        expect(after.child(i).eq(before.child(i))).toBe(true)
      for (let i = index + removed; i < before.childCount; i++)
        expect(after.child(i - removed + added).eq(before.child(i))).toBe(true)
    }
  )

  it('gives added 1 for an edit that empties the only block', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { call } = await setup(mode, 'A', { checkWrite })
    content(
      await call('edit_block', { block: 'b1', old_text: 'A', new_text: '' })
    )
    const write = checkWrite.mock.calls[0]![0]
    expect([write.index, write.removed, write.added]).toEqual([0, 1, 1])
    expect(write.after.child(0).content.size).toBe(0)
  })

  it('does not call the hook when canUse denies the call', async () => {
    const checkWrite = vi.fn(() => 'No.')
    const { call } = await setup(mode, 'A', {
      canUse: (tool) => tool.readOnly,
      checkWrite,
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' })).code
    ).toBe('denied')
    expect(checkWrite).not.toHaveBeenCalled()
  })

  it('does not call the hook for a stale write', async () => {
    const checkWrite = vi.fn(() => 'No.')
    const { call } = await setup(mode, 'A', { checkWrite })
    expect(
      failure(await call('replace_blocks', { from: 'b1', markdown: 'B' })).code
    ).toBe('stale')
    expect(checkWrite).not.toHaveBeenCalled()
  })

  it('does not call the hook for an input error or a write that changes nothing', async () => {
    const checkWrite = vi.fn(() => 'No.')
    const { call, readAll } = await setup(mode, 'A', { checkWrite })
    await readAll()
    expect(
      failure(
        await call('edit_block', { block: 'b1', old_text: 'X', new_text: 'Y' })
      ).code
    ).toBe('no_match')
    expect(
      content(await call('replace_blocks', { from: 'b1', markdown: 'A' }))
    ).toContain('did not change')
    expect(checkWrite).not.toHaveBeenCalled()
  })

  it('reads the hook at each write', async () => {
    const { editor, call, working } = await setup(mode, 'A')
    content(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    editor.ctx.update(agentConfig.key, (prev) => ({
      ...prev,
      checkWrite: () => 'No more blocks.',
    }))
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'C' })).code
    ).toBe('refused')
    expect(working()).toBe('A\n\nB\n')
  })

  it('does not call the hook for dispatch of a host tool', async () => {
    const checkWrite = vi.fn(() => 'No.')
    const addEnd: AgentToolDefinition = {
      name: 'add_end',
      description: 'Add a paragraph at the end.',
      inputSchema: { type: 'object' },
      readOnly: false,
      run: (_input, { getState, dispatch }) => {
        const state = getState()
        const node = state.schema.nodes.paragraph!.create(
          null,
          state.schema.text('End')
        )
        if (!dispatch(state.tr.insert(state.doc.content.size, node)))
          return {
            ok: false,
            error: { code: 'editor_locked', message: 'Locked.' },
          }
        return { ok: true, content: 'Added.' }
      },
    }
    const { call, working } = await setup(mode, 'A', {
      checkWrite,
      buildTools: (builder) => {
        builder.add(addEnd)
      },
    })
    expect(content(await call('add_end', {}))).toBe('Added.')
    expect(working()).toBe('A\n\nEnd\n')
    expect(checkWrite).not.toHaveBeenCalled()
  })
})

describe('checkWrite in the direct mode', () => {
  it('does not call the history adapter or add an undo step for a refused write', async () => {
    let reason: string | undefined = 'No.'
    const beginWrite = vi.fn((tr: Transaction) => closeHistory(tr))
    const endWrite = vi.fn((state: EditorState) => closeHistory(state.tr))
    const { view, call, markdown } = await setup(
      'direct',
      'A',
      { history: { beginWrite, endWrite }, checkWrite: () => reason },
      history
    )
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' })).code
    ).toBe('refused')
    expect(beginWrite).not.toHaveBeenCalled()
    expect(endWrite).not.toHaveBeenCalled()
    expect(undoDepth(view.state)).toBe(0)

    reason = undefined
    content(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    expect(markdown()).toBe('A\n\nB\n')
    expect(beginWrite).toHaveBeenCalledTimes(1)
    expect(undoDepth(view.state)).toBe(1)
  })

  it('returns editor_locked for a read-only editor, and does not call the hook', async () => {
    const checkWrite = vi.fn(() => 'No.')
    const { view, call } = await setup('direct', 'A', { checkWrite })
    view.setProps({ editable: () => false })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'B' })).code
    ).toBe('editor_locked')
    expect(checkWrite).not.toHaveBeenCalled()
  })

  it('calls the hook before the dispatch to an editor that a plugin locks', async () => {
    let reason: string | undefined = 'No.'
    const checkWrite = vi.fn(() => reason)
    const { editor, call, markdown } = await setup('direct', 'A', {
      checkWrite,
    })
    // The diff plugin filters out the transactions of other code while
    // a review is active.
    editor.action(callCommand(startDiffReviewCmd.key, 'B'))
    const input = { after: 'b1', markdown: 'C' }
    expect(failure(await call('insert_blocks', input)).code).toBe('refused')
    reason = undefined
    expect(failure(await call('insert_blocks', input)).code).toBe(
      'editor_locked'
    )
    expect(checkWrite).toHaveBeenCalledTimes(2)
    expect(markdown()).toBe('A\n')
  })

  it('returns internal_error for a hook that changes the document', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { view, call, markdown } = await setup('direct', 'A', {
      checkWrite: () => {
        view.dispatch(view.state.tr.insertText('hook ', 1))
        return undefined
      },
    })
    const error = failure(
      await call('insert_blocks', { after: 'b1', markdown: 'B' })
    )
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain(
      'agentConfig.checkWrite changed the editor or the agent session. It must not change them.'
    )
    // Only the change of the hook is in the document.
    expect(markdown()).toBe('hook A\n')
    expect(errors).toHaveBeenCalledTimes(1)
  })

  it('gives the document of the editor as workingDoc', async () => {
    const { view, session } = await setup('direct', 'A')
    expect(session.workingDoc).toBe(view.state.doc)
  })
})

describe('checkWrite in the review mode', () => {
  it('gives the working document with the pending changes as before', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { call, parse } = await setup('review', 'A\n\nB', { checkWrite })
    content(
      await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'A1' })
    )
    content(
      await call('edit_block', { block: 'b1', old_text: 'A1', new_text: 'A2' })
    )
    const write = checkWrite.mock.calls[1]![0]
    expect(write.before.eq(parse('A1\n\nB'))).toBe(true)
    expect(write.after.eq(parse('A2\n\nB'))).toBe(true)
  })

  it('gives the index in the working document', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { call, markdown } = await setup('review', 'A\n\nB', {
      checkWrite,
    })
    content(await call('insert_blocks', { after: 'start', markdown: 'P' }))
    content(
      await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'B1' })
    )
    const write = checkWrite.mock.calls[1]![0]
    // `b2` is the third block of the working document, after the
    // pending block.
    expect([write.index, write.removed, write.added]).toEqual([2, 1, 1])
    expect(write.before.child(2).textContent).toBe('B')
    expect(markdown()).toBe('A\n\nB\n')
  })

  it('sends no change event for a refused write', async () => {
    let reason: string | undefined
    const { session, call } = await setup('review', 'A\n\nB', {
      checkWrite: () => reason,
    })
    content(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
    await new Promise<void>((resolve) => queueMicrotask(resolve))
    const change = vi.fn()
    session.on('change', change)
    reason = 'No.'
    expect(
      failure(await call('insert_blocks', { after: 'b2', markdown: 'Y' })).code
    ).toBe('refused')
    await new Promise<void>((resolve) => queueMicrotask(resolve))
    expect(change).not.toHaveBeenCalled()
  })

  it('puts the notice of a dropped change in front of a refused result', async () => {
    let reason: string | undefined
    const { view, session, call } = await setup('review', 'A\n\nB', {
      checkWrite: () => reason,
    })
    content(
      await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'A1' })
    )
    // The user changes the block of the pending change, which drops it.
    view.dispatch(view.state.tr.insertText('user ', 1))
    expect(session.pending).toEqual([])
    reason = 'No.'
    const error = failure(
      await call('insert_blocks', { after: 'b2', markdown: 'Y' })
    )
    expect(error.code).toBe('refused')
    const [notice, ...rest] = error.message.split('\n')
    expect(notice).toBe(
      'Your change of block b1 was dropped, because someone else changed block b1.'
    )
    expect(rest.slice(-2).join('\n')).toBe(refusedText('insert_blocks', 'No.'))
  })

  it('returns internal_error for a hook that calls discard', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    let discard = false
    const { session, call, working } = await setup('review', 'A', {
      checkWrite: () => {
        if (discard) session.discard()
        return undefined
      },
    })
    content(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    discard = true
    const error = failure(
      await call('insert_blocks', { after: 'b1', markdown: 'C' })
    )
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain(
      'agentConfig.checkWrite changed the editor or the agent session.'
    )
    expect(working()).toBe('A\n')
    expect(errors).toHaveBeenCalledTimes(1)
  })

  it('returns editor_locked during the review of the session, and does not call the hook', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { session, call } = await setup('review', 'A', { checkWrite })
    content(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
    expect(session.commit().status).toBe('review')
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'C' })).code
    ).toBe('editor_locked')
    expect(checkWrite).toHaveBeenCalledTimes(1)
  })

  it('does not call the hook at commit, and commit proposes workingDoc', async () => {
    const checkWrite = vi.fn<(write: AgentWrite) => string | undefined>()
    const { editor, view, session, call } = await setup('review', 'A\n\nB', {
      checkWrite,
    })
    content(
      await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'B1' })
    )
    // The user changes another block before the commit.
    view.dispatch(view.state.tr.insertText('user ', 1))
    const proposed = session.workingDoc
    expect(proposed).not.toBe(view.state.doc)

    expect(session.commit().status).toBe('review')
    expect(checkWrite).toHaveBeenCalledTimes(1)
    expect(diffPluginKey.getState(view.state)?.active).toBe(true)
    editor.action(callCommand(acceptAllDiffsCmd.key))
    expect(view.state.doc.eq(proposed)).toBe(true)
  })

  it('proposes the accepted document of workingDoc', async () => {
    // The refs count the marker of a list, and the diff does not.
    const { editor, view, session, call, readAll } = await setup(
      'review',
      '* a\n* b\n\nM\n\nB',
      { ignoreAttrs: {} }
    )
    await readAll()
    content(await call('replace_blocks', { from: 'b1', markdown: '- a\n- c' }))
    content(
      await call('edit_block', { block: 'b3', old_text: 'B', new_text: 'B1' })
    )
    const live = view.state.doc
    const proposed = session.workingDoc
    expect(proposed.firstChild!.attrs.marker).toBe('-')
    const expected = computeAcceptedDoc(
      live,
      proposed,
      editor.ctx.get(diffConfig.key)
    )

    expect(session.commit().status).toBe('review')
    expect(diffPluginKey.getState(view.state)!.newDoc.eq(expected)).toBe(true)
    editor.action(callCommand(acceptAllDiffsCmd.key))
    expect(view.state.doc.eq(proposed)).toBe(false)
    expect(view.state.doc.firstChild!.attrs.marker).toBe('*')
    expect(view.state.doc.textContent).toBe(proposed.textContent)
  })
})
