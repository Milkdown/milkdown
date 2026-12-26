import type { CmdKey } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  clearDiffReviewCmd,
  computeAcceptedDoc,
  diff,
  diffConfig,
  diffPluginKey,
  getPendingChanges,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
} from '@milkdown/plugin-diff'
import { trailing } from '@milkdown/plugin-trailing'
import { commonmark, docSchema } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { createNodeSignature } from '@milkdown/prose'
import { Fragment } from '@milkdown/prose/model'
import { Plugin, TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand, replaceAll } from '@milkdown/utils'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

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
import { buildWorking, classifyHunks, deriveHunks, summarize } from '../pending'
import { openSession } from '../session'
import { readTools, writeTools } from '../tools'
import { getBlocks } from '../tools/context'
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

  for (const side of ['before', 'after'] as const) {
    it(`gives accepted when a remote peer inserts a block ${side} a change`, async () => {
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
        const { session, call, reviewing, markdown, command } = open(
          editor,
          view
        )
        const results: AgentReviewResult[] = []
        session.on('review', (result) => results.push(result))
        await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
        session.commit()
        const block = resolveBlockRef(view.state, 'b2')!
        const at =
          side === 'before' ? block.pos : block.pos + block.node.nodeSize
        const { schema } = view.state
        view.dispatch(
          view.state.tr
            .insert(at, schema.nodes.paragraph!.create(null, schema.text('R')))
            .setMeta('remote', true)
        )
        expect(reviewing()).toBe(true)
        command(acceptAllDiffsCmd.key)
        await events()
        expect(markdown()).toBe(
          side === 'before' ? 'A\n\nR\n\nX\n\nC\n' : 'A\n\nX\n\nR\n\nC\n'
        )
        expect(results[0]).toMatchObject({
          end: 'resolved',
          changes: [{ status: 'accepted', refs: ['b2'] }],
        })
      } finally {
        await editor.destroy()
      }
    })
  }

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

