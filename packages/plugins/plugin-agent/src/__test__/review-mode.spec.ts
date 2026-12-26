import type { CmdKey } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'
import type { EditorView } from '@milkdown/prose/view'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  clearDiffReviewCmd,
  diff,
  diffConfig,
  diffPluginKey,
  rejectDiffChunkCmd,
} from '@milkdown/plugin-diff'
import { trailing } from '@milkdown/plugin-trailing'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { Fragment } from '@milkdown/prose/model'
import { Plugin, TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand, replaceAll } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  AgentConfig,
  AgentPendingChange,
  AgentReviewResult,
  AgentToolResult,
} from '..'

import {
  agent,
  createAgentSession,
  formatReviewResult,
  getBlockRefs,
  resolveBlockRef,
} from '..'
import { openSession } from '../session'
import { readTools, writeTools } from '../tools'
import { content, createEditor, failure } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
})

async function setup(
  value: string,
  config: Partial<AgentConfig> = {},
  plugins: MilkdownPlugin[] = []
) {
  const { editor, view } = await createEditor(value, config, [
    ...diff,
    ...plugins,
  ])
  return open(editor, view)
}

function open(editor: Editor, view: EditorView) {
  const { session, context } = editor.action((ctx) =>
    openSession(ctx, [...readTools, ...writeTools], 'review')
  )
  const serialize = editor.ctx.get(serializerCtx)
  const call = (name: string, input: unknown) => session.call(name, input)
  const markdown = () => serialize(view.state.doc)
  const working = () => serialize(context.getState().doc)
  const refs = () =>
    getBlockRefs(view.state).map(({ ref, rev }) => `${ref}@${rev}`)
  const workingRefs = () =>
    getBlockRefs(context.getState()).map(({ ref }) => ref)
  const reads = () =>
    Object.fromEntries(
      [...context.reads].map(([ref, { rev, full }]) => [
        ref,
        `${rev}${full ? ' full' : ' part'}`,
      ])
    )
  const readAll = () => call('read_document', {})
  const reviewing = () => !!diffPluginKey.getState(view.state)?.active
  const command = <T>(key: CmdKey<T>, arg?: T) =>
    editor.action(callCommand(key, arg))
  return {
    editor,
    view,
    session,
    context,
    call,
    markdown,
    working,
    refs,
    workingRefs,
    reads,
    readAll,
    reviewing,
    command,
  }
}

/// Wait for the events that the session queued.
function events() {
  return new Promise<void>((resolve) => queueMicrotask(resolve))
}

/// Insert text at the start of the block with the ref `ref`, as the user.
function typeIn(view: EditorView, ref: string, text: string) {
  const block = resolveBlockRef(view.state, ref)!
  view.dispatch(view.state.tr.insertText(text, block.pos + 1))
}

/// Delete the block with the ref `ref`, as the user.
function deleteBlock(view: EditorView, ref: string) {
  const block = resolveBlockRef(view.state, ref)!
  view.dispatch(
    view.state.tr.delete(block.pos, block.pos + block.node.nodeSize)
  )
}

/// The first line of a result.
function firstLine(result: AgentToolResult): string {
  const text = result.ok ? result.content : result.error.message
  return text.split('\n')[0]!
}

describe('the write tools in the review mode', () => {
  it('do not change the editor, and the read tools show the change', async () => {
    const { call, markdown, working, refs, readAll, session } = await setup(
      '# Title\n\nA\n\nB\n\nC'
    )
    await readAll()

    expect(
      content(
        await call('edit_block', { block: 'b2', old_text: 'A', new_text: 'X' })
      )
    ).toBe('Edited block b2.')
    expect(
      content(await call('insert_blocks', { after: 'b2', markdown: 'N' }))
    ).toBe('Inserted 1 block after block b2: b5.')
    expect(
      content(await call('replace_blocks', { from: 'b3', markdown: 'R' }))
    ).toBe('Replaced block b3 with 1 block: b3.')
    expect(content(await call('delete_blocks', { from: 'b4' }))).toBe(
      'Deleted block b4.\nThe ref b4 is no longer valid.'
    )

    expect(markdown()).toBe('# Title\n\nA\n\nB\n\nC\n')
    expect(refs()).toEqual(['b1@0', 'b2@0', 'b3@0', 'b4@0'])
    expect(working()).toBe('# Title\n\nX\n\nN\n\nR\n')
    expect(content(await readAll())).toContain(
      '[b1]\n# Title\n\n[b2]\nX\n\n[b5]\nN\n\n[b3]\nR'
    )
    expect(content(await call('search_document', { query: 'N' }))).toContain(
      '[b5]'
    )
    expect(content(await call('get_outline', {}))).toContain('4 blocks')
    expect(session.pending).toEqual([
      { after: 'b1', replaces: ['b2', 'b3', 'b4'], blocks: ['b2', 'b5', 'b3'] },
    ])
  })

  it('gives new blocks refs from the counter of the editor', async () => {
    const { view, call, refs } = await setup('A')
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    // A block that the user adds gets the next ref, not b2 again.
    view.dispatch(
      view.state.tr.insert(
        view.state.doc.content.size,
        view.state.schema.nodes.paragraph!.create()
      )
    )
    expect(refs()).toEqual(['b1@0', 'b3@0'])
  })

  it('edits and deletes a block that the agent inserted', async () => {
    const { call, working, session, markdown } = await setup('A\n\nB')
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    expect(
      content(
        await call('edit_block', { block: 'b3', old_text: 'N', new_text: 'M' })
      )
    ).toBe('Edited block b3.')
    expect(working()).toBe('A\n\nM\n\nB\n')
    expect(session.pending).toEqual([
      { after: 'b1', replaces: [], blocks: ['b3'] },
    ])

    expect(content(await call('delete_blocks', { from: 'b3' }))).toBe(
      'Deleted block b3.\nThe ref b3 is no longer valid.'
    )
    expect(working()).toBe('A\n\nB\n')
    expect(session.pending).toEqual([])
    expect(markdown()).toBe('A\n\nB\n')
  })

  it('replaces a range of real and pending blocks', async () => {
    const { call, working, session, readAll } = await setup('A\n\nB\n\nC\n\nD')
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'Z' })
    await readAll()
    expect(working()).toBe('A\n\nN\n\nB\n\nZ\n\nD\n')

    expect(
      content(
        await call('replace_blocks', {
          from: 'b5',
          to: 'b3',
          markdown: 'P\n\nQ',
        })
      )
    ).toBe(
      'Replaced blocks b5 to b3 with 2 blocks: b5 and b2.\nThe ref b3 is no longer valid.'
    )
    expect(working()).toBe('A\n\nP\n\nQ\n\nD\n')
    expect(session.pending).toEqual([
      { after: 'b1', replaces: ['b2', 'b3'], blocks: ['b5', 'b2'] },
    ])
  })

  it('merges two changes that touch', async () => {
    const { call, session } = await setup('A\n\nB\n\nC')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'Y' })
    expect(session.pending).toEqual([
      { after: null, replaces: ['b1', 'b2'], blocks: ['b1', 'b2'] },
    ])
    // A change back to the content of the editor is no change.
    await call('edit_block', { block: 'b2', old_text: 'Y', new_text: 'B' })
    expect(session.pending).toEqual([
      { after: null, replaces: ['b1'], blocks: ['b1'] },
    ])
  })

  it('deletes all blocks', async () => {
    const { call, working, session, readAll, markdown } = await setup('A\n\nB')
    await readAll()
    expect(content(await call('delete_blocks', { from: 'b1', to: 'b2' }))).toBe(
      'Deleted blocks b1 to b2 (2 blocks).\nThe ref b2 is no longer valid.\nA document must have one block, so the document now has one empty block: b1.'
    )
    expect(working()).toBe('')
    expect(markdown()).toBe('A\n\nB\n')
    expect(session.pending).toEqual([
      { after: null, replaces: ['b1', 'b2'], blocks: ['b1'] },
    ])
  })
})

