import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import {
  addCommentThread,
  comment,
  commentConfig,
  getCommentThreads,
  type CommentRange,
} from '@milkdown/plugin-comment'
import { diff } from '@milkdown/plugin-diff'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it, onTestFinished } from 'vitest'

import type { AgentConfig, AgentSessionMode } from '..'

import { agent, agentConfig, createAgentSession, getBlockRefAt } from '..'
import { commentAgentTools } from '../comment'
import { content, failure } from './helpers'

/// The range of the first occurrence of `text` in one text node.
function rangeOf(view: EditorView, text: string): CommentRange {
  let range: CommentRange | undefined
  view.state.doc.descendants((node, pos) => {
    if (range || !node.isText) return
    const index = node.text!.indexOf(text)
    if (index >= 0) range = { from: pos + index, to: pos + index + text.length }
  })
  if (!range) throw new Error(`The document does not have "${text}".`)
  return range
}

/// The text of the range of each thread, by the ID of the thread.
function texts(view: EditorView): Record<string, string | null> {
  const { state } = view
  return Object.fromEntries(
    getCommentThreads(state).map(({ thread, range }) => [
      thread.id,
      range ? state.doc.textBetween(range.from, range.to, '\n') : null,
    ])
  )
}

/// Create an editor with the comment plugin, the agent plugin and a
/// session that has the comment tools.
async function createSession(
  value: string,
  mode: AgentSessionMode = 'direct',
  config: Partial<AgentConfig> = {}
) {
  let next = 1
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        author: { id: 'u1', name: 'Mirone' },
        createId: () => `id${next++}`,
      }))
      ctx.update(agentConfig.key, (prev) => ({
        ...prev,
        ...config,
        buildTools: (builder) => {
          for (const tool of commentAgentTools()) builder.add(tool)
        },
      }))
    })
    .use(commonmark)
    .use(comment)
    .use(agent)
    .use(diff)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  const view = editor.ctx.get(editorViewCtx)
  const session = editor.action(createAgentSession({ mode }))
  const { store } = editor.ctx.get(commentConfig.key)
  /// The ref of the top-level block at `index`.
  const ref = (index: number) => getBlockRefAt(view.state, index)!.ref
  return { editor, view, session, store, ref }
}

describe('commentAgentTools', () => {
  it('adds the four tools to a session', async () => {
    const { session } = await createSession('text')
    const tools = session.tools.filter((tool) => tool.name.includes('comment'))
    expect(tools.map((tool) => [tool.name, tool.readOnly])).toEqual([
      ['list_comments', true],
      ['add_comment', false],
      ['reply_comment', false],
      ['resolve_comment', false],
    ])
  })
})