describe('reviewing', () => {
  it('is true from the start of the review of commit to its end', async () => {
    const seen: boolean[] = []
    let read: () => boolean = () => false
    // A plugin view that sees the start of the review reads the session.
    const probe = $prose(
      () =>
        new Plugin({
          view: () => ({
            update: (view, prev) => {
              const active = !!diffPluginKey.getState(view.state)?.active
              const was = !!diffPluginKey.getState(prev)?.active
              if (active && !was) seen.push(read())
            },
          }),
        })
    )
    const { session, call, command } = await setup('A', {}, [probe])
    read = () => session.reviewing
    expect(session.reviewing).toBe(false)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    expect(session.reviewing).toBe(false)
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(seen).toEqual([true])
    expect(session.reviewing).toBe(true)
    command(acceptAllDiffsCmd.key)
    expect(session.reviewing).toBe(false)
  })

  it('is false for a review that other code started', async () => {
    const { session, call, command, reviewing } = await setup('A\n\nB')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    command(startDiffReviewCmd.key, 'C')
    expect(reviewing()).toBe(true)
    expect(session.reviewing).toBe(false)
    expect(session.commit()).toEqual({ status: 'busy' })
    expect(session.reviewing).toBe(false)
  })

  it('ends when a new review takes the place of the review', async () => {
    const { session, call, command, reviewing, markdown } =
      await setup('A\n\nB')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.commit()
    expect(session.reviewing).toBe(true)

    command(startDiffReviewCmd.key, 'Other')
    expect(reviewing()).toBe(true)
    expect(session.reviewing).toBe(false)
    await events()
    expect(results).toHaveLength(1)
    expect(results[0]!.end).toBe('interrupted')
    expect(results[0]!.changes[0]!.status).toBe('rejected')
    expect(session.pending).toEqual([])

    // The end of the other review is not a review of the session.
    command(acceptAllDiffsCmd.key)
    await events()
    expect(reviewing()).toBe(false)
    expect(markdown()).toBe('Other\n')
    expect(results).toHaveLength(1)
    // The session can start a new review after it.
    await call('read_document', {})
    expect(
      (await call('insert_blocks', { after: 'start', markdown: 'N' })).ok
    ).toBe(true)
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(session.reviewing).toBe(true)
  })

  it('is false when the editor does not take the start', async () => {
    let blocked = false
    const lock = $prose(() => new Plugin({ filterTransaction: () => !blocked }))
    const { call, session } = await setup('A', {}, [lock])
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    blocked = true
    expect(session.commit()).toEqual({ status: 'locked' })
    expect(session.reviewing).toBe(false)
  })

  it('is false after dispose, and in the direct mode', async () => {
    const { editor, session, call, reviewing } = await setup('A')
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.commit()
    session.dispose()
    expect(reviewing()).toBe(true)
    expect(session.reviewing).toBe(false)
    const direct = editor.action(createAgentSession({ mode: 'direct' }))
    expect(direct.reviewing).toBe(false)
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

describe('a read-only editor in the review mode', () => {
  it('keeps the writes pending, and starts no review until it is editable', async () => {
    const { view, call, session, markdown, working, reviewing } =
      await setup('A')
    view.setProps({ editable: () => false })
    expect(
      content(
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
      )
    ).toBe('Edited block b1.')
    expect(markdown()).toBe('A\n')
    expect(working()).toBe('X\n')

    expect(session.commit()).toEqual({ status: 'locked' })
    expect(reviewing()).toBe(false)
    expect(session.pending).toHaveLength(1)
    expect(markdown()).toBe('A\n')

    view.setProps({ editable: () => true })
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(reviewing()).toBe(true)
  })

  it('returns ok for a write with no change', async () => {
    const { view, call } = await setup('A')
    view.setProps({ editable: () => false })
    expect(
      content(
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'A' })
      )
    ).toBe(
      'Block b1 did not change: the new Markdown gives the same content as before.'
    )
  })

  it('keeps a review that is active when the editor becomes read-only', async () => {
    const { view, call, session, command, markdown, reviewing } =
      await setup('A')
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.commit()
    view.setProps({ editable: () => false })

    expect(reviewing()).toBe(true)
    expect(failure(await call('read_document', {})).code).toBe('editor_locked')
    expect(session.commit()).toEqual({ status: 'busy' })
    await events()
    expect(results).toEqual([])

    view.setProps({ editable: () => true })
    command(acceptAllDiffsCmd.key)
    await events()
    expect(markdown()).toBe('X\n')
    expect(results).toMatchObject([{ end: 'resolved' }])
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
  /// The ways to end a review: accept all, accept each chunk from the
  /// first, reject the last chunk and accept all, and reject all.
  type Path = 'all' | 'chunks' | 'reject last' | 'reject all'
  const PATHS: Path[] = ['all', 'chunks', 'reject last', 'reject all']

  function end(ctx: ReturnType<typeof open>, path: Path) {
    const { command, reviewing } = ctx
    if (path === 'all') command(acceptAllDiffsCmd.key)
    else if (path === 'reject all') command(clearDiffReviewCmd.key)
    else if (path === 'reject last') {
      const count = getPendingChanges(diffPluginKey.getState(ctx.view.state)!)
      command(rejectDiffChunkCmd.key, count.length - 1)
      if (reviewing()) command(acceptAllDiffsCmd.key)
    } else
      for (let step = 0; reviewing(); step++) {
        expect(step).toBeLessThan(20)
        expect(command(acceptDiffChunkCmd.key, 0)).toBe(true)
      }
    expect(reviewing()).toBe(false)
  }

  /// Review the changes of `write` on each path, and give the markdown,
  /// the statuses and the result of `check` for each path.
  async function review(
    value: string,
    config: Partial<AgentConfig>,
    write: (ctx: ReturnType<typeof open>) => Promise<unknown>,
    check: (ctx: ReturnType<typeof open>, result: AgentReviewResult) => unknown,
    plugins: MilkdownPlugin[] = []
  ) {
    const out: Record<string, unknown> = {}
    for (const path of PATHS) {
      const ctx = await setup(value, config, plugins)
      const results: AgentReviewResult[] = []
      ctx.session.on('review', (result) => results.push(result))
      await ctx.readAll()
      await write(ctx)
      const before = ctx.refs()
      expect(ctx.session.commit()).toMatchObject({ status: 'review' })
      // The review does not change the refs of the editor.
      expect(ctx.refs()).toEqual(before)
      end(ctx, path)
      await events()
      expect(results).toHaveLength(1)
      out[path] = {
        markdown: ctx.markdown(),
        statuses: results[0]!.changes.map((change) => change.status),
        check: await check(ctx, results[0]!),
      }
      await ctx.editor.destroy()
    }
    return out
  }

  for (const [name, config] of [
    ['the same ignoreAttrs as the diff', {}],
    ['no ignoreAttrs for the refs', { ignoreAttrs: {} }],
  ] as const) {
    it(`does not write a hidden marker on any path, with ${name}`, async () => {
      const out = await review(
        '* a\n* b\n\nM\n\nZ',
        config,
        async ({ call }) => {
          await call('replace_blocks', { from: 'b1', markdown: '- a\n- c' })
          await call('edit_block', {
            block: 'b3',
            old_text: 'Z',
            new_text: 'Q',
          })
        },
        ({ view, context }) => {
          // A read record of b1 is valid only when the agent saw the
          // content of b1 now. The refs see the marker only with no
          // ignoreAttrs.
          const read = context.reads.get('b1')
          const live = getBlockRefs(view.state).find((e) => e.ref === 'b1')
          return {
            marker: view.state.doc.firstChild!.attrs.marker,
            read: read !== undefined && read.rev === live?.rev,
          }
        }
      )
      const seen = 'ignoreAttrs' in config ? false : true
      expect(out).toEqual({
        all: {
          markdown: '* a\n* c\n\nM\n\nQ\n',
          statuses: ['accepted', 'accepted'],
          check: { marker: '*', read: seen },
        },
        chunks: {
          markdown: '* a\n* c\n\nM\n\nQ\n',
          statuses: ['accepted', 'accepted'],
          check: { marker: '*', read: seen },
        },
        'reject last': {
          markdown: '* a\n* c\n\nM\n\nZ\n',
          statuses: ['accepted', 'rejected'],
          check: { marker: '*', read: seen },
        },
        'reject all': {
          markdown: '* a\n* b\n\nM\n\nZ\n',
          statuses: ['rejected', 'rejected'],
          check: { marker: '*', read: false },
        },
      })
    })

    it(`does not write a hidden nested marker on any path, with ${name}`, async () => {
      const out = await review(
        '> * a\n> * b\n\nM\n\nZ',
        config,
        async ({ call }) => {
          await call('replace_blocks', { from: 'b1', markdown: '> - a\n> - c' })
          await call('edit_block', {
            block: 'b3',
            old_text: 'Z',
            new_text: 'Q',
          })
        },
        () => undefined
      )
      expect(
        Object.values(out).map((o) => (o as { markdown: string }).markdown)
      ).toEqual([
        '> * a\n> * c\n\nM\n\nQ\n',
        '> * a\n> * c\n\nM\n\nQ\n',
        '> * a\n> * c\n\nM\n\nZ\n',
        '> * a\n> * b\n\nM\n\nZ\n',
      ])
    })
  }

  it('does not write a hidden marker of a block with a new ref', async () => {
    // The refs count the marker, so the list gets a new ref, and the
    // ref b1 goes to the new paragraph.
    const out = await review(
      '* a\n* b',
      { ignoreAttrs: {} },
      async ({ call, session }) => {
        await call('replace_blocks', {
          from: 'b1',
          markdown: 'Intro\n\n- a\n- b',
        })
        expect(session.pending).toEqual([
          { after: null, replaces: ['b1'], blocks: ['b1', 'b2'] },
        ])
      },
      async ({ reads, call }, result) => {
        const [intro, list] = result.changes[0]!.refs
        // The agent saw the paragraph, but not the list with this marker.
        return {
          refs: result.changes[0]!.refs.length,
          intro: intro ? reads()[intro] !== undefined : 'none',
          list: list ? reads()[list] : 'none',
          stale: list
            ? failure(await call('delete_blocks', { from: list })).code
            : 'none',
        }
      }
    )
    expect(out.all).toEqual({
      markdown: 'Intro\n\n* a\n* b\n',
      statuses: ['accepted'],
      check: { refs: 2, intro: true, list: undefined, stale: 'stale' },
    })
    expect(out.chunks).toEqual(out.all)
    expect(out['reject all']).toMatchObject({
      markdown: '* a\n* b\n',
      statuses: ['rejected'],
    })
  })

  it('does not apply the delete of a trailing empty paragraph that the review does not show', async () => {
    const out = await review(
      'A',
      {},
      async ({ view, call, session }) => {
        const { state } = view
        view.dispatch(
          state.tr.insert(
            state.doc.content.size,
            state.schema.nodes.hr!.create()
          )
        )
        expect(getBlockRefs(view.state)).toHaveLength(3)
        await call('read_document', {})
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
        await call('delete_blocks', { from: 'b3' })
        expect(session.pending).toHaveLength(2)
      },
      async ({ view, call }, result) => ({
        blocks: view.state.doc.childCount,
        replaces: result.changes.map((change) => change.replaces),
        notice: firstLine(await call('get_outline', {})).slice(0, 52),
      }),
      trailing
    )
    const check = {
      blocks: 3,
      replaces: [['b1']],
      notice: 'Your deletion of block b3 was not applied, because t',
    }
    expect(out).toEqual({
      all: { markdown: 'X\n\n***\n', statuses: ['accepted'], check },
      chunks: { markdown: 'X\n\n***\n', statuses: ['accepted'], check },
      'reject last': {
        markdown: 'A\n\n***\n',
        statuses: ['rejected'],
        check,
      },
      'reject all': { markdown: 'A\n\n***\n', statuses: ['rejected'], check },
    })
  })

  it('reviews an insert of a block that equals the block after it', async () => {
    const out = await review(
      'A\n\nB\n\nC',
      {},
      async ({ call }) => {
        await call('insert_blocks', { after: 'b1', markdown: 'B' })
        await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'Z' })
      },
      async ({ call }) => firstLine(await call('get_outline', {}))
    )
    expect(out.all).toMatchObject({
      markdown: 'A\n\nB\n\nB\n\nZ\n',
      statuses: ['accepted', 'accepted'],
    })
    expect((out.all as { check: string }).check).not.toContain('not applied')
    expect(out.chunks).toMatchObject({
      markdown: 'A\n\nB\n\nB\n\nZ\n',
      statuses: ['accepted', 'accepted'],
    })
    // The review shows the edit as a delete of C and an insert of Z. The
    // run rejects the insert of Z and accepts the delete of C.
    expect(out['reject last']).toMatchObject({
      markdown: 'A\n\nB\n\nB\n',
      statuses: ['accepted', 'partial'],
    })
    expect(out['reject all']).toMatchObject({
      markdown: 'A\n\nB\n\nC\n',
      statuses: ['rejected', 'rejected'],
    })
  })

  it('reviews an insert of a block that equals the block after it, alone', async () => {
    const { session, call } = await setup('A\n\nB')
    await call('insert_blocks', { after: 'b1', markdown: 'B' })
    expect(session.commit()).toEqual({
      status: 'review',
      changes: [{ after: 'b1', replaces: [], blocks: ['b3'] }],
    })
  })

  it('gives only the shown changes in the result of commit', async () => {
    const { session, call, command, markdown, readAll } = await setup(
      'K\n\nY\n\nZ\n\nM\n\n* a',
      { ignoreAttrs: {} }
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await readAll()
    await call('insert_blocks', { after: 'start', markdown: 'Y' })
    await call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'z2' })
    await call('replace_blocks', { from: 'b5', markdown: '- a' })
    expect(session.pending).toHaveLength(3)
    const pending = session.pending
    expect(session.commit()).toEqual({
      status: 'review',
      changes: [pending[0], pending[1]],
    })
    expect(failure(await call('get_outline', {})).message).toMatch(
      /^Your change of block b5 was not applied, because the review does not show it/
    )
    command(acceptAllDiffsCmd.key)
    await events()
    expect(markdown()).toBe('Y\n\nK\n\nz2\n\nM\n\n* a\n')
    expect(results[0]!.changes.map((change) => change.status)).toEqual([
      'accepted',
      'accepted',
    ])
  })

  it('tells the agent about a change that the review does not show', async () => {
    const { session, call, reviewing } = await setup('* a\n\nB', {
      ignoreAttrs: {},
    })
    await call('read_document', {})
    await call('replace_blocks', { from: 'b1', markdown: '- a' })
    expect(session.pending).toHaveLength(1)
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(reviewing()).toBe(false)
    expect(session.pending).toEqual([])
    const text = content(await call('get_outline', {}))
    expect(text.split('\n').slice(0, 2)).toEqual([
      'Your change of block b1 was not applied, because the review does not show it: it changes only how the Markdown is written, for example the marker of a list, or an empty block at the end of the document. The document did not change there.',
      'The document now has the current content of these blocks. Read them again before you change them.',
    ])
    expect(content(await call('get_outline', {}))).not.toContain('not applied')
  })
})

describe('a plugin view that acts on the start of the review', () => {
  it('ends the review of the session when a plugin view starts another one', async () => {
    let armed = true
    let other: Node | null = null
    const starter = $prose(
      () =>
        new Plugin({
          view: () => ({
            update: (view) => {
              const state = diffPluginKey.getState(view.state)
              if (!armed || !state?.active) return
              armed = false
              other = view.state.schema.node('doc', null, [
                view.state.schema.text
                  ? view.state.schema.nodes.paragraph!.create(
                      null,
                      view.state.schema.text('Other')
                    )
                  : view.state.schema.nodes.paragraph!.create(),
              ])
              view.dispatch(
                view.state.tr.setMeta(diffPluginKey, {
                  type: 'start',
                  newDoc: other,
                })
              )
            },
          }),
        })
    )
    const { session, call, reviewing, view, command, markdown } = await setup(
      'A\n\nB',
      {},
      [starter]
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(diffPluginKey.getState(view.state)?.newDoc).toBe(other)
    expect(reviewing()).toBe(true)
    expect(session.reviewing).toBe(false)
    expect(session.pending).toEqual([])
    await events()
    expect(results).toEqual([
      {
        end: 'interrupted',
        changes: [
          {
            after: 'b1',
            replaces: ['b2'],
            blocks: ['b2'],
            status: 'rejected',
            refs: ['b2'],
          },
        ],
      },
    ])
    command(clearDiffReviewCmd.key)
    await events()
    expect(results).toHaveLength(1)
    expect(markdown()).toBe('A\n\nB\n')
  })

  it('reports a review that a plugin view accepts during the start', async () => {
    let armed = true
    const accepter = $prose(
      (ctx) =>
        new Plugin({
          view: () => ({
            update: (view) => {
              if (!armed || !diffPluginKey.getState(view.state)?.active) return
              armed = false
              ctx.get(commandsCtx).call(acceptAllDiffsCmd.key)
            },
          }),
        })
    )
    const { session, call, reviewing, markdown } = await setup('A\n\nB', {}, [
      accepter,
    ])
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(reviewing()).toBe(false)
    expect(markdown()).toBe('A\n\nX\n')
    expect(session.reviewing).toBe(false)
    expect(session.pending).toEqual([])
    await events()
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
        ],
      },
    ])
    // No change was dropped.
    expect(content(await call('get_outline', {}))).not.toContain('dropped')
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
    expect(session.reviewing).toBe(true)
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
  it('keeps the notice after an aborted result of a host tool', async () => {
    const { editor, view } = await createEditor(
      'A\n\nB',
      {
        buildTools: (builder) =>
          builder.add({
            name: 'cancel',
            description: 'Return an aborted error.',
            inputSchema: { type: 'object' },
            readOnly: true,
            run: () => ({
              ok: false,
              error: { code: 'aborted', message: 'Canceled.' },
            }),
          }),
      },
      diff
    )
    const { session, call } = open(editor, view)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
    session.discard()
    expect(failure(await call('cancel', {}))).toEqual({
      code: 'aborted',
      message: 'Canceled.',
    })
    expect(firstLine(await call('get_outline', {}))).toMatch(
      /^All of your earlier changes were discarded/
    )
  })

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

describe('the hunks that a review shows', () => {
  /// Class the pending changes as `commit` does, and check the result
  /// with the diff: each shown change is needed for the review, and the
  /// hidden changes add nothing to it.
  function classify(ctx: ReturnType<typeof open>) {
    const live = ctx.view.state
    const blocks = getBlocks(live)
    const hunks = deriveHunks(
      blocks,
      getBlocks(ctx.context.getState()),
      ctx.context.signature
    )
    const config = ctx.editor.ctx.get(diffConfig.key)
    const shown = createNodeSignature(config.ignoreAttrs)
    const accept = (doc: Node) => computeAcceptedDoc(live.doc, doc, config)
    const review = (list: readonly (typeof hunks)[number][]) => {
      const built = buildWorking(live.doc, blocks, list)!
      return shown(accept(live.doc.copy(Fragment.fromArray([...built.nodes]))))
    }
    const result = classifyHunks(live.doc, blocks, hunks, accept, shown)!
    const key = shown(result.target)
    expect(review(hunks)).toBe(key)
    expect(review(result.shown)).toBe(key)
    for (const hunk of result.shown)
      expect(review(result.shown.filter((other) => other !== hunk))).not.toBe(
        key
      )
    return {
      shown: summarize(result.shown).map((change) => change.replaces),
      hidden: summarize(result.hidden).map((change) => change.replaces),
    }
  }

  const cases: [
    string,
    string,
    Partial<AgentConfig>,
    MilkdownPlugin[],
    (ctx: ReturnType<typeof open>) => Promise<unknown>,
    { shown: string[][]; hidden: string[][] },
  ][] = [
    [
      'an insert of a block that equals the block after it',
      'A\n\nB\n\nC',
      {},
      [],
      async ({ call }) => {
        await call('insert_blocks', { after: 'b1', markdown: 'B' })
        await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'Z' })
      },
      { shown: [[], ['b3']], hidden: [] },
    ],
    [
      'a change of a marker next to changes that the diff aligns in another way',
      'K\n\nY\n\nZ\n\nM\n\n* a',
      { ignoreAttrs: {} },
      [],
      async ({ call }) => {
        await call('insert_blocks', { after: 'start', markdown: 'Y' })
        await call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'z2' })
        await call('replace_blocks', { from: 'b5', markdown: '- a' })
      },
      { shown: [[], ['b2', 'b3']], hidden: [['b5']] },
    ],
    [
      'a list with a new marker and a new item',
      '* a\n* b\n\nM\n\nZ',
      {},
      [],
      async ({ call }) => {
        await call('replace_blocks', { from: 'b1', markdown: '- a\n- c' })
        await call('edit_block', { block: 'b3', old_text: 'Z', new_text: 'Q' })
      },
      { shown: [['b1'], ['b3']], hidden: [] },
    ],
    [
      'a list with only a new marker',
      '* a\n\nM\n\nZ',
      { ignoreAttrs: {} },
      [],
      async ({ call }) => {
        await call('replace_blocks', { from: 'b1', markdown: '- a' })
        await call('edit_block', { block: 'b3', old_text: 'Z', new_text: 'Q' })
      },
      { shown: [['b3']], hidden: [['b1']] },
    ],
    [
      'a new paragraph before a list with a new marker',
      '* a\n* b',
      { ignoreAttrs: {} },
      [],
      async ({ call }) => {
        await call('replace_blocks', {
          from: 'b1',
          markdown: 'Intro\n\n- a\n- b',
        })
      },
      { shown: [['b1']], hidden: [] },
    ],
    [
      'the delete of a trailing empty paragraph',
      'A',
      {},
      trailing,
      async ({ call, view }) => {
        const { state } = view
        view.dispatch(
          state.tr.insert(
            state.doc.content.size,
            state.schema.nodes.hr!.create()
          )
        )
        await call('read_document', {})
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'X' })
        await call('delete_blocks', { from: 'b3' })
      },
      { shown: [['b1']], hidden: [['b3']] },
    ],
  ]

  for (const [name, value, config, plugins, write, expected] of cases) {
    it(`classes ${name}`, async () => {
      const ctx = await setup(value, config, plugins)
      await ctx.readAll()
      await write(ctx)
      expect(classify(ctx)).toEqual(expected)
    })
  }
})