describe('changes of other people in the review mode', () => {
  it('keeps the pending changes when the user changes another block', async () => {
    const { view, call, working, session, markdown } =
      await setup('A\n\nB\n\nC')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    typeIn(view, 'b3', 'U')
    await call('insert_blocks', { after: 'b2', markdown: 'N' })
    expect(markdown()).toBe('A\n\nB\n\nUC\n')
    expect(working()).toBe('X\n\nB\n\nN\n\nUC\n')
    expect(session.pending).toHaveLength(2)
    const read = await call('read_document', {})
    expect(content(read).startsWith('Read')).toBe(false)
    expect(content(read)).toContain('[b3]\nUC')
  })

  it('drops a change when the user changes its block, and says it once', async () => {
    const { view, call, working, session, readAll } = await setup('A\n\nB')
    const changes: (readonly AgentPendingChange[])[] = []
    session.on('change', (list) => changes.push(list))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('insert_blocks', { after: 'b2', markdown: 'N' })
    typeIn(view, 'b1', 'U')
    await events()
    // The session sees the conflict at once and tells the host.
    expect(changes).toEqual([
      [{ after: null, replaces: ['b1'], blocks: ['b1'] }],
      [
        { after: null, replaces: ['b1'], blocks: ['b1'] },
        { after: 'b2', replaces: [], blocks: ['b3'] },
      ],
      [{ after: 'b2', replaces: [], blocks: ['b3'] }],
    ])
    expect(working()).toBe('UA\n\nB\n\nN\n')

    const result = await readAll()
    expect(content(result)).toMatch(
      /^Your change of block b1 was dropped, because someone else changed block b1\.\nThe document now has the current content of these blocks\. Read them again before you change them\.\n/
    )
    expect(content(await readAll())).not.toContain('dropped')
  })

  it('drops a change when the user deletes its block', async () => {
    const { view, call, readAll, working } = await setup('A\n\nB\n\nC')
    await readAll()
    await call('replace_blocks', { from: 'b2', markdown: 'X\n\nY' })
    deleteBlock(view, 'b2')
    const result = await call('get_outline', {})
    expect(firstLine(result)).toBe(
      'Your change of block b2 was dropped, because someone else deleted block b2.'
    )
    expect(content(result)).toContain('The ref b4 is no longer valid.')
    expect(working()).toBe('A\n\nC\n')
  })

  it('reports a dropped change also in an error result', async () => {
    const { view, call } = await setup('A\n\nB')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    typeIn(view, 'b1', 'U')
    const error = failure(
      await call('edit_block', { block: 'b9', old_text: 'A', new_text: 'Z' })
    )
    expect(error.code).toBe('unknown_block')
    expect(error.message).toMatch(/^Your change of block b1 was dropped/)
  })

  it('moves an insert when the user deletes the block before it', async () => {
    const { view, call, working, session } = await setup('A\n\nB\n\nC')
    await call('insert_blocks', { after: 'b2', markdown: 'N' })
    deleteBlock(view, 'b2')
    expect(working()).toBe('A\n\nN\n\nC\n')
    expect(session.pending).toEqual([
      { after: 'b1', replaces: [], blocks: ['b4'] },
    ])
    expect(content(await call('read_document', {}))).not.toContain('dropped')
  })

  it('keeps the pending changes after a full replace that keeps the nodes', async () => {
    const { view, call, working, session, refs } = await setup('A\n\nB\n\nC')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('insert_blocks', { after: 'b3', markdown: 'N' })

    // The shape of a remote change of y-prosemirror: one replace of the
    // full document that keeps the node objects of the unchanged blocks.
    const { doc, schema } = view.state
    const children = [
      doc.child(0),
      schema.nodes.paragraph!.create(null, schema.text('Remote')),
      doc.child(2),
    ]
    view.dispatch(
      view.state.tr.replaceWith(0, doc.content.size, Fragment.from(children))
    )
    expect(refs()).toEqual(['b1@0', 'b2@1', 'b3@0'])
    expect(working()).toBe('X\n\nRemote\n\nC\n\nN\n')
    expect(session.pending).toHaveLength(2)
  })

  it('checks for stale blocks in the working document', async () => {
    const { view, call, readAll, reads } = await setup('A\n\nB')
    await readAll()
    await call('replace_blocks', { from: 'b2', markdown: 'X' })
    // The agent knows its own change.
    expect(
      content(await call('replace_blocks', { from: 'b2', markdown: 'Y' }))
    ).toBe('Replaced block b2 with 1 block: b2.')
    expect(reads().b2).toMatch(/^-\d+ full$/)

    typeIn(view, 'b1', 'U')
    const stale = failure(await call('delete_blocks', { from: 'b1' }))
    expect(stale.code).toBe('stale')
    expect(stale.message).toContain('[b1]\nUA')
  })

  it('shows the selection of the user in the working document', async () => {
    const { view, call } = await setup('A\n\nBee\n\nC')
    await call('insert_blocks', { after: 'start', markdown: 'N' })
    const block = resolveBlockRef(view.state, 'b2')!
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, block.pos + 1, block.pos + 3)
      )
    )
    const result = content(await call('get_selection', {}))
    expect(result).toContain('The selection is inside block b2.')
    expect(result).toMatch(/\n\nBe$/)

    // A cursor in a block with a pending change goes to the new block.
    await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'Z' })
    const third = resolveBlockRef(view.state, 'b3')!
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, third.pos + 1)
      )
    )
    expect(content(await call('get_selection', {}))).toContain(
      'The cursor is in block b3. The block follows.\n\n[b3]\nZ'
    )
  })
})