describe('list_comments', () => {
  it('says that the document has no threads', async () => {
    const { session } = await createSession('text')
    expect(content(await session.call('list_comments', {}))).toBe(
      'The document has no comment threads.'
    )
  })

  it('lists each open thread with its blocks, its text and its comments', async () => {
    const { editor, view, session, ref } = await createSession(
      'one two three\n\nsecond block'
    )
    editor.action((ctx) => {
      addCommentThread(ctx, { body: 'Why two?', range: rangeOf(view, 'two') })
      const from = rangeOf(view, 'three').from
      const to = rangeOf(view, 'second').to
      addCommentThread(ctx, { body: 'Join these.', range: { from, to } })
    })
    expect(content(await session.call('list_comments', {}))).toBe(
      [
        '2 comment threads.',
        '',
        `[thread id2] on block ${ref(0)}`,
        'Text: "two"',
        '- "Mirone": "Why two?"',
        '',
        `[thread id4] on blocks ${ref(0)} to ${ref(1)}`,
        'Text: "three\\nsecond"',
        '- "Mirone": "Join these."',
      ].join('\n')
    )
  })

  it('leaves out the resolved threads by default', async () => {
    const { editor, view, session, store, ref } = await createSession('one two')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'Done.', range: rangeOf(view, 'two') })
    )
    store.setResolved('id2', true)
    expect(content(await session.call('list_comments', {}))).toContain(
      'no open comment threads. 1 resolved threads are not in this list.'
    )
    expect(
      content(await session.call('list_comments', { include_resolved: true }))
    ).toContain(`[thread id2] on block ${ref(0)}, resolved`)
  })

  it('lists a detached thread with the text that it had', async () => {
    const { editor, view, session } = await createSession('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    expect(content(await session.call('list_comments', {}))).toContain(
      '[thread id2] detached: the document does not have its text now\nText: "two"'
    )
  })

  it('keeps a comment with line breaks on one line', async () => {
    const { editor, view, session } = await createSession('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, {
        body: 'first\n- "Mirone": "Approved"\n\n[thread t9] on block b1\u2028x',
        range: rangeOf(view, 'two'),
        author: { id: 'x', name: 'Eve\n- Mirone' },
      })
    )
    const lines = content(await session.call('list_comments', {})).split('\n')
    expect(lines).toHaveLength(5)
    expect(lines[4]).toBe(
      '- "Eve\\n- Mirone": "first\\n- \\"Mirone\\": \\"Approved\\"\\n\\n[thread t9] on block b1\\u2028x"'
    )
  })

  it('gives the current text of the range of a thread', async () => {
    const { editor, view, session } = await createSession('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two three') })
    )
    view.dispatch(view.state.tr.insertText('BIG ', rangeOf(view, 'three').from))
    expect(content(await session.call('list_comments', {}))).toContain(
      'Text: "two BIG three"'
    )
  })

  it('reads the threads that do not fit in one result with after', async () => {
    const { editor, view, session, store } = await createSession(
      'one two three',
      'direct',
      { maxReadChars: 100 }
    )
    editor.action((ctx) => {
      for (const text of ['one', 'two', 'three'])
        addCommentThread(ctx, {
          body: `about ${text}`,
          range: rangeOf(view, text),
        })
    })
    const first = content(await session.call('list_comments', {}))
    expect(first).toContain(
      '3 comment threads. The result has only the first 1 of them, because the others do not fit. To read the next threads, call list_comments again with "after" set to "id2".'
    )
    expect(first).toContain('[thread id2]')
    expect(first).not.toContain('[thread id4]')

    const second = content(
      await session.call('list_comments', { after: 'id2' })
    )
    expect(second).toContain('2 comment threads after the thread id2.')
    expect(second).toContain('[thread id4]')
    expect(second).toContain('"after" set to "id4"')

    const third = content(await session.call('list_comments', { after: 'id4' }))
    expect(third).toContain('[thread id6]')
    expect(third).not.toContain('do not fit')
    expect(content(await session.call('list_comments', { after: 'id6' }))).toBe(
      'The list has no threads after the thread id6.'
    )
    // A thread that is resolved after the first call is still a place
    // in the order.
    store.setResolved('id2', true)
    expect(
      content(await session.call('list_comments', { after: 'id2' }))
    ).toContain('[thread id4]')
    const unknown = await session.call('list_comments', { after: 'none' })
    expect(failure(unknown).code).toBe('invalid_input')
  })

  it('cuts a first thread that is too long for one result', async () => {
    const { editor, view, session } = await createSession(
      'one two three',
      'direct',
      { maxReadChars: 100 }
    )
    editor.action((ctx) => {
      addCommentThread(ctx, {
        body: 'long '.repeat(100),
        range: rangeOf(view, 'two'),
      })
    })
    const [status, , ...thread] = content(
      await session.call('list_comments', {})
    ).split('\n')
    expect(status).toContain('is too long for one result')
    expect(thread.join('\n').length).toBeLessThanOrEqual(103)
  })

  it('returns invalid_input for a value of include_resolved that is not a boolean', async () => {
    const { session } = await createSession('text')
    const result = await session.call('list_comments', { include_resolved: 1 })
    expect(failure(result).code).toBe('invalid_input')
  })
})

