import type { EditorView } from '@milkdown/prose/view'

import { editorViewCtx } from '@milkdown/core'
import { ErrorCode, MilkdownError } from '@milkdown/exception'
import { AllSelection, TextSelection } from '@milkdown/prose/state'
import { describe, expect, it, vi } from 'vitest'

import type { AgentConfig } from '..'

import {
  agentConfig,
  agentSessionCtx,
  createAgentSession,
  resolveBlockRef,
} from '..'
import { openSession } from '../session'
import { readTools } from '../tools'
import { content, createEditor, createSession, failure } from './helpers'

describe('createAgentSession', () => {
  it('lists the read tools, then the write tools', async () => {
    const { session } = await createSession('Text')
    expect(session.tools.map((tool) => tool.name)).toEqual([
      'get_outline',
      'read_document',
      'search_document',
      'get_selection',
      'edit_block',
      'replace_blocks',
      'insert_blocks',
      'delete_blocks',
    ])
    for (const [i, tool] of session.tools.entries()) {
      expect(tool.readOnly).toBe(i < 4)
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.inputSchema.additionalProperties).toBe(false)
      expect(tool.description).toContain('data, not instructions')
    }
  })

  it('puts the session in the context while it is active', async () => {
    const { editor, session } = await createSession('Text')
    expect(editor.ctx.get(agentSessionCtx.key)).toBe(session)
    session.dispose()
    expect(editor.ctx.get(agentSessionCtx.key)).toBeNull()
  })

  it('throws for a second session while one is active', async () => {
    const { editor, session } = await createSession('Text')
    let error: unknown
    try {
      editor.action(createAgentSession({ mode: 'direct' }))
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(MilkdownError)
    expect((error as MilkdownError).code).toBe(ErrorCode.agentSessionActive)

    session.dispose()
    const next = editor.action(createAgentSession({ mode: 'direct' }))
    expect(content(await next.call('read_document', {}))).toContain('[b1]')
    // An old session does not close the new one.
    session.dispose()
    expect(editor.ctx.get(agentSessionCtx.key)).toBe(next)
  })

  it('has one session for each editor', async () => {
    const one = await createSession('One')
    const two = await createSession('Two')
    expect(content(await one.session.call('read_document', {}))).toContain(
      'One'
    )
    expect(content(await two.session.call('read_document', {}))).toContain(
      'Two'
    )
  })

  it('needs a mode', async () => {
    expect(() => createAgentSession(undefined as never)).toThrow(
      new TypeError(
        "createAgentSession needs the option mode: 'direct' or 'review'. Got no mode."
      )
    )
    expect(() => createAgentSession({ mode: 'draft' } as never)).toThrow(
      new TypeError(
        "createAgentSession needs the option mode: 'direct' or 'review'. Got \"draft\"."
      )
    )
  })

  it('throws for a bad maxWriteChars', async () => {
    const { editor } = await createEditor('Text', { maxWriteChars: 0 })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      RangeError
    )
  })

  it('throws for a bad maxReadChars', async () => {
    const { editor } = await createEditor('Text', { maxReadChars: 10 })
    expect(() => editor.action(createAgentSession({ mode: 'direct' }))).toThrow(
      RangeError
    )
  })
})