describe('commit', () => {
  it('starts a diff review of the working document', async () => {
    const { session, call, working, reviewing, view, markdown } =
      await setup('A\n\nB\n\nC')
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    const target = working()
    const result = session.commit()
    expect(result).toEqual({
      status: 'review',
      changes: [{ after: 'b1', replaces: ['b2'], blocks: ['b2'] }],
    })
    expect(reviewing()).toBe(true)
    expect(session.pending).toEqual([])
    const state = diffPluginKey.getState(view.state)!
    expect(state.newDoc.textContent).toBe('AXC')
    expect(target).toBe('A\n\nX\n\nC\n')
    expect(markdown()).toBe('A\n\nB\n\nC\n')
  })

  it('locks the tools during the review, and gives the result after accept all', async () => {
    const {
      session,
      call,
      working,
      reviewing,
      command,
      markdown,
      reads,
      readAll,
    } = await setup('A\n\nB\n\nC')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await readAll()
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    await call('insert_blocks', { after: 'b3', markdown: 'N' })
    const target = working()
    session.commit()

    const locked = failure(await call('read_document', {}))
    expect(locked).toEqual({
      code: 'editor_locked',
      message:
        'read_document did not run. The user reviews changes in the editor now, and no tool can run until the review ends. Do not try again now. Stop, and tell the user that the editor is locked.',
    })
    expect(session.commit()).toEqual({ status: 'busy' })

    command(acceptAllDiffsCmd.key)
    await events()
    expect(reviewing()).toBe(false)
    expect(markdown()).toBe(target)
    expect(results).toEqual([
      {
        end: 'resolved',
        changes: [
          {
            after: 'b1',
            replaces: ['b2'],
            blocks: ['b2'],
            status: 'accepted',
            refs: ['b2'],
          },
          {
            after: 'b3',
            replaces: [],
            blocks: ['b4'],
            status: 'accepted',
            refs: ['b5'],
          },
        ],
      },
    ])
    expect(formatReviewResult(results[0]!)).toBe(
      [
        'The user reviewed your changes and accepted 2 of 2.',
        '- Accepted: your change of block b2. The blocks there are now b2.',
        '- Accepted: your insert of 1 block (b4) after block b3. The blocks there are now b5.',
        'The refs of the blocks that you inserted are no longer valid. Use the refs above, or call get_outline or read_document.',
      ].join('\n')
    )

    // The session goes on. The agent knows the accepted blocks.
    expect(session.pending).toEqual([])
    expect(reads()).toMatchObject({ b2: '1 full', b5: '0 full' })
    expect(
      content(await call('replace_blocks', { from: 'b5', markdown: 'M' }))
    ).toContain('Replaced block b5')
    expect(working()).toBe('A\n\nX\n\nC\n\nM\n')
    expect(markdown()).toBe(target)
  })

  it('gives the old document after a reject of all changes', async () => {
    const { session, call, command, markdown, reviewing } =
      await setup('A\n\nB\n\nC')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('read_document', { from: 'b3' })
    await call('delete_blocks', { from: 'b3' })
    session.commit()
    command(clearDiffReviewCmd.key)
    await events()
    expect(reviewing()).toBe(false)
    expect(markdown()).toBe('A\n\nB\n\nC\n')
    expect(results[0]!.changes.map((c) => c.status)).toEqual([
      'rejected',
      'rejected',
    ])
    expect(formatReviewResult(results[0]!)).toBe(
      [
        'The user reviewed your changes and accepted 0 of 2.',
        '- Rejected: your change of block b1. The document did not change there.',
        '- Rejected: your deletion of block b3. The document did not change there.',
      ].join('\n')
    )
  })

  it('gives a mixed result for an accept and a reject', async () => {
    const { view, session, call, command, markdown, readAll, reads } =
      await setup('A\n\nB\n\nC\n\nD\n\nE')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await readAll()
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    await call('edit_block', { block: 'b4', old_text: 'D', new_text: 'Y' })
    session.commit()

    command(acceptDiffChunkCmd.key, 0)
    expect(diffPluginKey.getState(view.state)?.active).toBe(true)
    command(rejectDiffChunkCmd.key, 0)
    await events()
    expect(markdown()).toBe('A\n\nX\n\nC\n\nD\n\nE\n')
    expect(results).toHaveLength(1)
    expect(results[0]!.end).toBe('resolved')
    expect(
      results[0]!.changes.map(({ replaces, status, refs }) => ({
        replaces,
        status,
        refs,
      }))
    ).toEqual([
      { replaces: ['b2'], status: 'accepted', refs: ['b2'] },
      { replaces: ['b4'], status: 'rejected', refs: ['b4'] },
    ])
    // The agent saw the accepted block. It must read the rejected block
    // again, because its last read was of its own version.
    expect(reads().b2).toBe('1 full')
    expect(reads().b4).toBeUndefined()
    expect(failure(await call('delete_blocks', { from: 'b4' })).code).toBe(
      'stale'
    )
  })

  it('tells an interrupted review from a resolved one', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, 'A\n\nB\n\nC')
        ctx.update(diffConfig.key, (prev) => ({
          ...prev,
          isRemoteTransaction: (tr) => tr.getMeta('remote') === true,
        }))
      })
      .use(commonmark)
      .use(gfm)
      .use(agent)
      .use(diff)
    await editor.create()
    const view = editor.ctx.get(editorViewCtx)
    try {
      const { session, call, reviewing, markdown } = open(editor, view)
      const results: AgentReviewResult[] = []
      session.on('review', (result) => results.push(result))
      await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
      session.commit()

      // A remote change of the same block conflicts with the review.
      const block = resolveBlockRef(view.state, 'b2')!
      view.dispatch(
        view.state.tr.insertText('R', block.pos + 1).setMeta('remote', true)
      )
      await events()
      expect(reviewing()).toBe(false)
      expect(markdown()).toBe('A\n\nRB\n\nC\n')
      expect(results).toEqual([
        {
          end: 'interrupted',
          changes: [
            {
              after: 'b1',
              replaces: ['b2'],
              blocks: ['b2'],
              status: 'partial',
              refs: ['b2'],
            },
          ],
        },
      ])
      expect(formatReviewResult(results[0]!)).toMatch(
        /^The review of your changes ended before the user finished it/
      )
      // The session goes on with the document of the editor.
      expect(content(await call('read_document', {}))).toContain('[b2]\nRB')
    } finally {
      await editor.destroy()
    }
  })

  it('keeps a review that a remote change before it does not touch', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, 'A\n\nB\n\nC')
        ctx.update(diffConfig.key, (prev) => ({
          ...prev,
          isRemoteTransaction: (tr) => tr.getMeta('remote') === true,
        }))
      })
      .use(commonmark)
      .use(gfm)
      .use(agent)
      .use(diff)
    await editor.create()
    const view = editor.ctx.get(editorViewCtx)
    try {
      const { session, call, reviewing, markdown, command } = open(editor, view)
      const results: AgentReviewResult[] = []
      session.on('review', (result) => results.push(result))
      await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'X' })
      session.commit()

      const block = resolveBlockRef(view.state, 'b1')!
      view.dispatch(
        view.state.tr.insertText('R', block.pos + 1).setMeta('remote', true)
      )
      expect(reviewing()).toBe(true)
      command(acceptAllDiffsCmd.key)
      await events()
      expect(markdown()).toBe('RA\n\nB\n\nX\n')
      expect(results[0]).toMatchObject({
        end: 'resolved',
        changes: [{ status: 'accepted', refs: ['b3'] }],
      })
    } finally {
      await editor.destroy()
    }
  })

  it('does nothing without pending changes', async () => {
    const { session, reviewing } = await setup('A')
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(reviewing()).toBe(false)
  })

  it('drops pending changes that the diff does not show', async () => {
    // The refs count the id of a heading, and the diff does not.
    const { session, call, view, reviewing } = await setup('# Title', {
      ignoreAttrs: {},
    })
    const { tr } = view.state
    view.dispatch(tr.setNodeAttribute(0, 'id', 'custom'))
    await call('read_document', {})
    await call('replace_blocks', { from: 'b1', markdown: '# Title' })
    expect(session.pending).toHaveLength(1)
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(session.pending).toEqual([])
    expect(reviewing()).toBe(false)
  })
})

