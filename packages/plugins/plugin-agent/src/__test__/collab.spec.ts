import type { Editor } from '@milkdown/core'

import { editorHistoryCtx, editorViewCtx } from '@milkdown/core'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import { acceptAllDiffsCmd, diff } from '@milkdown/plugin-diff'
import { callCommand } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'
import { prosemirrorToYDoc } from 'y-prosemirror'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import type { AgentSessionMode } from '..'

import { createAgentSession, getBlockRefAt } from '..'
import { content, createEditor, failure } from './helpers'

// Two editors with a real y-prosemirror binding of @milkdown/plugin-collab.
// The test sends the updates from one doc to the other by hand, so a
// remote change comes at a known time.

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

/// Send the updates of each doc to the other doc.
function sync(a: Doc, b: Doc) {
  applyUpdate(b, encodeStateAsUpdate(a))
  applyUpdate(a, encodeStateAsUpdate(b))
}

/// Type `text` at the end of the top-level block that has `needle`.
function typeIn(editor: Editor, needle: string, text: string) {
  const view = viewOf(editor)
  let end = -1
  view.state.doc.forEach((node, offset) => {
    if (end < 0 && node.textContent.includes(needle))
      end = offset + node.nodeSize - 1
  })
  expect(end).toBeGreaterThan(0)
  view.dispatch(view.state.tr.insertText(text, end))
}

/// The ref of the top-level block that has `needle` in the editor.
function refOf(editor: Editor, needle: string) {
  const { state } = viewOf(editor)
  let index = -1
  state.doc.forEach((node, _, i) => {
    if (index < 0 && node.textContent.includes(needle)) index = i
  })
  const entry = getBlockRefAt(state, index)
  if (!entry) throw new Error(`No block has "${needle}".`)
  return entry.ref
}

/// Two editors bound to two Yjs docs with the same content. The agent
/// works in the local editor. The other editor is a remote peer.
async function setup(mode: AgentSessionMode) {
  const value = 'Alpha\n\nBeta\n\nGamma'
  const { editor: local } = await createEditor(value, {}, [collab, ...diff])
  const { editor: remote } = await createEditor('', {}, [collab])

  const localDoc = prosemirrorToYDoc(viewOf(local).state.doc, 'prosemirror')
  const remoteDoc = new Doc()
  applyUpdate(remoteDoc, encodeStateAsUpdate(localDoc))
  local.ctx.get(collabServiceCtx).bindDoc(localDoc).connect()
  remote.ctx.get(collabServiceCtx).bindDoc(remoteDoc).connect()
  expect(viewOf(remote).state.doc.textContent).toBe('AlphaBetaGamma')

  const session = local.action(createAgentSession({ mode }))
  return {
    local,
    remote,
    session,
    sync: () => sync(localDoc, remoteDoc),
  }
}