/// An editor whose diff plugin lets a transaction with the meta
/// `remote` through during a review, as a collaborative binding does.
async function remoteSetup(value: string, plugins: MilkdownPlugin[] = []) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(diffConfig.key, (prev) => ({
        ...prev,
        isRemoteTransaction: (tr) => tr.getMeta('remote') === true,
      }))
    })
    .use(commonmark)
    .use(gfm)
    .use(agent)
    .use(diff)
    .use(plugins)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  return open(editor, editor.ctx.get(editorViewCtx))
}

/// Insert a paragraph with `text` at `pos` as a remote peer.
function remoteInsert(view: EditorView, pos: number, text: string) {
  const { schema } = view.state
  view.dispatch(
    view.state.tr
      .insert(pos, schema.nodes.paragraph!.create(null, schema.text(text)))
      .setMeta('remote', true)
  )
}

describe('changes that cancel each other out', () => {
  it('drops them and tells the agent', async () => {
    const { session, call, reviewing } = await setup('A\n\nA\n\nA')
    await call('read_document', {})
    await call('insert_blocks', { after: 'start', markdown: 'A' })
    await call('delete_blocks', { from: 'b3' })
    expect(session.pending).toHaveLength(2)
    expect(session.commit()).toEqual({ status: 'empty' })
    expect(reviewing()).toBe(false)
    expect(session.pending).toEqual([])
    const text = content(await call('get_outline', {}))
    expect(text.split('\n').slice(0, 3)).toEqual([
      'Your insert of 1 block (b4) at the start of the document was not applied, because together with your other changes it does not change the document. The document is as before.',
      'Your deletion of block b3 was not applied, because together with your other changes it does not change the document. The document is as before.',
      'The ref b4 is no longer valid.',
    ])
    expect(session.commit()).toEqual({ status: 'empty' })
  })
})