describe('the session API in the review mode', () => {
  it('discards the pending changes and tells the agent', async () => {
    const { session, call, working } = await setup('A\n\nB')
    const changes: (readonly AgentPendingChange[])[] = []
    session.on('change', (list) => changes.push(list))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.discard()
    await events()
    expect(session.pending).toEqual([])
    expect(changes.at(-1)).toEqual([])
    expect(working()).toBe('A\n\nB\n')
    expect(firstLine(await call('get_outline', {}))).toBe(
      'All of your earlier changes were discarded, so the document does not have them now. Read the blocks again before you change them.'
    )
    expect(firstLine(await call('get_outline', {}))).not.toContain('discarded')
  })

  it('removes a listener', async () => {
    const { session, call } = await setup('A')
    const listener = vi.fn()
    const off = session.on('change', listener)
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    await call('insert_blocks', { after: 'b1', markdown: 'C' })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('drops the pending changes on dispose', async () => {
    const { editor, session, call, markdown } = await setup('A')
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    session.dispose()
    expect(session.pending).toEqual([])
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(markdown()).toBe('A\n')
    const next = editor.action(createAgentSession({ mode: 'review' }))
    expect(content(await next.call('read_document', {}))).not.toContain('[b2]')
  })

  it('needs the diff plugin', async () => {
    const { editor } = await createEditor('A')
    expect(() => editor.action(createAgentSession({ mode: 'review' }))).toThrow(
      "The 'review' mode of createAgentSession needs the diff plugin in the editor. Use `diff` of @milkdown/kit/plugin/diff or @milkdown/plugin-diff."
    )
    // No session started.
    expect(() =>
      editor.action(createAgentSession({ mode: 'direct' }))
    ).not.toThrow()
  })

  it('lets a host tool add a pending change', async () => {
    const { editor, view } = await createEditor(
      'A',
      {
        buildTools: (builder) =>
          builder.add({
            name: 'add_rule',
            description: 'Add a rule at the end.',
            inputSchema: { type: 'object' },
            readOnly: false,
            run: (_, { getState, dispatch }) => {
              const state = getState()
              const rule = state.schema.nodes.hr!.create()
              const applied = dispatch(
                state.tr.insert(state.doc.content.size, rule)
              )
              return { ok: true, content: String(applied) }
            },
          }),
      },
      diff
    )
    const { session, markdown, working } = open(editor, view)
    expect(content(await session.call('add_rule', {}))).toBe('true')
    expect(markdown()).toBe('A\n')
    expect(working()).toBe('A\n\n***\n')
    expect(session.pending).toHaveLength(1)
  })

  it('tells the model about a pending change of a host tool before an error', async () => {
    const { editor, view } = await createEditor(
      'A',
      {
        buildTools: (builder) =>
          builder.add({
            name: 'add_rule',
            description: 'Add a rule at the end.',
            inputSchema: { type: 'object' },
            readOnly: false,
            run: (_, { getState, dispatch }) => {
              const state = getState()
              const rule = state.schema.nodes.hr!.create()
              dispatch(state.tr.insert(state.doc.content.size, rule))
              throw new Error('The upload failed')
            },
          }),
      },
      diff
    )
    const { session, markdown, working } = open(editor, view)
    expect(failure(await session.call('add_rule', {}))).toEqual({
      code: 'internal_error',
      message:
        'add_rule changed the document, but an internal error occurred after the change: The upload failed. Do not call add_rule again for this change. Read the document again with read_document before you change it.',
    })
    expect(markdown()).toBe('A\n')
    expect(working()).toBe('A\n\n***\n')
    expect(session.pending).toHaveLength(1)
  })

  it('gives a host tool the working state from before canUse', async () => {
    let during = () => {}
    const seen: string[] = []
    const { editor, view } = await createEditor(
      'A',
      {
        canUse: async (tool) => {
          if (tool.name !== 'check_state') return true
          await Promise.resolve()
          during()
          return true
        },
        buildTools: (builder) =>
          builder.add({
            name: 'check_state',
            description: 'Check the states.',
            inputSchema: { type: 'object' },
            readOnly: false,
            run: (_, { ctx, getState, approvedState }) => {
              const serialize = ctx.get(serializerCtx)
              seen.push(serialize(approvedState.doc), serialize(getState().doc))
              return { ok: true, content: 'done' }
            },
          }),
      },
      diff
    )
    const { session, call } = open(editor, view)
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    during = () => typeIn(view, 'b1', '!')
    expect(content(await session.call('check_state', {}))).toBe('done')
    expect(seen).toEqual(['A\n\nB\n', '!A\n\nB\n'])
  })

  it('throws for a host transaction from the document of the editor', async () => {
    const { editor, view } = await createEditor(
      'A',
      {
        buildTools: (builder) =>
          builder.add({
            name: 'add_rule',
            description: 'Add a rule at the end.',
            inputSchema: { type: 'object' },
            readOnly: false,
            run: (_, { ctx, dispatch }) => {
              const { state } = ctx.get(editorViewCtx)
              const rule = state.schema.nodes.hr!.create()
              dispatch(state.tr.insert(state.doc.content.size, rule))
              return { ok: true, content: 'done' }
            },
          }),
      },
      diff
    )
    const { session, call } = open(editor, view)
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    const error = failure(await session.call('add_rule', {}))
    expect(error.code).toBe('internal_error')
    expect(error.message).toContain('mismatched transaction')
  })
})

describe('the direct mode', () => {
  it('has no pending changes and nothing to commit', async () => {
    const { editor } = await createEditor('A', {}, diff)
    const session = editor.action(createAgentSession({ mode: 'direct' }))
    const listener = vi.fn()
    session.on('change', listener)
    await session.call('insert_blocks', { after: 'b1', markdown: 'B' })
    expect(session.pending).toEqual([])
    expect(session.commit()).toEqual({ status: 'empty' })
    session.discard()
    expect(listener).not.toHaveBeenCalled()
    expect(
      editor.ctx.get(serializerCtx)(editor.ctx.get(editorViewCtx).state.doc)
    ).toBe('A\n\nB\n')
  })
})

describe('moves of the agent', () => {
  /// Check the invariant: a ref names at most one block of the working
  /// document, and a block of a pending change has the ref of a block of
  /// the editor only when the change replaces that block.
  function checkRefs(ctx: ReturnType<typeof open>) {
    const refs = ctx.workingRefs()
    expect(new Set(refs).size).toBe(refs.length)
    const live = new Set(getBlockRefs(ctx.view.state).map(({ ref }) => ref))
    for (const change of ctx.session.pending)
      for (const ref of change.blocks)
        if (live.has(ref)) expect(change.replaces).toContain(ref)
  }

  it('keeps a swap as one change, and drops it as a whole', async () => {
    const ctx = await setup('A\n\nB\n\nC\n\nD')
    const { call, view, session, working, readAll } = ctx
    await readAll()
    await call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'C\n\nB' })
    checkRefs(ctx)
    expect(working()).toBe('A\n\nC\n\nB\n\nD\n')
    expect(session.pending).toEqual([
      { after: 'b1', replaces: ['b2', 'b3'], blocks: ['b3', 'b2'] },
    ])

    typeIn(view, 'b2', 'U')
    checkRefs(ctx)
    expect(working()).toBe('A\n\nUB\n\nC\n\nD\n')
    expect(session.pending).toEqual([])
    expect(firstLine(await call('get_outline', {}))).toBe(
      'Your change of blocks b2 to b3 was dropped, because someone else changed block b2.'
    )
  })

  const sequences: [
    string,
    (ctx: ReturnType<typeof open>) => Promise<unknown>,
  ][] = [
    [
      'a swap',
      ({ call }) =>
        call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'C\n\nB' }),
    ],
    [
      'a move of 3 blocks',
      ({ call }) =>
        call('replace_blocks', {
          from: 'b2',
          to: 'b5',
          markdown: 'C\n\nD\n\nE\n\nB',
        }),
    ],
    [
      'a move after other changes',
      async ({ call }) => {
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'Z' })
        await call('insert_blocks', { after: 'b6', markdown: 'N' })
        await call('replace_blocks', {
          from: 'b4',
          to: 'b6',
          markdown: 'F\n\nD\n\nE',
        })
        await call('replace_blocks', {
          from: 'b2',
          to: 'b3',
          markdown: 'C\n\nB',
        })
      },
    ],
  ]
  for (const [name, run] of sequences) {
    it(`keeps the refs unique after ${name} and edits of each block`, async () => {
      for (const victim of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']) {
        const ctx = await setup('A\n\nB\n\nC\n\nD\n\nE\n\nF')
        await ctx.readAll()
        await run(ctx)
        checkRefs(ctx)
        typeIn(ctx.view, victim, 'U')
        checkRefs(ctx)
        // Each later block of the editor, also in turn.
        for (const ref of getBlockRefs(ctx.view.state).map((e) => e.ref)) {
          typeIn(ctx.view, ref, 'V')
          checkRefs(ctx)
          await ctx.call('read_document', {})
          checkRefs(ctx)
        }
        expect(ctx.session.pending).toEqual([])
        // The next victim gets a new editor. Destroy this one before it.
        await ctx.editor.destroy()
      }
    })
  }

  it('reviews a swap as one change', async () => {
    const { call, session, command, markdown, readAll } =
      await setup('A\n\nB\n\nC')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await readAll()
    await call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'C\n\nB' })
    session.commit()
    command(acceptAllDiffsCmd.key)
    await events()
    expect(markdown()).toBe('A\n\nC\n\nB\n')
    expect(results[0]!.changes).toMatchObject([
      { replaces: ['b2', 'b3'], status: 'accepted' },
    ])
  })
})