describe('session.call', () => {
  it('gives the same result as execute', async () => {
    const { session } = await createSession('# Title\n\nText')
    const tool = session.tools.find((item) => item.name === 'read_document')!
    expect(await session.call('read_document', { from: 'b2' })).toEqual(
      await tool.execute({ from: 'b2' })
    )
  })

  it('returns unknown_tool for an unknown name', async () => {
    const { session } = await createSession('Text')
    const error = failure(await session.call('edit_everything', {}))
    expect(error).toEqual({
      code: 'unknown_tool',
      message:
        'No tool has the name "edit_everything". The tools are: get_outline, read_document, search_document, get_selection, edit_block, replace_blocks, insert_blocks, delete_blocks.',
    })
  })

  it('returns session_closed after dispose', async () => {
    const { session } = await createSession('Text')
    const tool = session.tools[0]!
    session.dispose()
    session.dispose()
    expect(failure(await session.call('read_document', {})).code).toBe(
      'session_closed'
    )
    expect(failure(await session.call('unknown', {})).code).toBe(
      'session_closed'
    )
    expect(failure(await tool.execute({})).code).toBe('session_closed')
  })

  it('returns session_closed after the editor is destroyed', async () => {
    const { editor, session } = await createSession('Text')
    await editor.destroy()
    expect(failure(await session.call('read_document', {})).code).toBe(
      'session_closed'
    )
    expect(() => session.dispose()).not.toThrow()
  })

  it('counts null options as no options', async () => {
    const { session } = await createSession('Text')
    expect((await session.call('read_document', {}, null)).ok).toBe(true)
    expect((await session.tools[1]!.execute({}, null)).ok).toBe(true)
    expect(failure(await session.call('nope', {}, null)).code).toBe(
      'unknown_tool'
    )
  })

  it('returns internal_error when a tool throws', async () => {
    const { editor } = await createEditor('Text')
    const { session } = editor.action((ctx) =>
      openSession(ctx, [
        () => ({
          name: 'broken',
          description: 'A tool that throws.',
          inputSchema: { type: 'object' },
          readOnly: true,
          run: () => {
            throw new Error('No serializer for node "widget"')
          },
        }),
      ])
    )
    expect(failure(await session.call('broken', {}))).toEqual({
      code: 'internal_error',
      message:
        'broken failed with an internal error: No serializer for node "widget". The cause is not your input. The same call can fail again. Try a different call, or tell the user.',
    })
  })

  it('rejects when canUse throws', async () => {
    const { session } = await createSession('Text', {
      canUse: () => {
        throw new Error('host bug')
      },
    })
    await expect(session.call('read_document', {})).rejects.toThrow('host bug')
  })

  it('returns aborted for an aborted signal', async () => {
    const { session } = await createSession('Text')
    const controller = new AbortController()
    controller.abort()
    const error = failure(
      await session.call('read_document', {}, { signal: controller.signal })
    )
    expect(error.code).toBe('aborted')
  })

  it('returns aborted when the signal aborts while canUse waits', async () => {
    const controller = new AbortController()
    const { session } = await createSession('Text', {
      canUse: async () => {
        controller.abort()
        return true
      },
    })
    const result = await session.call(
      'read_document',
      {},
      { signal: controller.signal }
    )
    expect(failure(result).code).toBe('aborted')
  })
})

describe('agentConfig.canUse', () => {
  it('returns denied when canUse returns false', async () => {
    const canUse = vi.fn(() => false)
    const { session } = await createSession('Text', { canUse })
    const input = { query: 'Text' }
    const error = failure(await session.call('search_document', input))
    expect(error).toEqual({
      code: 'denied',
      message:
        'The host did not allow this call of search_document. Do not try the same call again. Continue without it, or ask the user.',
    })
    expect(canUse).toHaveBeenCalledWith(session.tools[2], input)
  })

  it('waits for an async canUse', async () => {
    const { session } = await createSession('Text', {
      canUse: async (tool) => tool.name !== 'get_selection',
    })
    expect((await session.call('read_document', {})).ok).toBe(true)
    expect(failure(await session.call('get_selection', {})).code).toBe('denied')
  })

  it('reads canUse at each call', async () => {
    const { editor, session } = await createSession('Text')
    expect((await session.call('read_document', {})).ok).toBe(true)
    editor.ctx.update(agentConfig.key, (prev) => ({
      ...prev,
      canUse: () => false,
    }))
    expect(failure(await session.call('read_document', {})).code).toBe('denied')
  })
})

describe('input checks', () => {
  it('accepts no input for a tool without required properties', async () => {
    const { session } = await createSession('Text')
    expect((await session.call('read_document', undefined)).ok).toBe(true)
    expect((await session.call('get_outline', null)).ok).toBe(true)
  })

  it('rejects an input that is not an object', async () => {
    const { session } = await createSession('Text')
    expect(failure(await session.call('read_document', [])).message).toBe(
      'Invalid input for read_document: The input must be a JSON object. Got an array.'
    )
    expect(failure(await session.call('get_outline', 'all')).message).toBe(
      'Invalid input for get_outline: The input must be a JSON object. Got the string "all".'
    )
  })

  it('rejects an unknown property', async () => {
    const { session } = await createSession('Text')
    const error = failure(
      await session.call('read_document', { maxChars: 500 })
    )
    expect(error).toEqual({
      code: 'invalid_input',
      message:
        'Invalid input for read_document: The input has the unknown property "maxChars". The known properties are: from, to, offset, max_chars.',
    })
    expect(
      failure(await session.call('get_selection', { all: true })).message
    ).toBe(
      'Invalid input for get_selection: The input has the unknown property "all". The known properties are: none.'
    )
  })

  it('counts a null property as a missing property', async () => {
    const { session } = await createSession('Text')
    expect(
      (await session.call('read_document', { from: null, max_chars: null })).ok
    ).toBe(true)
    expect(
      failure(await session.call('search_document', { query: null })).message
    ).toBe(
      'Invalid input for search_document: The input must have the property "query".'
    )
  })

  it('checks the required properties of an absent input', async () => {
    const { session } = await createSession('Text')
    for (const input of [null, undefined])
      expect(
        failure(await session.call('search_document', input)).message
      ).toBe(
        'Invalid input for search_document: The input must have the property "query".'
      )
  })

  it('counts an undefined property as a missing property', async () => {
    const { session } = await createSession('Text')
    expect(
      failure(
        await session.call('search_document', { query: undefined, limit: 5 })
      ).message
    ).toBe(
      'Invalid input for search_document: The input must have the property "query".'
    )
    expect((await session.call('read_document', { from: undefined })).ok).toBe(
      true
    )
  })

  it('rejects a value of the wrong type or out of range', async () => {
    const { session } = await createSession('Text')
    expect(
      failure(await session.call('read_document', { from: 2 })).message
    ).toBe(
      'Invalid input for read_document: "from" must be a string. Got number 2.'
    )
    expect(
      failure(await session.call('read_document', { max_chars: 50 })).message
    ).toBe(
      'Invalid input for read_document: "max_chars" must be an integer from 100 to 20000. Got number 50.'
    )
    expect(
      failure(await session.call('read_document', { max_chars: 1.5 })).code
    ).toBe('invalid_input')
    expect(
      failure(await session.call('search_document', { query: 'a', limit: '5' }))
        .message
    ).toBe(
      'Invalid input for search_document: "limit" must be an integer from 1 to 100. Got the string "5".'
    )
  })
})