describe('empty blocks at the end of the review result', () => {
  for (const path of ['all', 'reject'] as const) {
    it(`does not count an empty heading as a placeholder: ${path}`, async () => {
      const { view, session, call, command, markdown } = await setup('#')
      expect(view.state.doc.firstChild!.type.name).toBe('heading')
      const results: AgentReviewResult[] = []
      session.on('review', (result) => results.push(result))
      await call('read_document', {})
      await call('replace_blocks', { from: 'b1', markdown: '```\n```' })
      expect(session.commit()).toMatchObject({ status: 'review' })
      command(path === 'all' ? acceptAllDiffsCmd.key : clearDiffReviewCmd.key)
      await events()
      expect(view.state.doc.firstChild!.type.name).toBe(
        path === 'all' ? 'code_block' : 'heading'
      )
      expect(markdown()).not.toBeUndefined()
      expect(results[0]!.changes[0]!.status).toBe(
        path === 'all' ? 'accepted' : 'rejected'
      )
    })
  }
})

describe('the review of the session and remote changes', () => {
  it('counts a remote block before an accepted change as not part of it', async () => {
    const ctx = await remoteSetup('A')
    const { view, session, call, command, markdown } = ctx
    const { state } = view
    view.dispatch(
      state.tr.insert(
        state.doc.content.size,
        state.schema.nodes.paragraph!.create()
      )
    )
    expect(view.state.doc.childCount).toBe(2)
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('read_document', {})
    await call('replace_blocks', { from: 'b1', to: 'b2', markdown: 'X' })
    expect(session.commit()).toMatchObject({ status: 'review' })
    remoteInsert(view, 0, 'R')
    expect(ctx.reviewing()).toBe(true)
    command(acceptAllDiffsCmd.key)
    await events()
    expect(markdown()).toBe('R\n\nX\n')
    expect(results[0]).toMatchObject({
      end: 'resolved',
      changes: [{ status: 'accepted' }],
    })
  })

  for (const when of ['inside the start', 'after commit'] as const) {
    it(`keeps its review when a remote peer changes another block ${when}`, async () => {
      let armed = when === 'inside the start'
      const peer = $prose(
        () =>
          new Plugin({
            view: () => ({
              update: (view) => {
                if (!armed || !diffPluginKey.getState(view.state)?.active)
                  return
                armed = false
                remoteInsert(view, 0, 'R')
              },
            }),
          })
      )
      const ctx = await remoteSetup('A\n\nB\n\nC', [peer])
      const { view, session, call, command, markdown } = ctx
      const results: AgentReviewResult[] = []
      session.on('review', (result) => results.push(result))
      await call('edit_block', { block: 'b3', old_text: 'C', new_text: 'X' })
      expect(session.commit()).toMatchObject({ status: 'review' })
      if (when === 'after commit') remoteInsert(view, 0, 'R')
      await events()
      expect(markdown()).toBe('R\n\nA\n\nB\n\nC\n')
      expect(ctx.reviewing()).toBe(true)
      expect(session.reviewing).toBe(true)
      expect(results).toEqual([])
      command(acceptAllDiffsCmd.key)
      await events()
      expect(markdown()).toBe('R\n\nA\n\nB\n\nX\n')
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
  }

  it('ends once as interrupted when a remote change conflicts', async () => {
    const ctx = await remoteSetup('A\n\nB')
    const { view, session, call } = ctx
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    session.commit()
    const block = resolveBlockRef(view.state, 'b2')!
    view.dispatch(
      view.state.tr.insertText('R', block.pos + 1).setMeta('remote', true)
    )
    await events()
    await events()
    expect(ctx.reviewing()).toBe(false)
    expect(session.reviewing).toBe(false)
    expect(results).toHaveLength(1)
    expect(results[0]!.end).toBe('interrupted')
  })
})

describe('a review that a plugin view replaces and ends during the start', () => {
  it('ends the review of the session as interrupted', async () => {
    let armed = true
    const replacer = $prose(
      (ctx) =>
        new Plugin({
          view: () => ({
            update: (view) => {
              if (!armed || !diffPluginKey.getState(view.state)?.active) return
              armed = false
              const parser = ctx.get(parserCtx)
              view.dispatch(
                view.state.tr.setMeta(diffPluginKey, {
                  type: 'start',
                  newDoc: parser('A\n\nZ'),
                })
              )
              ctx.get(commandsCtx).call(acceptAllDiffsCmd.key)
            },
          }),
        })
    )
    const { session, call, reviewing, markdown } = await setup('A\n\nB', {}, [
      replacer,
    ])
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await call('edit_block', { block: 'b2', old_text: 'B', new_text: 'X' })
    expect(session.commit()).toMatchObject({ status: 'review' })
    expect(reviewing()).toBe(false)
    expect(markdown()).toBe('A\n\nZ\n')
    await events()
    await events()
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      end: 'interrupted',
      changes: [{ replaces: ['b2'], status: 'partial' }],
    })
  })
})