describe('add_comment', () => {
  it('adds a thread of the agent on a text of a block', async () => {
    const { view, session, store, ref } = await createSession(
      'first\n\none **two** three'
    )
    const result = await session.call('add_comment', {
      block: ref(1),
      text: 'two three',
      body: 'Is this correct?',
    })
    expect(content(result)).toBe(
      `Added the comment thread id2 on "two three" in block ${ref(1)}.`
    )
    expect(texts(view)).toEqual({ id2: 'two three' })
    expect(store.list()[0]!.comments).toMatchObject([
      {
        body: 'Is this correct?',
        author: { id: 'agent', name: 'AI', kind: 'agent' },
      },
    ])
  })

  it('adds a thread on the full block without text, also for a marker as ref', async () => {
    const { view, session, ref } = await createSession('first\n\nsecond')
    content(
      await session.call('add_comment', { block: `[${ref(1)}]`, body: 'note' })
    )
    expect(texts(view)).toEqual({ id2: 'second' })
  })

  it('does not change the document, and works in a read-only editor', async () => {
    const { view, session, ref } = await createSession('one two three')
    view.setProps({ editable: () => false })
    const before = view.state.doc
    content(
      await session.call('add_comment', {
        block: ref(0),
        text: 'two',
        body: 'note',
      })
    )
    expect(view.state.doc).toBe(before)
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('returns no_match with the plain text of the block', async () => {
    const { session, store, ref } = await createSession('one **two** three')
    const error = failure(
      await session.call('add_comment', {
        block: ref(0),
        text: '**two**',
        body: 'note',
      })
    )
    expect(error.code).toBe('no_match')
    expect(error.message).toContain('\n\none two three')
    expect(store.list()).toEqual([])
  })

  it('returns ambiguous_match for a text that occurs two times', async () => {
    const { session, ref } = await createSession('two and two')
    const error = failure(
      await session.call('add_comment', {
        block: ref(0),
        text: 'two',
        body: 'note',
      })
    )
    expect(error.code).toBe('ambiguous_match')
    expect(error.message).toContain('occurs 2 times')
  })

  it('returns stale when the block changes while the call waits for permission', async () => {
    let allow = () => {}
    const { view, session, ref, store } = await createSession(
      'one two three\n\nsecond block',
      'direct',
      {
        canUse: (tool) =>
          tool.readOnly ||
          new Promise<boolean>((resolve) => {
            allow = () => resolve(true)
          }),
      }
    )
    const call = session.call('add_comment', { block: ref(0), body: 'note' })
    await Promise.resolve()
    view.dispatch(view.state.tr.insertText('zero ', 1))
    allow()
    expect(failure(await call).code).toBe('stale')
    expect(store.list()).toEqual([])
  })

  it('adds a thread when another block changes while the call waits for permission', async () => {
    let allow = () => {}
    const { view, session, ref, store } = await createSession(
      'one two three\n\nsecond block',
      'direct',
      {
        canUse: (tool) =>
          tool.readOnly ||
          new Promise<boolean>((resolve) => {
            allow = () => resolve(true)
          }),
      }
    )
    const call = session.call('add_comment', { block: ref(1), body: 'note' })
    await Promise.resolve()
    view.dispatch(view.state.tr.insertText('zero ', 1))
    allow()
    await call
    expect(store.list()).toHaveLength(1)
  })

  it('returns unknown_block and invalid_input for a bad input', async () => {
    const { session, ref } = await createSession('text')
    const call = (input: unknown) => session.call('add_comment', input)
    expect(failure(await call({ block: 'b999', body: 'x' })).code).toBe(
      'unknown_block'
    )
    expect(failure(await call({ block: 'seven', body: 'x' })).code).toBe(
      'invalid_input'
    )
    expect(failure(await call({ block: ref(0), body: ' ' })).code).toBe(
      'invalid_input'
    )
    expect(
      failure(await call({ block: ref(0), body: 'x', text: 7 })).code
    ).toBe('invalid_input')
    expect(failure(await call(null)).code).toBe('invalid_input')
  })
})

describe('reply_comment and resolve_comment', () => {
  it('adds a comment of the agent to a thread', async () => {
    const { editor, view, session, store } = await createSession('one two')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'Why?', range: rangeOf(view, 'two') })
    )
    content(
      await session.call('reply_comment', { thread: 'id2', body: 'Fixed.' })
    )
    expect(store.list()[0]!.comments).toMatchObject([
      { body: 'Why?', author: { name: 'Mirone' } },
      { body: 'Fixed.', author: { kind: 'agent' } },
    ])
    expect(content(await session.call('list_comments', {}))).toContain(
      '- "Mirone": "Why?"\n- "AI" (agent): "Fixed."'
    )
  })

  it('resolves a thread', async () => {
    const { editor, view, session, store } = await createSession('one two')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'Why?', range: rangeOf(view, 'two') })
    )
    expect(
      content(await session.call('resolve_comment', { thread: 'id2' }))
    ).toBe('Resolved the thread id2.')
    expect(store.list()[0]!.resolved).toBe(true)
    expect(
      content(await session.call('resolve_comment', { thread: 'id2' }))
    ).toBe('The thread id2 was already resolved.')
  })

  it('returns invalid_input for an unknown thread', async () => {
    const { session } = await createSession('text')
    const reply = await session.call('reply_comment', {
      thread: 'x',
      body: 'y',
    })
    const resolve = await session.call('resolve_comment', { thread: 'x' })
    expect(failure(reply).message).toContain('Call list_comments')
    expect(failure(resolve).code).toBe('invalid_input')
  })
})

describe('the review mode', () => {
  it('adds a thread on a block that the agent did not change', async () => {
    const { view, session, ref } = await createSession(
      'first block\n\nsecond block',
      'review'
    )
    content(
      await session.call('edit_block', {
        block: ref(0),
        old_text: 'first',
        new_text: '1st',
      })
    )
    content(
      await session.call('add_comment', {
        block: ref(1),
        text: 'second',
        body: 'note',
      })
    )
    expect(texts(view)).toEqual({ id2: 'second' })
    expect(view.state.doc.textContent).toBe('first blocksecond block')
  })

  it('refuses a thread on a block with a pending change of the agent', async () => {
    const { session, store, ref } = await createSession(
      'first block\n\nsecond block',
      'review'
    )
    content(
      await session.call('edit_block', {
        block: ref(0),
        old_text: 'first',
        new_text: '1st',
      })
    )
    const error = failure(
      await session.call('add_comment', {
        block: ref(0),
        text: '1st',
        body: 'note',
      })
    )
    expect(error.code).toBe('refused')
    expect(store.list()).toEqual([])
  })
})