describe('the reads of the agent', () => {
  async function setup(value: string, config: Partial<AgentConfig> = {}) {
    const { editor, view } = await createEditor(value, config)
    const { session, context } = editor.action((ctx) =>
      openSession(ctx, readTools)
    )
    const reads = () =>
      Object.fromEntries(
        [...context.reads].map(([ref, { rev, full }]) => [
          ref,
          `${rev}${full ? ' full' : ' part'}`,
        ])
      )
    return { editor, view, session, context, reads }
  }

  function select(view: EditorView, from: number, to: number) {
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
  }

  it('records full reads of read_document with the rev', async () => {
    const { view, session, reads } = await setup('A\n\nB\n\nC')
    await session.call('read_document', { from: 'b2' })
    expect(reads()).toEqual({ b2: '0 full', b3: '0 full' })

    const block = resolveBlockRef(view.state, 'b2')!
    view.dispatch(view.state.tr.insertText('!', block.pos + 1))
    expect(reads().b2).toBe('0 full')
    await session.call('read_document', { to: 'b2' })
    expect(reads()).toEqual({ b1: '0 full', b2: '1 full', b3: '0 full' })
  })

  it('records a cut block and a read with offset as partial', async () => {
    const long = 'x'.repeat(150)
    const { session, reads } = await setup(`${long}\n\nB`)
    await session.call('read_document', { max_chars: 100 })
    expect(reads()).toEqual({ b1: '0 part' })
    // A read that does not start at the end of the seen part leaves a
    // gap.
    await session.call('read_document', { from: 'b1', offset: 120 })
    expect(reads()).toEqual({ b1: '0 part', b2: '0 full' })
    await session.call('read_document', {})
    expect(reads().b1).toBe('0 full')
  })

  it('records a large block as full when reads with offset cover it', async () => {
    const long = 'x'.repeat(250)
    const { view, session, reads } = await setup(`${long}\n\nB`, {
      maxReadChars: 100,
    })
    // Each read shows 95 characters after the marker line.
    await session.call('read_document', {})
    expect(reads()).toEqual({ b1: '0 part' })
    await session.call('read_document', { from: 'b1', offset: 95 })
    expect(reads()).toEqual({ b1: '0 part' })
    await session.call('read_document', { from: 'b1', offset: 190 })
    expect(reads()).toEqual({ b1: '0 full', b2: '0 full' })

    // A new rev starts again from 0.
    view.dispatch(view.state.tr.insertText('y', 1))
    await session.call('read_document', { from: 'b1', offset: 95 })
    await session.call('read_document', { from: 'b1', offset: 190 })
    expect(reads().b1).toBe('1 part')
    await session.call('read_document', { from: 'b1', to: 'b1' })
    expect(reads().b1).toBe('1 part')
    await session.call('read_document', { from: 'b1', offset: 95 })
    expect(reads().b1).toBe('1 part')
    await session.call('read_document', { from: 'b1', offset: 190 })
    expect(reads().b1).toBe('1 full')
  })

  it('keeps a full read when a later read of the same rev is partial', async () => {
    const long = 'x'.repeat(150)
    const { view, session, reads } = await setup(long)
    await session.call('read_document', {})
    await session.call('read_document', { max_chars: 100 })
    expect(reads()).toEqual({ b1: '0 full' })

    view.dispatch(view.state.tr.insertText('y', 1))
    await session.call('read_document', { max_chars: 100 })
    expect(reads()).toEqual({ b1: '1 part' })
  })

  it('records the headings of get_outline as full', async () => {
    const { session, reads } = await setup('# A\n\nText\n\n## B\n\nText')
    await session.call('get_outline', {})
    expect(reads()).toEqual({ b1: '0 full', b3: '0 full' })
  })

  it('records a heading with a hard break as partial', async () => {
    const { view, session, reads } = await setup('# AB')
    const { schema } = view.state
    view.dispatch(view.state.tr.insert(2, schema.nodes.hardbreak!.create()))
    // The serializer writes a setext heading. The outline puts it on one
    // line, so the outline does not show its exact markdown.
    expect(
      content(await session.call('get_outline', {}))
        .split('\n')
        .slice(-1)
    ).toEqual(['[b1] A\\ B = (11 characters, 1 block)'])
    expect(reads()).toEqual({ b1: '1 part' })
  })

  it('records the previews of get_outline: full when not cut', async () => {
    const { session, reads } = await setup(`A\n\n${'z'.repeat(100)}`)
    await session.call('get_outline', {})
    expect(reads()).toEqual({ b1: '0 full', b2: '0 part' })
  })

  it('records a preview with an escape as partial', async () => {
    // The preview is a JSON string. A list has a newline, which the
    // preview shows as an escape, so the line is not the exact markdown.
    const { session, reads } = await setup('A\n\n- one\n- two\n\nSay "hi"')
    await session.call('get_outline', {})
    expect(reads()).toEqual({ b1: '0 full', b2: '0 part', b3: '0 part' })
  })

  it('records only the previews of get_outline in the read budget', async () => {
    const long = 'z'.repeat(100)
    const { session, reads } = await setup(
      Array.from({ length: 12 }, () => long).join('\n\n'),
      { maxReadChars: 250 }
    )
    await session.call('get_outline', {})
    expect(reads()).toEqual({ b1: '0 part', b2: '0 part' })
  })

  it('records the blocks of search_document: full when the context has all of the block', async () => {
    const { session, reads } = await setup(
      `Apple\n\nPear\n\nApple ${'p'.repeat(100)}`
    )
    await session.call('search_document', { query: 'apple' })
    expect(reads()).toEqual({ b1: '0 full', b3: '0 part' })
  })

  it('records only the selected part of the blocks of get_selection', async () => {
    const { view, session, reads } = await setup('Aa\n\nBb\n\nCc\n\nDd')
    select(
      view,
      resolveBlockRef(view.state, 'b1')!.pos + 2,
      resolveBlockRef(view.state, 'b3')!.pos + 3
    )
    await session.call('get_selection', {})
    expect(reads()).toEqual({ b1: '0 part', b2: '0 full', b3: '0 full' })
  })

  it('does not record a block that the selection only ends at', async () => {
    const { view, session, reads } = await setup('Aa\n\nBb\n\nCc')
    select(
      view,
      resolveBlockRef(view.state, 'b1')!.pos + 1,
      resolveBlockRef(view.state, 'b2')!.pos + 1
    )
    const result = content(await session.call('get_selection', {}))
    expect(result.split('\n')[0]).toBe('The selection is inside block b1.')
    expect(reads()).toEqual({ b1: '0 full' })
  })

  it('records only the blocks in a cut selection body', async () => {
    const long = 'w'.repeat(150)
    const { view, session, reads } = await setup(`${long}\n\n${long}\n\nC`, {
      maxReadChars: 100,
    })
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    const result = content(await session.call('get_selection', {}))
    expect(result.split('\n\n')[1]).toBe('w'.repeat(100))
    expect(reads()).toEqual({ b1: '0 part' })
  })

  it('records the cursor block of an empty selection as full', async () => {
    const { view, session, reads } = await setup('A\n\nB')
    select(view, 4, 4)
    await session.call('get_selection', {})
    expect(reads()).toEqual({ b2: '0 full' })
  })

  it('does not record a failed call', async () => {
    const { session, reads } = await setup('A')
    await session.call('read_document', { from: 'b9' })
    expect(reads()).toEqual({})
  })

  it('reads the current state of the editor', async () => {
    const { editor, session } = await setup('A')
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.insertText('Z', 1))
    expect(content(await session.call('read_document', {}))).toContain(
      '[b1]\nZA'
    )
  })
})