describe('a schema that allows an empty document', () => {
  const emptyDoc = docSchema.extendSchema((prev) => (ctx) => ({
    ...prev(ctx),
    content: 'block*',
  }))

  it('works on an empty document in the review mode', async () => {
    const { view, session, call, command, markdown } = await setup('', {}, [
      ...emptyDoc,
    ])
    expect(view.state.doc.childCount).toBe(0)
    expect(content(await call('get_outline', {}))).toMatch(
      /^The document is empty/
    )
    expect(
      content(await call('insert_blocks', { after: 'start', markdown: 'N' }))
    ).toContain('Inserted 1 block')
    expect(session.pending).toHaveLength(1)
    expect(session.commit()).toMatchObject({ status: 'review' })
    command(acceptAllDiffsCmd.key)
    expect(markdown()).toBe('N\n')
  })

  it('deletes all blocks in the review mode', async () => {
    const { view, session, call, command, working, readAll } = await setup(
      'A\n\nB',
      {},
      [...emptyDoc]
    )
    await readAll()
    expect(
      content(await call('delete_blocks', { from: 'b1', to: 'b2' }))
    ).toContain('Deleted')
    expect(working()).toBe('')
    expect(session.commit()).toMatchObject({ status: 'review' })
    command(acceptAllDiffsCmd.key)
    expect(view.state.doc.childCount).toBe(0)
  })

  for (const mode of ['direct', 'review'] as const) {
    it(`gives a true result of each tool on an empty document: ${mode}`, async () => {
      let call: (name: string, input: unknown) => Promise<AgentToolResult>
      if (mode === 'direct') {
        const { editor, view } = await createEditor('', {}, [...emptyDoc])
        expect(view.state.doc.childCount).toBe(0)
        const session = editor.action(createAgentSession({ mode: 'direct' }))
        call = (name, input) => session.call(name, input)
      } else {
        // The working document is empty after a delete of all blocks.
        const ctx = await setup('A', {}, [...emptyDoc])
        await ctx.readAll()
        content(await ctx.call('delete_blocks', { from: 'b1' }))
        expect(ctx.working()).toBe('')
        call = ctx.call
      }
      const empty = 'The document is empty. It has no blocks.'
      expect(content(await call('read_document', {}))).toBe(empty)
      expect(failure(await call('read_document', { from: 'b1' })).code).toBe(
        'unknown_block'
      )
      expect(content(await call('get_selection', {}))).toBe(
        'The document is empty. It has no blocks, so the selection has no content.'
      )
      expect(content(await call('search_document', { query: 'A' }))).toBe(
        'No match for the text "A".'
      )
      expect(
        failure(
          await call('edit_block', {
            block: 'b1',
            old_text: 'A',
            new_text: 'Z',
          })
        ).code
      ).toBe('unknown_block')
      expect(
        failure(await call('replace_blocks', { from: 'b1', markdown: 'Z' }))
          .code
      ).toBe('unknown_block')
      expect(failure(await call('delete_blocks', { from: 'b1' })).code).toBe(
        'unknown_block'
      )
      expect(
        content(await call('insert_blocks', { after: 'start', markdown: 'N' }))
      ).toMatch(/^Inserted 1 block at the start of the document/)
    })
  }

  it('deletes all blocks in the direct mode', async () => {
    const { editor, view } = await createEditor('A\n\nB', {}, [...emptyDoc])
    const session = editor.action(createAgentSession({ mode: 'direct' }))
    await session.call('read_document', {})
    expect(
      content(await session.call('delete_blocks', { from: 'b1', to: 'b2' }))
    ).toContain('Deleted')
    expect(view.state.doc.childCount).toBe(0)
  })
})