describe('inserts after a block that the user splits or merges', () => {
  it('keeps an insert after both parts of a split block', async () => {
    const { view, call, working, session } = await setup('Ab\n\nC')
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    const block = resolveBlockRef(view.state, 'b1')!
    view.dispatch(view.state.tr.split(block.pos + 2))
    expect(working()).toBe('A\n\nb\n\nN\n\nC\n')
    expect(session.pending).toEqual([
      { after: 'b4', replaces: [], blocks: ['b3'] },
    ])
  })

  it('keeps an insert after a merged block', async () => {
    const { view, call, working } = await setup('A\n\nB\n\nC')
    await call('insert_blocks', { after: 'b2', markdown: 'N' })
    await call('insert_blocks', { after: 'b1', markdown: 'M' })
    // Join b2 to b1, as Backspace at the start of b2 does.
    const block = resolveBlockRef(view.state, 'b2')!
    view.dispatch(view.state.tr.join(block.pos))
    expect(working()).toBe('AB\n\nM\n\nN\n\nC\n')
  })
})

describe('events', () => {
  it('reports an error of a listener and calls the other listeners', async () => {
    const { session, call, view } = await setup('A\n\nB')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const other = vi.fn()
    session.on('change', () => {
      throw new Error('broken listener')
    })
    session.on('change', other)
    const result = await call('insert_blocks', { after: 'b1', markdown: 'N' })
    expect(content(result)).toBe('Inserted 1 block after block b1: b3.')
    await events()
    expect(other).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledTimes(1)
    expect(session.pending).toHaveLength(1)

    // A throw does not go out of a dispatch of the user.
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    expect(() => typeIn(view, 'b1', 'U')).not.toThrow()
    await events()
    expect(error).toHaveBeenCalledTimes(3)
  })

  it('reports an error of a review listener after the command', async () => {
    const { session, call, command, reviewing } = await setup('A')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    session.on('review', () => {
      throw new Error('broken listener')
    })
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.commit()
    expect(() => command(acceptAllDiffsCmd.key)).not.toThrow()
    expect(reviewing()).toBe(false)
    await events()
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('lets a listener call the session', async () => {
    const { session, call, reviewing, reads } = await setup('A')
    session.on('change', (pending) => {
      if (pending.length > 0) session.commit()
    })
    const result = await call('insert_blocks', { after: 'b1', markdown: 'N' })
    expect(content(result)).toBe('Inserted 1 block after block b1: b2.')
    expect(reads().b2).toMatch(/full$/)
    await events()
    expect(reviewing()).toBe(true)
  })

  it('gives the later listeners the value after a discard in a listener', async () => {
    const { session, call } = await setup('A')
    const seen: number[] = []
    session.on('change', (pending) => {
      if (pending.length > 0) session.discard()
    })
    session.on('change', (pending) => seen.push(pending.length))
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    await events()
    await events()
    expect(seen).toEqual([0])
    expect(session.pending).toEqual([])
  })

  it('sends one event for several changes in one task', async () => {
    const { session, call, view } = await setup('A\n\nB')
    const listener = vi.fn()
    session.on('change', listener)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await events()
    listener.mockClear()
    typeIn(view, 'b1', 'U')
    typeIn(view, 'b2', 'V')
    // Reading the pending changes has no side effect.
    expect(session.pending).toEqual([])
    expect(session.pending).toEqual([])
    expect(listener).not.toHaveBeenCalled()
    await events()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith([])
  })
})

describe('commit statuses', () => {
  it('drops a change that the diff plugin settles away', async () => {
    const { view, call, session, reviewing } = await setup('A', {}, trailing)
    const { state } = view
    view.dispatch(
      state.tr.insert(state.doc.content.size, state.schema.nodes.hr!.create())
    )
    expect(getBlockRefs(view.state)).toHaveLength(3)
    await call('read_document', {})
    await call('delete_blocks', { from: 'b3' })
    expect(session.pending).toHaveLength(1)
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(reviewing()).toBe(false)
    expect(session.pending).toEqual([])
    expect(session.commit()).toEqual({ status: 'empty' })
  })

  it('returns locked when the editor does not take the start', async () => {
    let blocked = false
    const lock = $prose(() => new Plugin({ filterTransaction: () => !blocked }))
    const { call, session, reviewing } = await setup('A', {}, [lock])
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    blocked = true
    expect(session.commit()).toEqual({ status: 'locked' })
    expect(session.pending).toHaveLength(1)
    blocked = false
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(reviewing()).toBe(true)
  })
})

describe('the end of a review', () => {
  it('sees a review that a new editor state ends', async () => {
    const { editor, session, call, reviewing } = await setup('A\n\nB')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    session.commit()
    editor.action(replaceAll('New', true))
    expect(reviewing()).toBe(false)
    await events()
    expect(results).toEqual([
      {
        end: 'interrupted',
        changes: [
          {
            after: 'b1',
            replaces: ['b2'],
            blocks: ['b2'],
            status: 'unknown',
            refs: [],
          },
        ],
      },
    ])
    expect(formatReviewResult(results[0]!)).toBe(
      [
        'The review of your changes ended before the user finished it, because the document changed in another way, for example by another person or by a new document. 0 of 1 changes are in the document as you wrote them.',
        '- Not known: your change of block b2. The place of this change is no longer in the document, so its result is not known.',
        'Read the document again before you change it. Call get_outline or read_document.',
      ].join('\n')
    )
  })

  it('reports a resolved review when plugin-trailing adds a block after the last accept', async () => {
    const { session, call, command, markdown, reviewing, view } = await setup(
      'A\n\nB',
      {},
      trailing
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('insert_blocks', { after: 'b2', markdown: '---' })
    session.commit()
    command(rejectDiffChunkCmd.key, 0)
    expect(reviewing()).toBe(true)
    command(acceptDiffChunkCmd.key, 0)
    expect(reviewing()).toBe(false)
    await events()
    expect(markdown()).toBe('A\n\nB\n\n***\n')
    expect(view.state.doc.lastChild!.type.name).toBe('paragraph')
    expect(results[0]).toMatchObject({
      end: 'resolved',
      changes: [{ status: 'rejected', refs: ['b1'] }, { status: 'accepted' }],
    })
  })
})

describe('a range that changes while canUse waits', () => {
  it('returns stale when the range of the working document changed', async () => {
    let during = () => {}
    const { view, call, working } = await setup('A\n\nB\n\nC', {
      canUse: async (tool) => {
        if (tool.readOnly) return true
        await Promise.resolve()
        during()
        return true
      },
    })
    await call('read_document', {})
    // A pending change of the agent before the range.
    expect(
      (await call('replace_blocks', { from: 'b1', markdown: 'A2' })).ok
    ).toBe(true)
    during = () => {
      const block = resolveBlockRef(view.state, 'b2')!
      const { schema } = view.state
      view.dispatch(
        view.state.tr.insert(
          block.pos + block.node.nodeSize,
          schema.nodes.paragraph!.create(null, schema.text('New'))
        )
      )
    }
    const error = failure(await call('delete_blocks', { from: 'b2', to: 'b3' }))
    expect(error.code).toBe('stale')
    expect(error.message.split('\n')[0]).toBe(
      'The blocks of the range changed while delete_blocks waited for permission, so delete_blocks did not run, and the document did not change. The range is not the range that the host allowed.'
    )
    expect(working()).toBe('A2\n\nB\n\nNew\n\nC\n')
  })
})

describe('the target of commit', () => {
  it('does not put a change of only the id of a heading in the review', async () => {
    // The refs count the id of a heading, and the diff does not. A
    // heading that the agent writes has no id, and the heading of the
    // editor has the id `title`.
    const { view, session, call, command, markdown, reviewing } = await setup(
      '# Title\n\nM\n\nA',
      { ignoreAttrs: {} }
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('read_document', {})
    await call('replace_blocks', { from: 'b1', markdown: '# Title' })
    expect(getBlockRefs(view.state)[0]!.ref).toBe('b1')
    await call('edit_block', { block: 'b3', old_text: 'A', new_text: 'X' })
    expect(session.pending).toHaveLength(2)
    const live = view.state.doc.firstChild
    expect(session.commit()).toEqual({
      status: 'review',
      changes: [{ after: 'b2', replaces: ['b3'], blocks: ['b3'] }],
    })
    expect(diffPluginKey.getState(view.state)!.newDoc.firstChild).toBe(live)
    command(acceptAllDiffsCmd.key)
    await events()
    expect(reviewing()).toBe(false)
    expect(view.state.doc.firstChild).toBe(live)
    expect(live!.attrs.id).toBe('title')
    expect(markdown()).toBe('# Title\n\nM\n\nX\n')
    expect(session.pending).toEqual([])
    expect(results).toEqual([
      {
        end: 'resolved',
        changes: [
          {
            after: 'b2',
            replaces: ['b3'],
            blocks: ['b3'],
            status: 'accepted',
            refs: ['b3'],
          },
        ],
      },
    ])
  })

  it('does not put a change of only the marker of a list in the review', async () => {
    const { view, session, call, command, markdown } = await setup(
      '* a\n* b\n\nM\n\nA',
      { ignoreAttrs: {} }
    )
    await call('read_document', {})
    await call('replace_blocks', { from: 'b1', markdown: '- a\n- b' })
    await call('edit_block', { block: 'b3', old_text: 'A', new_text: 'X' })
    expect(session.pending).toHaveLength(2)
    expect(session.commit()).toMatchObject({
      status: 'review',
      changes: [{ replaces: ['b3'] }],
    })
    command(acceptAllDiffsCmd.key)
    await events()
    expect(view.state.doc.firstChild!.attrs.marker).toBe('*')
    expect(markdown()).toBe('* a\n* b\n\nM\n\nX\n')
    expect(session.pending).toEqual([])
  })

  it('uses the block of the editor for a block in a change that has the same content', async () => {
    const { view, session, call } = await setup('* a\n\nA\n\nB', {
      ignoreAttrs: {},
    })
    await call('read_document', {})
    await call('replace_blocks', {
      from: 'b1',
      to: 'b2',
      markdown: '- a\n\nX\n\nY',
    })
    const live = view.state.doc.firstChild
    expect(session.commit()).toMatchObject({ status: 'review' })
    const target = diffPluginKey.getState(view.state)!.newDoc
    expect(target.firstChild).toBe(live)
    expect(target.textContent).toBe('aXYB')
  })
})

describe('an error after the start of a review', () => {
  it('records the review when a plugin view throws after the start', async () => {
    let broken = true
    const thrower = $prose(
      () =>
        new Plugin({
          view: () => ({
            update: (view) => {
              if (!broken || !diffPluginKey.getState(view.state)?.active) return
              broken = false
              throw new Error('broken view')
            },
          }),
        })
    )
    const { session, call, command, reviewing } = await setup('A', {}, [
      thrower,
    ])
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    expect(session.commit()).toEqual({
      status: 'review',
      changes: [{ after: 'b1', replaces: [], blocks: ['b2'] }],
    })
    expect(error).toHaveBeenCalledTimes(1)
    expect(reviewing()).toBe(true)
    expect(session.pending).toEqual([])
    command(clearDiffReviewCmd.key)
    await events()
    expect(results).toHaveLength(1)
    expect(results[0]!.changes[0]!.status).toBe('rejected')
    expect(session.commit()).toEqual({ status: 'empty' })
  })

  it('keeps the pending changes when the start throws before the review', async () => {
    const thrower = $prose(
      () =>
        new Plugin({
          filterTransaction: (tr) => {
            if (tr.getMeta(diffPluginKey)) throw new Error('broken filter')
            return true
          },
        })
    )
    const { session, call, reviewing } = await setup('A', {}, [thrower])
    await call('insert_blocks', { after: 'b1', markdown: 'N' })
    expect(() => session.commit()).toThrow('broken filter')
    expect(reviewing()).toBe(false)
    expect(session.pending).toHaveLength(1)
  })
})

describe('change events and listeners that change the editor', () => {
  it('gives each listener the event when a listener edits another block', async () => {
    const { session, call, view } = await setup('A\n\nB')
    const first = vi.fn(() => typeIn(view, 'b2', 'U'))
    const second = vi.fn()
    session.on('change', first)
    session.on('change', second)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await events()
    await events()
    const value = [{ after: null, replaces: ['b1'], blocks: ['b1'] }]
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledWith(value)
    expect(session.pending).toEqual(value)
  })
})

describe('the place of a kept change', () => {
  /// Insert a paragraph with `text` right before the block `ref`, as the
  /// user.
  function insertBefore(view: EditorView, ref: string, text: string) {
    const block = resolveBlockRef(view.state, ref)!
    const { schema } = view.state
    view.dispatch(
      view.state.tr.insert(
        block.pos,
        schema.nodes.paragraph!.create(null, schema.text(text))
      )
    )
  }

  it('updates after for a change when the user inserts a block before it', async () => {
    const { view, session, call, working, refs } =
      await setup('A\n\nB\n\nC\n\nD')
    await call('read_document', {})
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    await call('delete_blocks', { from: 'b4' })
    insertBefore(view, 'b2', 'N')
    insertBefore(view, 'b4', 'M')
    const live = refs().map((entry) => entry.split('@')[0]!)
    expect(live).toHaveLength(6)
    expect(working()).toBe('A\n\nN\n\nX\n\nC\n\nM\n')
    expect(session.pending).toEqual([
      { after: live[1], replaces: ['b2'], blocks: ['b2'] },
      { after: live[4], replaces: ['b4'], blocks: [] },
    ])
  })

  it('keeps an insert after its block when the user moves that block', async () => {
    const { view, session, call, working } = await setup('A\n\nB\n\nC')
    await call('insert_blocks', { after: 'b2', markdown: 'N' })
    // Move b2 to the end, with the same node.
    const block = resolveBlockRef(view.state, 'b2')!
    const tr = view.state.tr.delete(block.pos, block.pos + block.node.nodeSize)
    view.dispatch(tr.insert(tr.doc.content.size, block.node))
    expect(working()).toBe('A\n\nC\n\nB\n\nN\n')
    expect(session.pending).toEqual([
      { after: 'b2', replaces: [], blocks: ['b4'] },
    ])
  })

  it('keeps the changes in document order when the user moves blocks', async () => {
    const { view, session, call, working, command, markdown } = await setup(
      'A\n\nB\n\nC\n\nD\n\nE'
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('insert_blocks', { after: 'b3', markdown: 'N' })
    await call('edit_block', { block: 'b5', old_text: 'E', new_text: 'Y' })
    // Move b5 after b2, with the same node.
    const block = resolveBlockRef(view.state, 'b5')!
    const tr = view.state.tr.delete(block.pos, block.pos + block.node.nodeSize)
    const at = resolveBlockRef(view.state, 'b3')!.pos
    view.dispatch(tr.insert(at, block.node))
    expect(working()).toBe('X\n\nB\n\nY\n\nC\n\nN\n\nD\n')
    const expected = [
      { after: null, replaces: ['b1'], blocks: ['b1'] },
      { after: 'b2', replaces: ['b5'], blocks: ['b5'] },
      { after: 'b3', replaces: [], blocks: ['b6'] },
    ]
    expect(session.pending).toEqual(expected)
    session.commit()
    command(acceptAllDiffsCmd.key)
    await events()
    expect(markdown()).toBe('X\n\nB\n\nY\n\nC\n\nN\n\nD\n')
    expect(
      results[0]!.changes.map(({ after, replaces, blocks, status }) => ({
        after,
        replaces,
        blocks,
        status,
      }))
    ).toEqual(expected.map((change) => ({ ...change, status: 'accepted' })))
  })
})

describe('the notices of the agent and early error results', () => {
  it('tells the agent in an unknown_tool result', async () => {
    const { session, call } = await setup('A\n\nB')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.discard()
    const error = failure(await call('no_such_tool', {}))
    expect(error.code).toBe('unknown_tool')
    expect(error.message).toMatch(/^All of your earlier changes were discarded/)
    expect(firstLine(await call('get_outline', {}))).not.toContain('discarded')
  })

  it('keeps the notice for the next result after an aborted call', async () => {
    const { session, call } = await setup('A\n\nB')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.discard()
    const controller = new AbortController()
    controller.abort()
    const aborted = failure(
      await session.call('get_outline', {}, { signal: controller.signal })
    )
    expect(aborted.code).toBe('aborted')
    expect(aborted.message).not.toContain('discarded')
    expect(firstLine(await call('get_outline', {}))).toMatch(
      /^All of your earlier changes were discarded/
    )
  })

  it('tells the agent in an editor_locked result', async () => {
    const { view, session, call } = await setup('A\n\nB\n\nC')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'Y' })
    typeIn(view, 'b1', 'U')
    expect(session.commit()).toMatchObject({ status: 'review' })
    const error = failure(await call('get_outline', {}))
    expect(error.code).toBe('editor_locked')
    expect(error.message).toMatch(/^Your change of block b1 was dropped/)
  })
})