describe('a real y-prosemirror binding', () => {
  it('keeps the refs valid after a remote change between a read and a write', async () => {
    const { local, remote, session, sync } = await setup('direct')
    const read = content(await session.call('read_document', {}))
    const alpha = refOf(local, 'Alpha')
    const beta = refOf(local, 'Beta')
    expect(read).toContain(`[${beta}]\nBeta`)

    typeIn(remote, 'Gamma', ' remote')
    sync()
    expect(viewOf(local).state.doc.textContent).toBe('AlphaBetaGamma remote')
    expect(refOf(local, 'Alpha')).toBe(alpha)
    expect(refOf(local, 'Beta')).toBe(beta)

    content(
      await session.call('edit_block', {
        block: alpha,
        old_text: 'Alpha',
        new_text: 'One',
      })
    )
    content(
      await session.call('replace_blocks', { from: beta, markdown: 'Two' })
    )
    sync()
    expect(viewOf(remote).state.doc.textContent).toBe('OneTwoGamma remote')
    session.dispose()
  })

  it('makes each write one undo step of this editor', async () => {
    const { local, remote, session, sync } = await setup('direct')
    const undo = () => {
      const view = viewOf(local)
      const done = local.ctx
        .get(editorHistoryCtx)!
        .undo(view.state, view.dispatch)
      sync()
      return done
    }
    typeIn(local, 'Alpha', '!')
    // The two writes and the change of the user come one right after the
    // other.
    for (const [needle, text] of [
      ['Alpha', 'One'],
      ['Beta', 'Two'],
    ] as const)
      content(
        await session.call('edit_block', {
          block: refOf(local, needle),
          old_text: needle,
          new_text: text,
        })
      )
    typeIn(local, 'Gamma', '?')
    sync()
    typeIn(remote, 'Gamma', ' remote')
    sync()

    const texts = [viewOf(remote).state.doc.textContent]
    while (undo()) texts.push(viewOf(remote).state.doc.textContent)
    expect(texts).toEqual([
      'One!TwoGamma? remote',
      'One!TwoGamma remote',
      'One!BetaGamma remote',
      'Alpha!BetaGamma remote',
      'AlphaBetaGamma remote',
    ])
    session.dispose()
  })

  it('gives stale for a remote change of the target block', async () => {
    const { local, remote, session, sync } = await setup('direct')
    content(await session.call('read_document', {}))
    const beta = refOf(local, 'Beta')

    typeIn(remote, 'Beta', ' remote')
    sync()

    const error = failure(
      await session.call('replace_blocks', { from: beta, markdown: 'Two' })
    )
    expect(error.code).toBe('stale')
    expect(error.message).toContain(`[${beta}]\nBeta remote`)

    // The stale error shows the block, so the next call runs.
    content(
      await session.call('replace_blocks', {
        from: beta,
        markdown: 'Two remote',
      })
    )
    sync()
    expect(viewOf(remote).state.doc.textContent).toBe('AlphaTwo remoteGamma')
    session.dispose()
  })

  it('keeps a pending change after a remote change of another block, and drops it after a remote change of its block', async () => {
    const { local, remote, session, sync } = await setup('review')
    const alpha = refOf(local, 'Alpha')
    const gamma = refOf(local, 'Gamma')
    content(
      await session.call('edit_block', {
        block: alpha,
        old_text: 'Alpha',
        new_text: 'One',
      })
    )
    content(
      await session.call('edit_block', {
        block: gamma,
        old_text: 'Gamma',
        new_text: 'Three',
      })
    )
    expect(session.pending).toHaveLength(2)

    typeIn(remote, 'Beta', ' remote')
    sync()
    expect(session.pending).toHaveLength(2)
    expect(viewOf(remote).state.doc.textContent).toBe('AlphaBeta remoteGamma')

    typeIn(remote, 'Alpha', ' remote')
    sync()
    expect(session.pending).toEqual([
      { after: refOf(local, 'Beta'), replaces: [gamma], blocks: [gamma] },
    ])
    const outline = content(await session.call('get_outline', {}))
    expect(outline).toContain(
      `Your change of block ${alpha} was dropped, because someone else changed block ${alpha}.`
    )
    expect(outline).toContain('Alpha remote')
    expect(outline).toContain('Three')
    session.dispose()
  })

  it('sends the changes that the user accepts in a review to the peer', async () => {
    const { local, remote, session, sync } = await setup('review')
    const alpha = refOf(local, 'Alpha')
    content(
      await session.call('edit_block', {
        block: alpha,
        old_text: 'Alpha',
        new_text: 'One',
      })
    )
    sync()
    // A pending change stays local.
    expect(viewOf(remote).state.doc.textContent).toBe('AlphaBetaGamma')

    const ends: string[] = []
    session.on('review', (result) =>
      ends.push(`${result.end} ${result.changes.map((c) => c.status)}`)
    )
    expect(session.commit().status).toBe('review')
    expect(local.action(callCommand(acceptAllDiffsCmd.key))).toBe(true)
    sync()

    expect(viewOf(local).state.doc.textContent).toBe('OneBetaGamma')
    expect(viewOf(remote).state.doc.textContent).toBe('OneBetaGamma')
    await Promise.resolve()
    expect(ends).toEqual(['resolved accepted'])
    session.dispose()
  })

  it('keeps a remote change that comes during a review', async () => {
    const { local, remote, session, sync } = await setup('review')
    content(
      await session.call('edit_block', {
        block: refOf(local, 'Alpha'),
        old_text: 'Alpha',
        new_text: 'One',
      })
    )
    expect(session.commit().status).toBe('review')

    typeIn(remote, 'Gamma', ' remote')
    sync()
    expect(session.reviewing).toBe(true)
    expect(viewOf(local).state.doc.textContent).toBe('AlphaBetaGamma remote')

    expect(local.action(callCommand(acceptAllDiffsCmd.key))).toBe(true)
    sync()
    expect(viewOf(local).state.doc.textContent).toBe('OneBetaGamma remote')
    expect(viewOf(remote).state.doc.textContent).toBe('OneBetaGamma remote')
    session.dispose()
  })
})
