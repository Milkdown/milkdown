import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import {
  editorHistoryCtx,
  parserCtx,
  serializerCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import {
  clearDiffReviewCmd,
  diff,
  startDiffReviewCmd,
} from '@milkdown/plugin-diff'
import { history } from '@milkdown/plugin-history'
import { trailing } from '@milkdown/plugin-trailing'
import { undo, undoDepth } from '@milkdown/prose/history'
import { AllSelection, Plugin, TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AgentConfig } from '..'

import { getBlockRefs, resolveBlockRef } from '..'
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
  const { editor, view } = await createEditor(value, config, plugins)
  const { session, context } = editor.action((ctx) =>
    openSession(ctx, [...readTools, ...writeTools])
  )
  const call = (name: string, input: unknown) => session.call(name, input)
  const markdown = () => editor.ctx.get(serializerCtx)(view.state.doc)
  const refs = () =>
    getBlockRefs(view.state).map(({ ref, rev }) => `${ref}@${rev}`)
  const reads = () =>
    Object.fromEntries(
      [...context.reads].map(([ref, { rev, full }]) => [
        ref,
        `${rev}${full ? ' full' : ' part'}`,
      ])
    )
  const readAll = () => call('read_document', {})
  return { editor, view, session, call, markdown, refs, reads, readAll }
}

/// Insert text at the start of the block with the ref `ref`.
function typeIn(view: EditorView, ref: string, text: string) {
  const block = resolveBlockRef(view.state, ref)!
  view.dispatch(view.state.tr.insertText(text, block.pos + 1))
}

describe('edit_block', () => {
  it('replaces the text in a block and keeps its ref', async () => {
    const { call, markdown, refs, reads } = await setup(
      '# Title\n\nHello **world**.\n\nEnd'
    )
    const result = await call('edit_block', {
      block: 'b2',
      old_text: '**world**',
      new_text: '*there*',
    })
    expect(content(result)).toBe('Edited block b2.')
    expect(markdown()).toBe('# Title\n\nHello *there*.\n\nEnd\n')
    expect(refs()).toEqual(['b1@0', 'b2@1', 'b3@0'])
    // The agent did not read the block before, so it does not know all
    // of it now.
    expect(reads()).toEqual({ b2: '1 part' })
  })

  it('records a full read only when the block had a full read before', async () => {
    const { call, reads, readAll } = await setup('One. Two.\n\nEnd')
    await readAll()
    await call('edit_block', {
      block: 'b1',
      old_text: 'One. ',
      new_text: 'One.\n\n',
    })
    expect(reads()).toEqual({ b1: '1 full', b3: '0 full', b2: '0 full' })
  })

  it('does not let an edit of an unread block pass the stale check', async () => {
    const { call } = await setup('One. Two.\n\nEnd')
    await call('edit_block', {
      block: 'b1',
      old_text: 'One. ',
      new_text: 'One.\n\n',
    })
    expect(failure(await call('delete_blocks', { from: 'b1' })).code).toBe(
      'stale'
    )
    expect(failure(await call('delete_blocks', { from: 'b3' })).code).toBe(
      'stale'
    )
  })

  it('edits a heading', async () => {
    const { view, call, refs } = await setup('# Title\n\nText')
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'Title',
          new_text: 'New title',
        })
      )
    ).toBe('Edited block b1.')
    expect(view.state.doc.child(0).textContent).toBe('New title')
    expect(refs()).toEqual(['b1@1', 'b2@0'])
  })

  it('changes only the part that differs, so the cursor stays', async () => {
    const { view, call } = await setup('Hello world, and more text.')
    // The cursor is after "more".
    const cursor = 1 + 'Hello world, and more'.length
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, cursor))
    )
    const dispatch = vi.spyOn(view, 'dispatch')
    await call('edit_block', {
      block: 'b1',
      old_text: 'Hello world',
      new_text: 'Hi world',
    })
    const tr = dispatch.mock.calls[0]![0]
    expect(tr.scrolledIntoView).toBe(false)
    expect(tr.steps).toHaveLength(1)
    expect(tr.steps[0]!.toJSON()).toMatchObject({ from: 2, to: 6 })
    expect(view.state.selection.from).toBe(cursor - 3)
    expect(view.state.doc.textBetween(1, view.state.selection.from)).toBe(
      'Hi world, and more'
    )
  })

  it('needs no earlier read', async () => {
    const { call, reads } = await setup('One\n\nTwo')
    expect(reads()).toEqual({})
    expect(
      content(
        await call('edit_block', {
          block: 'b2',
          old_text: 'Two',
          new_text: '2',
        })
      )
    ).toBe('Edited block b2.')
  })

  it('returns no_match with the current markdown, and records a read', async () => {
    const { call, reads } = await setup('Hello **world**.')
    const error = failure(
      await call('edit_block', {
        block: 'b1',
        old_text: 'Hello world',
        new_text: 'Hi',
      })
    )
    expect(error).toEqual({
      code: 'no_match',
      message: [
        'old_text does not occur in block b1, and the document did not change. The block changed, or old_text is not an exact copy of its Markdown.',
        'The current Markdown of the block follows. Copy old_text exactly from it, then call edit_block again.',
        '',
        '[b1]',
        'Hello **world**.',
      ].join('\n'),
    })
    expect(reads()).toEqual({ b1: '0 full' })
  })

  it('returns ambiguous_match with the number of matches', async () => {
    const { call, markdown } = await setup('A cat and a cat.')
    const error = failure(
      await call('edit_block', {
        block: 'b1',
        old_text: 'cat',
        new_text: 'dog',
      })
    )
    expect(error).toEqual({
      code: 'ambiguous_match',
      message:
        'old_text occurs 2 times in block b1, and the document did not change. It must occur exactly once. Add more of the text before or after the change to old_text, so that it occurs only once. Then call edit_block again.',
    })
    // Matches can overlap.
    expect(
      failure(
        await call('edit_block', { block: 'b1', old_text: ' ', new_text: '' })
      ).message
    ).toContain('occurs 4 times')
    expect(markdown()).toBe('A cat and a cat.\n')
  })

  it('splits a block into two blocks', async () => {
    const { call, markdown, refs, reads } = await setup('One. Two.\n\nEnd')
    const result = await call('edit_block', {
      block: 'b1',
      old_text: 'One. ',
      new_text: 'One.\n\n',
    })
    expect(content(result)).toBe(
      'Edited block b1.\nThe new Markdown makes 2 blocks: b1 and b3.'
    )
    expect(markdown()).toBe('One.\n\nTwo.\n\nEnd\n')
    expect(refs()).toEqual(['b1@1', 'b3@0', 'b2@0'])
    expect(reads()).toEqual({ b1: '1 part', b3: '0 part' })
  })

  it('deletes a block that becomes empty', async () => {
    const { call, markdown, refs } = await setup('Keep\n\nRemove')
    const result = await call('edit_block', {
      block: 'b2',
      old_text: 'Remove',
      new_text: '',
    })
    expect(content(result)).toBe(
      'Edited block b2.\nThe Markdown of the block is now empty, so the block is deleted. The ref b2 is no longer valid.'
    )
    expect(markdown()).toBe('Keep\n')
    expect(refs()).toEqual(['b1@0'])
  })

  it('keeps one empty block when the only block becomes empty', async () => {
    const { view, call, refs } = await setup('Only')
    const result = await call('edit_block', {
      block: 'b1',
      old_text: 'Only',
      new_text: '',
    })
    expect(content(result)).toBe(
      'Edited block b1.\nThe Markdown of the block is now empty. A document needs at least one block, so the document now has one empty block: b1.'
    )
    expect(view.state.doc.childCount).toBe(1)
    expect(view.state.doc.child(0).type.name).toBe('paragraph')
    expect(refs()).toEqual(['b1@1'])
  })

  it('shows the stored form when the editor writes it in another way', async () => {
    const { call } = await setup('Text')
    const result = await call('edit_block', {
      block: 'b1',
      old_text: 'Text',
      new_text: 'Title\n===\n\nLine  \nbreak',
    })
    expect(content(result)).toBe(
      [
        'Edited block b1.',
        'The new Markdown makes 2 blocks: b1 and b2.',
        'The editor stores this Markdown in a different form. The stored Markdown of the new blocks follows. Use it for old_text in the next edit_block call.',
        '',
        '[b1]',
        '# Title',
        '',
        '[b2]',
        'Line\\',
        'break',
      ].join('\n')
    )
  })

  it('says when the block does not change', async () => {
    const { call, refs } = await setup('Same')
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'Same',
          new_text: 'Same',
        })
      )
    ).toBe(
      'Block b1 did not change: the new Markdown gives the same content as before.'
    )
    expect(refs()).toEqual(['b1@0'])
  })

  it('returns errors for a bad input', async () => {
    const { call } = await setup('Text', { maxWriteChars: 10 })
    expect(
      failure(await call('edit_block', { block: 'b1', old_text: 'Text' }))
        .message
    ).toBe(
      'Invalid input for edit_block: The input must have the property "new_text".'
    )
    expect(
      failure(
        await call('edit_block', { block: 'b1', old_text: '', new_text: 'x' })
      ).message
    ).toBe(
      'Invalid input for edit_block: "old_text" must have at least 1 character.'
    )
    expect(
      failure(
        await call('edit_block', {
          block: 'b1',
          old_text: 'Text',
          new_text: 'x'.repeat(11),
        })
      )
    ).toEqual({
      code: 'invalid_input',
      message:
        'Invalid input for edit_block: "new_text" has 11 characters, more than the limit of 10. Split the change into several smaller calls.',
    })
    expect(
      failure(
        await call('edit_block', { block: 'b9', old_text: 'a', new_text: 'b' })
      ).code
    ).toBe('unknown_block')
  })
})

describe('replace_blocks', () => {
  it('returns stale for a block without a full read, then runs on the next call', async () => {
    const { call, markdown, reads } = await setup('# Title\n\nOld text\n\nEnd')
    const input = { from: 'b2', markdown: 'New text' }
    const error = failure(await call('replace_blocks', input))
    expect(error).toEqual({
      code: 'stale',
      message: [
        'replace_blocks did not run, and the document did not change. You did not read block b2 in full at its current content. It changed after your last read, or you did not read it before, or you read only a part.',
        'The current Markdown of this block follows. Make sure that your change is still correct for this content, then call replace_blocks again.',
        '',
        '[b2]',
        'Old text',
      ].join('\n'),
    })
    expect(markdown()).toBe('# Title\n\nOld text\n\nEnd\n')
    expect(reads()).toEqual({ b2: '0 full' })

    expect(content(await call('replace_blocks', input))).toBe(
      'Replaced block b2 with 1 block: b2.'
    )
    expect(markdown()).toBe('# Title\n\nNew text\n\nEnd\n')
    expect(reads()).toEqual({ b2: '1 full' })
  })

  it('shows only the blocks of the range that are stale', async () => {
    const { call } = await setup('A\n\nB\n\nC')
    await call('read_document', { from: 'b2', to: 'b2' })
    const message = failure(
      await call('replace_blocks', { from: 'b1', to: 'b3', markdown: 'X' })
    ).message
    expect(message.split('\n')[0]).toContain('the blocks b1 and b3')
    expect(message.split('\n\n').slice(1)).toEqual(['[b1]\nA', '[b3]\nC'])
  })

  it('counts a partial read as stale', async () => {
    const { call, reads } = await setup(`Apple ${'p'.repeat(100)}`)
    await call('search_document', { query: 'apple' })
    expect(reads()).toEqual({ b1: '0 part' })
    expect(
      failure(await call('replace_blocks', { from: 'b1', markdown: 'X' })).code
    ).toBe('stale')
  })

  it('replaces a range with more or fewer blocks', async () => {
    const { call, markdown, refs, readAll } = await setup('A\n\nB\n\nC\n\nD')
    await readAll()
    expect(
      content(
        await call('replace_blocks', {
          from: 'b2',
          to: 'b3',
          markdown: 'X\n\nY\n\nZ',
        })
      )
    ).toBe('Replaced blocks b2 to b3 with 3 blocks: b2, b3 and b5.')
    expect(refs()).toEqual(['b1@0', 'b2@1', 'b3@1', 'b5@0', 'b4@0'])

    expect(
      content(
        await call('replace_blocks', { from: 'b2', to: 'b5', markdown: 'Q' })
      )
    ).toBe(
      'Replaced blocks b2 to b5 with 1 block: b2.\nThe refs b3 and b5 are no longer valid.'
    )
    expect(markdown()).toBe('A\n\nQ\n\nD\n')
  })

  it('returns errors for a bad input', async () => {
    const { call, readAll } = await setup('A\n\nB', { maxWriteChars: 20 })
    await readAll()
    const message = async (input: unknown) =>
      failure(await call('replace_blocks', input)).message
    expect(await message({ from: 'b1', markdown: '' })).toBe(
      'Invalid input for replace_blocks: "markdown" has no content. To delete blocks, call delete_blocks.'
    )
    expect(await message({ from: 'b1', markdown: ' \n\n ' })).toBe(
      'Invalid input for replace_blocks: "markdown" has no content. To delete blocks, call delete_blocks.'
    )
    expect(await message({ from: 'b1', markdown: '[b1]\nNew' })).toBe(
      'Invalid input for replace_blocks: "markdown" has the marker line [b1]. Markers are not part of the document. Remove the marker lines, then call replace_blocks again.'
    )
    expect(await message({ from: 'b2', to: 'b1', markdown: 'X' })).toBe(
      'Invalid input for replace_blocks: "from" (b2) comes after "to" (b1) in the document. Swap the two refs.'
    )
    expect(await message({ from: 'b1', markdown: 'x'.repeat(21) })).toBe(
      'Invalid input for replace_blocks: "markdown" has 21 characters, more than the limit of 20. Split the change into several smaller calls.'
    )
    expect(failure(await call('replace_blocks', { markdown: 'X' })).code).toBe(
      'invalid_input'
    )
    expect(
      failure(await call('replace_blocks', { from: 'b7', markdown: 'X' })).code
    ).toBe('unknown_block')
  })

  it('replaces a block that is larger than the read limit after reads with offset', async () => {
    const long = 'x'.repeat(150)
    const { call, reads } = await setup(long, { maxReadChars: 100 })
    const error = failure(
      await call('replace_blocks', { from: 'b1', markdown: 'Short' })
    )
    expect(error.code).toBe('stale')
    expect(error.message.split('\n')[2]).toBe(
      'Block b1 does not fit in the limit of 100 characters. The result shows the characters 0 to 95 of its 150 characters of Markdown. To read the rest, call read_document with {"from": "b1", "offset": 95}. Then call replace_blocks again.'
    )
    expect(reads()).toEqual({ b1: '0 part' })
    await call('read_document', { from: 'b1', offset: 95 })
    expect(reads()).toEqual({ b1: '0 full' })
    expect(
      content(await call('replace_blocks', { from: 'b1', markdown: 'Short' }))
    ).toBe('Replaced block b1 with 1 block: b1.')
  })
})

describe('insert_blocks', () => {
  it('inserts blocks after a block with new refs', async () => {
    const { call, markdown, refs, reads } = await setup('A\n\nB')
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'X\n\nY' }))
    ).toBe('Inserted 2 blocks after block b1: b3 and b4.')
    expect(markdown()).toBe('A\n\nX\n\nY\n\nB\n')
    expect(refs()).toEqual(['b1@0', 'b3@0', 'b4@0', 'b2@0'])
    expect(reads()).toEqual({ b3: '0 full', b4: '0 full' })
  })

  it('inserts blocks at the start and after the last block', async () => {
    const { call, markdown } = await setup('A')
    expect(
      content(await call('insert_blocks', { after: 'start', markdown: '# T' }))
    ).toBe('Inserted 1 block at the start of the document: b2.')
    expect(
      content(await call('insert_blocks', { after: '[b1]', markdown: 'Z' }))
    ).toBe('Inserted 1 block after block b1: b3.')
    expect(markdown()).toBe('# T\n\nA\n\nZ\n')
  })

  it('returns errors for a bad input', async () => {
    const { call } = await setup('A')
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: '\n' }))
        .message
    ).toBe(
      'Invalid input for insert_blocks: "markdown" has no content. Give the Markdown of at least one block.'
    )
    expect(
      failure(await call('insert_blocks', { after: 'end', markdown: 'X' }))
        .message
    ).toBe(
      'Invalid input for insert_blocks: "after" must be a block ref such as "b7". Got "end".'
    )
    expect(
      failure(await call('insert_blocks', { after: 'b4', markdown: 'X' })).code
    ).toBe('unknown_block')
  })
})

describe('delete_blocks', () => {
  it('returns stale without a full read, then deletes the range', async () => {
    const { call, markdown, refs } = await setup('A\n\nB\n\nC\n\nD')
    expect(
      failure(await call('delete_blocks', { from: 'b2', to: 'b3' })).code
    ).toBe('stale')
    expect(content(await call('delete_blocks', { from: 'b2', to: 'b3' }))).toBe(
      'Deleted blocks b2 to b3 (2 blocks).\nThe refs b2 and b3 are no longer valid.'
    )
    expect(markdown()).toBe('A\n\nD\n')
    expect(refs()).toEqual(['b1@0', 'b4@0'])
  })

  it('deletes one block by default', async () => {
    const { call, readAll, markdown } = await setup('A\n\nB')
    await readAll()
    expect(content(await call('delete_blocks', { from: 'b1' }))).toBe(
      'Deleted block b1.\nThe ref b1 is no longer valid.'
    )
    expect(markdown()).toBe('B\n')
  })

  it('keeps one empty block when all blocks are deleted', async () => {
    const { view, call, readAll, refs } = await setup('# A\n\nB\n\n- C')
    await readAll()
    expect(content(await call('delete_blocks', { from: 'b1', to: 'b3' }))).toBe(
      'Deleted blocks b1 to b3 (3 blocks).\nThe refs b2 and b3 are no longer valid.\nA document must have one block, so the document now has one empty block: b1.'
    )
    expect(view.state.doc.toJSON()).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    })
    expect(refs()).toEqual(['b1@1'])

    await readAll()
    expect(content(await call('delete_blocks', { from: 'b1' }))).toBe(
      'The document did not change: block b1 is the only block of the document, and it is already empty.'
    )
  })
})

describe('parse_failed', () => {
  it('returns parse_failed when the parser throws or returns nothing', async () => {
    const { editor, call } = await setup('A')
    editor.ctx.set(parserCtx, () => {
      throw new Error('Bad syntax')
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
    ).toEqual({
      code: 'parse_failed',
      message:
        'insert_blocks could not use the Markdown: the parser failed with the error "Bad syntax". The document did not change. Check the Markdown, then call insert_blocks again.',
    })
    editor.ctx.set(parserCtx, (() => null) as never)
    expect(
      failure(await call('replace_blocks', { from: 'b1', markdown: 'X' }))
        .message
    ).toBe(
      'replace_blocks could not use the Markdown: the parser did not return a document. The document did not change. Check the Markdown, then call replace_blocks again.'
    )
  })

  it('returns parse_failed for content that is not valid at the place', async () => {
    const { editor, view, call, markdown } = await setup('A')
    const { schema } = view.state
    // A parser that gives `node`, then the paragraph with the token.
    const parseTo = (node: Node) => (markdown: string) =>
      schema.topNodeType.create(null, [
        node,
        schema.nodes.paragraph!.create(
          null,
          schema.text(markdown.match(/milkdownagentend\d+/)![0])
        ),
      ])
    // Text cannot be a top-level block.
    editor.ctx.set(parserCtx, parseTo(schema.text('X')))
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
    ).toEqual({
      code: 'parse_failed',
      message:
        'The Markdown gives content that cannot be at this place in the document. The document did not change. Write other Markdown, or call insert_blocks for another place.',
    })
    // A node with bad content.
    editor.ctx.set(parserCtx, parseTo(schema.nodes.bullet_list!.create()))
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
        .message
    ).toMatch(
      /^insert_blocks could not use the Markdown: the parsed content is not valid in this editor \(.+\)\. The document did not change\./
    )
    expect(markdown()).toBe('A\n')
  })
})

describe('a locked editor', () => {
  it('returns editor_locked while a diff review is active', async () => {
    const { editor, call, markdown, refs } = await setup('A\n\nB', {}, diff)
    editor.action(callCommand(startDiffReviewCmd.key, 'A\n\nC'))
    expect(
      failure(
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'Z' })
      )
    ).toEqual({
      code: 'editor_locked',
      message:
        'The editor did not accept the change of edit_block, so the document did not change. The editor is locked now, for example while the user reviews other changes or while text streams into it. Do not try again now. Stop changing the document, and tell the user that the editor is locked.',
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' })).code
    ).toBe('editor_locked')
    expect(markdown()).toBe('A\n\nB\n')
    expect(refs()).toEqual(['b1@0', 'b2@0'])
  })
})

describe('a read-only editor', () => {
  const writes = [
    ['edit_block', { block: 'b1', old_text: 'A', new_text: 'Z' }],
    ['replace_blocks', { from: 'b1', markdown: 'Z' }],
    ['insert_blocks', { after: 'b1', markdown: 'Z' }],
    ['delete_blocks', { from: 'b2' }],
  ] as const

  it.each(writes)(
    '%s returns editor_locked and does not change the document',
    async (tool, input) => {
      const beginWrite = vi.fn()
      const endWrite = vi.fn()
      const { view, call, readAll, markdown, refs } = await setup('A\n\nB', {
        history: { beginWrite, endWrite },
      })
      await readAll()
      view.setProps({ editable: () => false })
      expect(failure(await call(tool, input))).toEqual({
        code: 'editor_locked',
        message: `The editor is read-only now, so ${tool} did not change the document. Do not try again now. Stop changing the document, and tell the user that the editor is read-only.`,
      })
      expect(markdown()).toBe('A\n\nB\n')
      expect(refs()).toEqual(['b1@0', 'b2@0'])
      expect(beginWrite).not.toHaveBeenCalled()
      expect(endWrite).not.toHaveBeenCalled()

      // The next write after the switch back works.
      view.setProps({ editable: () => true })
      expect((await call(tool, input)).ok).toBe(true)
      expect(markdown()).not.toBe('A\n\nB\n')
      expect(beginWrite).toHaveBeenCalledTimes(1)
      expect(endWrite).toHaveBeenCalledTimes(1)
    }
  )

  // These writes give the content that the document has, so they make
  // no transaction. The model must get the instruction to stop all the same.
  const same = [
    ['edit_block', 'A', { block: 'b1', old_text: 'A', new_text: 'A' }],
    ['replace_blocks', 'A', { from: 'b1', markdown: 'A' }],
    ['delete_blocks', '', { from: 'b1' }],
  ] as const

  it.each(same)(
    '%s returns editor_locked for a write with no change',
    async (tool, source, input) => {
      const { view, call, readAll } = await setup(source)
      await readAll()
      expect((await call(tool, input)).ok).toBe(true)
      view.setProps({ editable: () => false })
      expect(failure(await call(tool, input))).toEqual({
        code: 'editor_locked',
        message: `The editor is read-only now, so ${tool} did not change the document. Do not try again now. Stop changing the document, and tell the user that the editor is read-only.`,
      })
    }
  )

  it('keeps the read tools', async () => {
    const { view, call } = await setup('A\n\nB')
    view.setProps({ editable: () => false })
    expect(content(await call('read_document', {}))).toContain('[b1]\nA')
    expect((await call('get_outline', {})).ok).toBe(true)
    expect((await call('search_document', { query: 'B' })).ok).toBe(true)
    expect((await call('get_selection', {})).ok).toBe(true)
  })

  it('checks editable at the time of the write, after canUse', async () => {
    let allow: (value: boolean) => void = () => {}
    const { view, call, markdown } = await setup('A', {
      canUse: (tool) =>
        tool.readOnly || new Promise<boolean>((resolve) => (allow = resolve)),
    })
    const pending = call('insert_blocks', { after: 'b1', markdown: 'X' })
    await Promise.resolve()
    view.setProps({ editable: () => false })
    allow(true)
    expect(failure(await pending).code).toBe('editor_locked')
    expect(markdown()).toBe('A\n')
  })
})

describe('canUse on a write tool', () => {
  it('returns denied and does not change the document', async () => {
    const { call, markdown } = await setup('A', {
      canUse: (tool) => tool.readOnly,
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' })).code
    ).toBe('denied')
    expect((await call('read_document', {})).ok).toBe(true)
    expect(markdown()).toBe('A\n')
  })
})

describe('changes of other people', () => {
  it('does not block a write when another block changed after the read', async () => {
    const { view, call, readAll, markdown } = await setup('A\n\nB')
    await readAll()
    typeIn(view, 'b1', 'user ')
    expect(
      content(await call('replace_blocks', { from: 'b2', markdown: 'Agent' }))
    ).toBe('Replaced block b2 with 1 block: b2.')
    expect(markdown()).toBe('user A\n\nAgent\n')
  })

  it('returns stale once when the target block changed after the read', async () => {
    const { view, call, readAll, markdown } = await setup('A\n\nB')
    await readAll()
    typeIn(view, 'b2', 'user ')
    const error = failure(
      await call('replace_blocks', { from: 'b2', markdown: 'Agent' })
    )
    expect(error.code).toBe('stale')
    expect(error.message.split('\n\n')[1]).toBe('[b2]\nuser B')
    expect(
      content(await call('replace_blocks', { from: 'b2', markdown: 'Agent' }))
    ).toBe('Replaced block b2 with 1 block: b2.')
    expect(markdown()).toBe('A\n\nAgent\n')
  })

  it('keeps the refs and the reads after a full replace with the same nodes', async () => {
    const { view, call, readAll, refs } = await setup('A\n\nB\n\nC')
    await readAll()
    // The shape of a remote change of y-prosemirror: one replace of the
    // full document that keeps the unchanged node objects.
    const { doc } = view.state
    const nodes = [doc.child(0), view.state.schema.text('B2'), doc.child(2)]
    const changed = view.state.schema.nodes.paragraph!.create(null, nodes[1])
    view.dispatch(
      view.state.tr.replaceWith(0, doc.content.size, [
        nodes[0]!,
        changed,
        nodes[2]!,
      ])
    )
    expect(refs()).toEqual(['b1@0', 'b2@1', 'b3@0'])
    expect(
      content(await call('replace_blocks', { from: 'b3', markdown: 'C2' }))
    ).toBe('Replaced block b3 with 1 block: b3.')
    expect(failure(await call('delete_blocks', { from: 'b2' })).code).toBe(
      'stale'
    )
  })

  it('checks the refs and the revs after canUse', async () => {
    let change = () => {}
    const { view, call, readAll, markdown } = await setup('A\n\nB', {
      canUse: async () => {
        change()
        return true
      },
    })
    await readAll()
    change = () => typeIn(view, 'b2', 'user ')
    expect(
      failure(await call('replace_blocks', { from: 'b2', markdown: 'X' })).code
    ).toBe('stale')

    change = () => {
      const block = resolveBlockRef(view.state, 'b1')!
      view.dispatch(
        view.state.tr.delete(block.pos, block.pos + block.node.nodeSize)
      )
    }
    expect(
      failure(
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'Z' })
      ).code
    ).toBe('unknown_block')
    expect(markdown()).toBe('user B\n')
  })
})

describe('lists next to lists', () => {
  async function setupLists(value: string) {
    const test = await setup(value)
    const { editor, view } = test
    // Save and load the document as a host does: serialize the full
    // document, then parse it again.
    const reload = () =>
      editor.ctx
        .get(parserCtx)(editor.ctx.get(serializerCtx)(view.state.doc))
        .children.map((node) => node.type.name)
    const types = () => view.state.doc.children.map((node) => node.type.name)
    // The body of a read without the marker lines, as a model copies it.
    const copy = async () =>
      content(await test.readAll())
        .split('\n\n')
        .slice(1)
        .map((part) => part.replace(/^\[b\d+\]\n?/, ''))
        .join('\n\n')
    return { ...test, reload, types, copy }
  }

  it('writes a list after a list with the marker of the full document', async () => {
    const { view, call, reload, types } = await setupLists('- a')
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: '- b' }))
    ).toBe(
      [
        'Inserted 1 block after block b1: b2.',
        'The editor stores this Markdown in a different form. The stored Markdown of the new blocks follows. Use it for old_text in the next edit_block call.',
        '',
        '[b2]',
        '* b',
      ].join('\n')
    )
    // The node keeps the marker of the input. Only the markdown differs.
    expect(view.state.doc.child(1).attrs.marker).toBe('-')
    expect(types()).toEqual(['bullet_list', 'bullet_list'])
    expect(reload()).toEqual(types())
  })

  it('keeps two lists when the agent writes back what it read', async () => {
    const { call, copy, reload, types, markdown, refs } =
      await setupLists('- a')
    await call('insert_blocks', { after: 'b1', markdown: '- b' })
    expect(await copy()).toBe('- a\n\n* b')
    expect(
      content(
        await call('replace_blocks', {
          from: 'b1',
          to: 'b2',
          markdown: await copy(),
        })
      )
    ).toBe('Replaced blocks b1 to b2 with 2 blocks: b1 and b2.')
    // Only the marker attr of b2 changed, so the revs stay.
    expect(refs()).toEqual(['b1@0', 'b2@0'])
    expect(types()).toEqual(['bullet_list', 'bullet_list'])
    expect(
      content(
        await call('replace_blocks', {
          from: 'b1',
          to: 'b2',
          markdown: '- a\n\n* c',
        })
      )
    ).toBe('Replaced blocks b1 to b2 with 2 blocks: b1 and b2.')
    expect(types()).toEqual(['bullet_list', 'bullet_list'])
    expect(reload()).toEqual(types())
    expect(markdown()).toBe('- a\n\n* c\n')
  })

  it('keeps two ordered lists apart', async () => {
    const { call, copy, reload, types } = await setupLists('1. a\n2. b')
    const result = content(
      await call('insert_blocks', { after: 'b1', markdown: '1. c' })
    )
    expect(result.split('\n\n')[1]).toBe('[b2]\n1) c')
    expect(await copy()).toBe('1. a\n2. b\n\n1) c')
    expect(types()).toEqual(['ordered_list', 'ordered_list'])
    expect(reload()).toEqual(types())
  })

  it('keeps a list apart that an edit makes next to a list', async () => {
    const { call, reload, types } = await setupLists('- a\n\nText')
    const result = content(
      await call('edit_block', {
        block: 'b2',
        old_text: 'Text',
        new_text: '- b',
      })
    )
    expect(result.split('\n\n')[1]).toBe('[b2]\n* b')
    expect(types()).toEqual(['bullet_list', 'bullet_list'])
    expect(reload()).toEqual(types())
    // The agent can edit the list with the markdown that it got.
    expect(
      content(
        await call('edit_block', {
          block: 'b2',
          old_text: '* b',
          new_text: '* c',
        })
      )
    ).toBe('Edited block b2.')
  })

  it('makes one list of two lists with the same marker in one markdown', async () => {
    // This is how Markdown works, not a choice of the tool. The tool
    // descriptions tell the model to use another marker.
    const { call, types } = await setupLists('Text')
    await call('insert_blocks', { after: 'b1', markdown: '- a\n\n- b' })
    expect(types()).toEqual(['paragraph', 'bullet_list'])
  })
})

describe('undo history', () => {
  it('makes each write one undo step', async () => {
    const { view, call, markdown } = await setup('A', {}, history)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'AB' })
    await call('edit_block', { block: 'b1', old_text: 'AB', new_text: 'ABC' })
    await call('insert_blocks', { after: 'b1', markdown: 'D' })
    expect(markdown()).toBe('ABC\n\nD\n')
    expect(undoDepth(view.state)).toBe(3)
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('ABC\n')
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('AB\n')
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('A\n')
  })

  it('ends the undo step of a write when a plugin view throws after the change', async () => {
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
    const { view, call, markdown } = await setup('A', {}, [
      ...history,
      throwing,
    ])
    fail = true
    expect(
      content(
        await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'AB' })
      ).split('\n')[0]
    ).toContain('edit_block changed the document.')
    view.dispatch(view.state.tr.insertText('C', 3))
    expect(markdown()).toBe('ABC\n')
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('AB\n')
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('A\n')
  })

  it('leaves the undo steps of the user as they are after a refused write', async () => {
    // The user types "ab". The agent writes during a diff review, which
    // refuses the write. The user ends the review and types "c" at once.
    const run = async (write: boolean) => {
      const { editor, view, call, markdown } = await setup('A\n\nB', {}, [
        ...history,
        ...diff,
      ])
      view.dispatch(view.state.tr.insertText('a', 2))
      view.dispatch(view.state.tr.insertText('b', 3))
      editor.action(callCommand(startDiffReviewCmd.key, 'Aab\n\nB\n\nC'))
      if (write)
        expect(
          failure(
            await call('edit_block', {
              block: 'b1',
              old_text: 'A',
              new_text: 'Z',
            })
          ).code
        ).toBe('editor_locked')
      editor.action(callCommand(clearDiffReviewCmd.key))
      view.dispatch(view.state.tr.insertText('c', 4))
      const steps = [markdown()]
      while (undo(view.state, view.dispatch)) steps.push(markdown())
      return { steps, depth: undoDepth(view.state) }
    }
    const without = await run(false)
    expect(without.steps[0]).toBe('Aabc\n\nB\n')
    expect(await run(true)).toEqual(without)
  })

  it('keeps a change of the user right after a write in its own step', async () => {
    const { view, call, markdown } = await setup('A', {}, history)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'AB' })
    view.dispatch(view.state.tr.insertText('C', 3))
    expect(markdown()).toBe('ABC\n')
    expect(undoDepth(view.state)).toBe(2)
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('AB\n')
  })

  it('calls the adapter as a method, and names the origin of the write', async () => {
    class Adapter {
      calls: unknown[] = []
      beginWrite(tr: Transaction) {
        this.calls.push(tr.getMeta(transactionOriginMeta))
      }
      endWrite() {
        this.calls.push('end')
      }
    }
    const adapter = new Adapter()
    const { call, markdown } = await setup('A', { history: adapter }, history)
    await call('edit_block', { block: 'b1', old_text: 'A', new_text: 'AB' })
    expect(markdown()).toBe('AB\n')
    expect(adapter.calls).toEqual(['agent', 'end'])
  })

  it('does not end the undo group of other code for a refused write', async () => {
    const { editor, view, call } = await setup('A', {}, [
      ...history,
      $prose(
        () =>
          new Plugin({
            filterTransaction: (tr) => !tr.docChanged || !!tr.getMeta('own'),
          })
      ),
    ])
    const now = vi.spyOn(Date, 'now')
    const group = editor.ctx.get(editorHistoryCtx)!.startGroup()
    for (const time of [1000, 2000, 3000]) {
      now.mockReturnValue(time)
      view.dispatch(
        group.add(view.state.tr.insertText('x', 1).setMeta('own', true))
      )
      expect(
        failure(await call('insert_blocks', { after: 'b1', markdown: 'B' }))
          .code
      ).toBe('editor_locked')
    }
    expect(undoDepth(view.state)).toBe(1)
  })

  it('uses the adapter of the config in place of the history of the editor', async () => {
    const { view, call, markdown } = await setup('A', { history: {} }, history)
    view.dispatch(view.state.tr.insertText('B', 2))
    await call('edit_block', { block: 'b1', old_text: 'AB', new_text: 'ABC' })
    expect(undoDepth(view.state)).toBe(1)
    undo(view.state, view.dispatch)
    expect(markdown()).toBe('A\n')
  })
})

describe('markdown in the context of the document', () => {
  const footnote = 'See[^1] here.\n\n[^1]: The note.'

  it('keeps a footnote reference when edit_block changes its block', async () => {
    const { view, call, markdown } = await setup(footnote)
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'here',
          new_text: 'there',
        })
      )
    ).toBe('Edited block b1.')
    expect(markdown()).toBe('See[^1] there.\n\n[^1]: The note.\n')
    expect(view.state.doc.child(0).child(1).type.name).toBe(
      'footnote_reference'
    )
  })

  it('writes a reference to a definition in another block', async () => {
    const { view, call, readAll } = await setup(footnote)
    await call('insert_blocks', { after: 'b1', markdown: 'B[^1].' })
    expect(view.state.doc.child(1).child(1).type.name).toBe(
      'footnote_reference'
    )
    await readAll()
    await call('replace_blocks', { from: 'b3', markdown: 'C[^1].' })
    expect(view.state.doc.child(1).child(1).type.name).toBe(
      'footnote_reference'
    )
  })

  it('does not use a definition in the blocks that the call replaces', async () => {
    const { view, call, readAll } = await setup(footnote)
    await readAll()
    await call('replace_blocks', { from: 'b2', markdown: 'Also[^1].' })
    expect(view.state.doc.child(1).toJSON()).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Also[^1].' }],
    })
  })

  const notClosed = (tool: string) =>
    `${tool} could not use the Markdown: a block of the Markdown is not closed, for example a code fence without its closing fence, or an HTML block such as <pre> or <!-- without its end. A closing fence needs the same indent as its opening fence, and no text after it. The document did not change. Close the block, then call ${tool} again.`

  it.each([
    ['a code fence', '```js\ncode'],
    ['an HTML block', '<pre>\ncode'],
    ['an HTML comment', '<!-- note'],
    // The closing fence is not in the list item, so it opens a new fence.
    ['a code fence in a list item', '- item\n  ```js\n  code\n```'],
  ])('returns parse_failed when %s is not closed', async (_, unclosed) => {
    const { call, readAll, markdown } = await setup(footnote)
    await readAll()
    const message = notClosed
    const text = `B[^1].\n\n${unclosed}`
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: text }))
    ).toEqual({ code: 'parse_failed', message: message('insert_blocks') })
    expect(
      failure(await call('replace_blocks', { from: 'b1', markdown: text }))
    ).toEqual({ code: 'parse_failed', message: message('replace_blocks') })
    expect(
      failure(
        await call('edit_block', {
          block: 'b1',
          old_text: 'here.',
          new_text: `here.\n\n${unclosed}`,
        })
      )
    ).toEqual({ code: 'parse_failed', message: message('edit_block') })
    expect(markdown()).toBe(`${footnote}\n`)
  })

  it.each([
    ['a closed code fence', '```js\ncode\n```', 'code_block'],
    // The HTML is an inline node in a paragraph.
    [
      'an HTML block that ends at a blank line',
      '<div>\nhtml\n</div>',
      'paragraph',
    ],
    ['a list', '- one\n- two', 'bullet_list'],
    ['a table', '| a | b |\n| - | - |\n| 1 | 2 |', 'table'],
    ['a hard break', 'line\\\nbreak\\', 'paragraph'],
  ])(
    'parses markdown that ends with %s in the context',
    async (_, end, type) => {
      const { view, call } = await setup(footnote)
      await call('insert_blocks', {
        after: 'b1',
        markdown: `B[^1].\n\n${end}`,
      })
      const { doc } = view.state
      expect(doc.child(1).child(1).type.name).toBe('footnote_reference')
      expect(doc.child(2).type.name).toBe(type)
      expect(doc.childCount).toBe(4)
    }
  )

  it('returns the parser error when the parse in the context throws', async () => {
    const { editor, call } = await setup('A')
    const parse = editor.ctx.get(parserCtx)
    // The parser throws only for the markdown with the context.
    editor.ctx.set(parserCtx, (markdown: string) => {
      if (markdown.includes('milkdownagentend')) throw new Error('Bad context')
      return parse(markdown)
    })
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
    ).toEqual({
      code: 'parse_failed',
      message:
        'insert_blocks could not use the Markdown: the parser failed with the error "Bad context". The document did not change. Check the Markdown, then call insert_blocks again.',
    })
  })

  describe('text that decodes to the token', () => {
    const text = 'Before\n\nmilkdownagentend&#48;\n\nAfter'
    const texts = (view: EditorView) =>
      view.state.doc.children.map((node) => node.textContent)

    it('keeps all content with edit_block', async () => {
      const { view, call } = await setup('Text\n\nEnd')
      expect(
        content(
          await call('edit_block', {
            block: 'b1',
            old_text: 'Text',
            new_text: text,
          })
        ).split('\n')[1]
      ).toBe('The new Markdown makes 3 blocks: b1, b3 and b4.')
      expect(texts(view)).toEqual([
        'Before',
        'milkdownagentend0',
        'After',
        'End',
      ])
    })

    it('keeps all content with replace_blocks', async () => {
      const { view, call, readAll } = await setup('Text\n\nEnd')
      await readAll()
      expect(
        content(
          await call('replace_blocks', { from: 'b1', markdown: text })
        ).split('\n')[0]
      ).toBe('Replaced block b1 with 3 blocks: b1, b3 and b4.')
      expect(texts(view)).toEqual([
        'Before',
        'milkdownagentend0',
        'After',
        'End',
      ])
    })

    it('keeps all content with insert_blocks', async () => {
      const { view, call } = await setup('Text\n\nEnd')
      expect(
        content(
          await call('insert_blocks', { after: 'b1', markdown: text })
        ).split('\n')[0]
      ).toBe('Inserted 3 blocks after block b1: b3, b4 and b5.')
      expect(texts(view)).toEqual([
        'Text',
        'Before',
        'milkdownagentend0',
        'After',
        'End',
      ])
    })

    it('keeps all content when a block of the document has such text', async () => {
      const { view, call } = await setup('milkdownagentend\\&#48;\n\nEnd')
      await call('insert_blocks', { after: 'start', markdown: text })
      expect(texts(view)).toEqual([
        'Before',
        'milkdownagentend0',
        'After',
        'milkdownagentend&#48;',
        'End',
      ])
    })

    // A decoy before a block that is not closed. The block takes in the
    // real separator, so only the decoy is a paragraph with the token.
    it.each([
      ['a paragraph', '```js\nlost code', 'milkdownagentend&#48;'],
      ['a heading', '```js\nlost code', '# milkdownagentend&#48;'],
      ['a paragraph', '<!-- lost', 'milkdownagentend&#48;'],
    ])(
      'returns parse_failed for a decoy in %s before %j',
      async (_, unclosed, decoy) => {
        const { call, readAll, markdown } = await setup('Keep me.\n\nEnd')
        await readAll()
        expect(
          failure(
            await call('insert_blocks', {
              after: 'b1',
              markdown: `Intro\n\n${decoy}\n\n${unclosed}`,
            })
          )
        ).toEqual({ code: 'parse_failed', message: notClosed('insert_blocks') })
        expect(
          failure(
            await call('edit_block', {
              block: 'b1',
              old_text: 'Keep me.',
              new_text: `${decoy}\n\n${unclosed}`,
            })
          )
        ).toEqual({ code: 'parse_failed', message: notClosed('edit_block') })
        expect(
          failure(
            await call('replace_blocks', {
              from: 'b1',
              markdown: `Head\n\n${decoy}\n\n${unclosed}`,
            })
          )
        ).toEqual({
          code: 'parse_failed',
          message: notClosed('replace_blocks'),
        })
        expect(markdown()).toBe('Keep me.\n\nEnd\n')
      }
    )

    it('returns parse_failed when a fence of the document closes a block that is not closed', async () => {
      // The fence of the input ends at the first fence of the code block
      // of the document. Then the text of this code block is a paragraph
      // with the token, and the blocks after it are in the input.
      const { view, call, markdown } = await setup(
        'A\n\n```\nmilkdownagentend&#48;\n```\n\nEnd'
      )
      expect(view.state.doc.child(1).type.name).toBe('code_block')
      expect(
        failure(
          await call('insert_blocks', { after: 'b1', markdown: '```js\ncode' })
        )
      ).toEqual({ code: 'parse_failed', message: notClosed('insert_blocks') })
      expect(markdown()).toBe('A\n\n```\nmilkdownagentend&#48;\n```\n\nEnd\n')
    })

    it('returns parse_failed when each token is ambiguous', async () => {
      const { call, markdown } = await setup('A')
      const many = Array.from(
        { length: 10 },
        (_, n) => `milkdownagentend&#${48 + n};`
      ).join('\n\n')
      expect(
        failure(await call('insert_blocks', { after: 'b1', markdown: many }))
      ).toEqual({
        code: 'parse_failed',
        message:
          'insert_blocks could not use the Markdown: the Markdown has text that starts with "milkdownagentend". The tool uses such text for an internal step. The document did not change. Write this text in a different form, for example as inline code, then call insert_blocks again.',
      })
      expect(markdown()).toBe('A\n')
    })
  })

  it('takes a token that is not in the document', async () => {
    const { call, markdown } = await setup('milkdownagentend0')
    await call('insert_blocks', {
      after: 'b1',
      markdown: 'milkdownagentend1',
    })
    expect(markdown()).toBe('milkdownagentend0\n\nmilkdownagentend1\n')
  })

  it('deletes a block when its new markdown gives no block', async () => {
    const { call, markdown } = await setup('Hello\n\nEnd')
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'Hello',
          new_text: '[r]: http://x',
        })
      )
    ).toBe(
      'Edited block b1.\nThe Markdown of the block is now empty, so the block is deleted. The ref b1 is no longer valid.'
    )
    expect(markdown()).toBe('End\n')
  })

  it('says when the markdown gives only an empty block', async () => {
    const { call } = await setup('A')
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: '<br />' }))
    ).toBe(
      'Inserted 1 block after block b1: b2.\nThe Markdown gives no content, so the new block is empty.'
    )
  })

  it('edits an empty paragraph through its markdown', async () => {
    const { view, call, markdown } = await setup('A\n\n<br />\n\nB')
    expect(view.state.doc.child(1).content.size).toBe(0)
    expect(
      content(
        await call('edit_block', {
          block: 'b2',
          old_text: '<br />',
          new_text: 'Text',
        })
      )
    ).toBe('Edited block b2.')
    expect(markdown()).toBe('A\n\nText\n\nB\n')
  })
})

describe('a block that does not read back from its markdown', () => {
  it('returns parse_failed for an edit, and replace_blocks writes it', async () => {
    const { view, call, markdown } = await setup('ab\n\nEnd')
    const { schema } = view.state
    // A hard break at the end of a paragraph has no markdown form.
    view.dispatch(view.state.tr.insert(3, schema.nodes.hardbreak!.create()))
    const before = view.state.doc
    const error = failure(
      await call('edit_block', { block: 'b1', old_text: 'a', new_text: 'A' })
    )
    expect(error).toEqual({
      code: 'parse_failed',
      message: [
        'Block b1 cannot be changed in part, and the document did not change. Its Markdown does not keep all of its content, so an edit would also change other parts of the block.',
        'The Markdown of the block follows. If the change is still necessary, write the full block with replace_blocks.',
        '',
        '[b1]',
        'ab',
      ].join('\n'),
    })
    expect(view.state.doc).toBe(before)
    expect(
      content(await call('replace_blocks', { from: 'b1', markdown: 'Ab' }))
    ).toBe('Replaced block b1 with 1 block: b1.')
    expect(markdown()).toBe('Ab\n\nEnd\n')
  })

  it('returns parse_failed for a block with spaces at the end', async () => {
    const { view, call } = await setup('End')
    const { schema } = view.state
    view.dispatch(
      view.state.tr.insert(
        0,
        schema.nodes.paragraph!.create(null, schema.text('a  '))
      )
    )
    expect(
      failure(
        await call('edit_block', { block: 'b2', old_text: 'a', new_text: 'b' })
      ).code
    ).toBe('parse_failed')
  })
})

describe('marker lines in the markdown', () => {
  it('rejects a marker line in any paragraph of the markdown', async () => {
    const { call, readAll, markdown } = await setup('A\n\nB')
    await readAll()
    expect(
      failure(
        await call('replace_blocks', {
          from: 'b1',
          to: 'b2',
          markdown: 'A\n\n[b2]\nB',
        })
      ).message
    ).toBe(
      'Invalid input for replace_blocks: "markdown" has the marker line [b2]. Markers are not part of the document. Remove the marker lines, then call replace_blocks again.'
    )
    expect(
      failure(
        await call('edit_block', {
          block: 'b1',
          old_text: 'A',
          new_text: 'A\n\n[b9]',
        })
      ).message
    ).toBe(
      'Invalid input for edit_block: "new_text" has the marker line [b9]. Markers are not part of the document. Remove the marker lines, then call edit_block again.'
    )
    expect(markdown()).toBe('A\n\nB\n')
  })

  it('allows a marker line in a code block', async () => {
    const { call, markdown } = await setup('A')
    await call('insert_blocks', {
      after: 'b1',
      markdown: '```\n[b1]\n```',
    })
    expect(markdown()).toBe('A\n\n```\n[b1]\n```\n')
  })
})

describe('refs after an edit that adds a block before the old content', () => {
  it('keeps the ref on the block with the old content', async () => {
    const { call, refs } = await setup('B')
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'B',
          new_text: 'X\n\nB',
        })
      )
    ).toBe('Edited block b1.\nThe new Markdown makes 2 blocks: b2 and b1.')
    expect(refs()).toEqual(['b2@0', 'b1@0'])
  })
})

describe('an error after the dispatch', () => {
  /// A session with a serializer that throws for a block with the text
  /// BOOM. The tools serialize the new blocks only after the dispatch.
  async function setupThrowing(value: string, plugins: MilkdownPlugin[] = []) {
    const { editor, view } = await createEditor(value, {}, plugins)
    const serialize = editor.ctx.get(serializerCtx)
    editor.ctx.set(serializerCtx, (doc) => {
      if (doc.textContent.includes('BOOM'))
        throw new Error('No serializer for this node')
      return serialize(doc)
    })
    const { session, context } = editor.action((ctx) =>
      openSession(ctx, [...readTools, ...writeTools])
    )
    const call = (name: string, input: unknown) => session.call(name, input)
    const texts = () => view.state.doc.children.map((node) => node.textContent)
    return { view, call, texts, reads: context.reads }
  }

  const applied = (tool: string, reason = 'No serializer for this node') =>
    `${tool} changed the document. An internal error occurred after the change, so the result has no other details: ${reason}. Do not call ${tool} again for this change.`

  it('returns a success for edit_block, and records no read', async () => {
    const { call, texts, reads } = await setupThrowing('A\n\nEnd')
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'A',
          new_text: 'BOOM\n\nX',
        })
      )
    ).toBe(
      [
        applied('edit_block'),
        'Read the blocks b1 and b3 with read_document before you change them.',
      ].join('\n')
    )
    expect(texts()).toEqual(['BOOM', 'X', 'End'])
    expect(reads.get('b1')).toBeUndefined()
    expect(reads.get('b3')).toBeUndefined()
  })

  it('returns a success for replace_blocks, and keeps no full read', async () => {
    const { call, texts, reads } = await setupThrowing('A\n\nB\n\nEnd')
    await call('read_document', {})
    expect(
      content(
        await call('replace_blocks', { from: 'b1', to: 'b2', markdown: 'BOOM' })
      )
    ).toBe(
      [
        applied('replace_blocks'),
        'The ref b2 is no longer valid.',
        'Read block b1 with read_document before you change it.',
      ].join('\n')
    )
    expect(texts()).toEqual(['BOOM', 'End'])
    // The record is for the content before the write.
    expect(reads.get('b1')).toEqual({ rev: 0, full: true })
  })

  it('returns a success for insert_blocks', async () => {
    const { call, texts, reads } = await setupThrowing('A')
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'BOOM' }))
    ).toBe(
      [
        applied('insert_blocks'),
        'Read block b2 with read_document before you change it.',
      ].join('\n')
    )
    expect(texts()).toEqual(['A', 'BOOM'])
    expect(reads.get('b2')).toBeUndefined()
  })

  it('returns a success when the dispatch throws after the change', async () => {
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
    const { call, texts, reads } = await setupThrowing('A\n\nB', [throwing])
    await call('read_document', {})
    fail = true
    expect(content(await call('delete_blocks', { from: 'b2' }))).toBe(
      [
        applied('delete_blocks', 'A plugin view failed'),
        'The ref b2 is no longer valid.',
        'Read the document again with read_document before you change it.',
      ].join('\n')
    )
    expect(texts()).toEqual(['A'])
    expect(reads.get('b1')).toEqual({ rev: 0, full: true })
  })

  it('returns internal_error when the dispatch throws before the change', async () => {
    const throwing = $prose(
      () =>
        new Plugin({
          filterTransaction: (tr) => {
            if (tr.docChanged) throw new Error('A filter failed')
            return true
          },
        })
    )
    const { call, texts } = await setupThrowing('A', [throwing])
    expect(
      failure(await call('insert_blocks', { after: 'b1', markdown: 'X' })).code
    ).toBe('internal_error')
    expect(texts()).toEqual(['A'])
  })
})

describe('the size limit of a write', () => {
  it('counts code points, as the input schema does', async () => {
    const { call } = await setup('Text', { maxWriteChars: 10 })
    expect(
      (
        await call('edit_block', {
          block: 'b1',
          old_text: 'Text',
          new_text: '😀'.repeat(10),
        })
      ).ok
    ).toBe(true)
    expect(
      failure(
        await call('insert_blocks', {
          after: 'b1',
          markdown: '😀'.repeat(11),
        })
      ).message
    ).toBe(
      'Invalid input for insert_blocks: "markdown" has 11 characters, more than the limit of 10. Split the change into several smaller calls.'
    )
  })
})

describe('markdown with CRLF line ends', () => {
  const stored =
    'The editor stores this Markdown in a different form. The stored Markdown of the new blocks follows. Use it for old_text in the next edit_block call.'

  it('shows the stored form', async () => {
    const { call } = await setup('A')
    expect(
      content(
        await call('insert_blocks', { after: 'b1', markdown: 'X\r\n\r\nY' })
      )
    ).toBe(
      [
        'Inserted 2 blocks after block b1: b2 and b3.',
        stored,
        '',
        '[b2]',
        'X',
        '',
        '[b3]',
        'Y',
      ].join('\n')
    )
  })

  it('keeps the edit_block behavior for CRLF in old_text and new_text', async () => {
    const { call, markdown } = await setup('One\ntwo')
    // The stored Markdown has LF line ends, so old_text with CRLF does
    // not match.
    expect(
      failure(
        await call('edit_block', {
          block: 'b1',
          old_text: 'One\r\ntwo',
          new_text: 'x',
        })
      ).code
    ).toBe('no_match')
    // new_text with CRLF works, and the result shows the stored form.
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'two',
          new_text: 'three\r\nfour',
        })
      )
    ).toBe(
      ['Edited block b1.', stored, '', '[b1]', 'One', 'three', 'four'].join(
        '\n'
      )
    )
    expect(markdown()).toBe('One\nthree\nfour\n')
  })
})

describe('get_selection before a write', () => {
  it('records a full read for a list after a list with the same marker', async () => {
    const { view, call, reads } = await setup('- a\n\nText')
    const { schema } = view.state
    // A second list with the same marker as the first one. Its Markdown
    // in the document uses the other marker.
    const list = schema.nodes.bullet_list!.create({ marker: '-' }, [
      schema.nodes.list_item!.create(null, [
        schema.nodes.paragraph!.create(null, schema.text('b')),
      ]),
    ])
    const text = resolveBlockRef(view.state, 'b2')!
    view.dispatch(
      view.state.tr.replaceWith(text.pos, text.pos + text.node.nodeSize, list)
    )
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    expect(content(await call('get_selection', {})).split('\n\n')[1]).toBe(
      '- a'
    )
    expect(content(await call('get_selection', {})).split('\n\n')[2]).toBe(
      '* b'
    )
    expect(reads()).toEqual({ b1: '0 full', b2: '1 full' })
    expect(
      content(
        await call('replace_blocks', {
          from: 'b1',
          to: 'b2',
          markdown: '- a\n\n* c',
        })
      )
    ).toBe('Replaced blocks b1 to b2 with 2 blocks: b1 and b2.')
  })
})

describe('plugins that add a block in the same dispatch', () => {
  it('writes with plugin-history and plugin-trailing', async () => {
    const { view, call, markdown } = await setup('```\ncode\n```', {}, [
      ...history,
      ...trailing,
    ])
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'code',
          new_text: 'more code',
        })
      )
    ).toBe('Edited block b1.')
    expect(markdown()).toBe('```\nmore code\n```\n')
    expect(view.state.doc.lastChild!.type.name).toBe('paragraph')
  })

  it('reports and records only the blocks of the input', async () => {
    const { view, call, reads } = await setup('A', {}, trailing)
    expect(
      content(
        await call('insert_blocks', { after: 'b1', markdown: '```\ncode\n```' })
      )
    ).toBe('Inserted 1 block after block b1: b2.')
    expect(view.state.doc.childCount).toBe(3)
    expect(reads()).toEqual({ b2: '0 full' })
  })
})

describe('plugins that change the document in the same dispatch', () => {
  /// A plugin that runs `change` once, after the next transaction that
  /// changes the document while `armed` is `true`.
  function oncePlugin(change: (state: EditorState) => Transaction | null) {
    const flag = { armed: false }
    const plugin = $prose(
      () =>
        new Plugin({
          appendTransaction: (trs, _, state) => {
            if (!flag.armed || !trs.some((tr) => tr.docChanged)) return null
            flag.armed = false
            return change(state)
          },
        })
    )
    return { flag, plugin }
  }

  /// The position before the first top-level block with the text `text`.
  function blockWith(state: EditorState, text: string) {
    let found = -1
    state.doc.forEach((node, pos) => {
      if (found < 0 && node.textContent === text) found = pos
    })
    return found
  }

  const refOf = (view: EditorView, text: string) => {
    const index = view.state.doc.children.findIndex(
      (node) => node.textContent === text
    )
    return getBlockRefs(view.state)[index]!.ref
  }

  it('finds the written blocks when a plugin removes the block before the range', async () => {
    const { flag, plugin } = oncePlugin((state) => {
      const pos = blockWith(state, 'B')
      return state.tr.delete(pos, pos + state.doc.nodeAt(pos)!.nodeSize)
    })
    const { view, call, reads } = await setup('A\n\nB\n\nC', {}, [plugin])
    flag.armed = true
    expect(
      content(await call('insert_blocks', { after: 'b2', markdown: 'X\n\nY' }))
    ).toBe('Inserted 2 blocks after block b2: b4 and b5.')
    expect(view.state.doc.children.map((node) => node.textContent)).toEqual([
      'A',
      'X',
      'Y',
      'C',
    ])
    expect(reads()).toEqual({ b4: '0 full', b5: '0 full' })
  })

  it('does not report a block that a plugin inserts before the written block', async () => {
    const { flag, plugin } = oncePlugin((state) => {
      const pos = blockWith(state, 'X')
      return state.tr.insert(
        pos,
        state.schema.nodes.paragraph!.create(null, state.schema.text('P'))
      )
    })
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    const result = content(
      await call('insert_blocks', { after: 'b1', markdown: 'X' })
    )
    const x = refOf(view, 'X')
    const p = refOf(view, 'P')
    expect(result).toBe(`Inserted 1 block after block b1: ${x}.`)
    expect(reads()).toEqual({ [x]: '0 full' })
    expect(reads()[p]).toBeUndefined()
  })

  it('finds a written block when a plugin changes an attr in ignoreAttrs', async () => {
    const { flag, plugin } = oncePlugin((state) => {
      const pos = blockWith(state, 'item')
      return state.tr.setNodeAttribute(pos, 'marker', '+')
    })
    const { view, call, reads } = await setup('A', {}, [plugin])
    flag.armed = true
    expect(
      content(
        await call('insert_blocks', { after: 'b1', markdown: '- item' })
      ).split('\n')[0]
    ).toBe('Inserted 1 block after block b1: b2.')
    expect(view.state.doc.child(1).attrs.marker).toBe('+')
    expect(reads()).toEqual({ b2: '0 full' })
  })

  it('records no read when a plugin changes a written block in another way', async () => {
    const { flag, plugin } = oncePlugin((state) => {
      const pos = blockWith(state, 'code')
      return state.tr.setNodeAttribute(pos, 'language', 'ts')
    })
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    expect(
      content(
        await call('insert_blocks', {
          after: 'b1',
          markdown: 'X\n\n```js\ncode\n```',
        })
      )
    ).toBe(
      [
        'insert_blocks changed the document, but another part of the editor also changed the new content in the same step. Thus the result cannot give the refs of all new blocks. Do not call insert_blocks again for this change.',
        'The known ref of the new blocks is b3.',
        'Read this part of the document again with read_document before you change it.',
      ].join('\n')
    )
    expect(view.state.doc.child(2).attrs.language).toBe('ts')
    expect(reads()).toEqual({})
  })
  /// A new node object with the content of `node`, and `attrs`.
  const remake = (node: Node, attrs: Node['attrs'] = node.attrs) =>
    node.type.create(attrs, node.content, node.marks)

  const partial = [
    'insert_blocks changed the document, but another part of the editor also changed the new content in the same step. Thus the result cannot give the refs of all new blocks. Do not call insert_blocks again for this change.',
    'Read this part of the document again with read_document before you change it.',
  ].join('\n')

  /// A plugin that replaces the block with the text `text` with
  /// `replace(node)`, and puts `before(node)` before it when it is set.
  function remakePlugin(
    text: string,
    replace: (node: Node) => Node,
    before?: (node: Node) => Node
  ) {
    const made: { original?: Node; nodes: Node[] } = { nodes: [] }
    const { flag, plugin } = oncePlugin((state) => {
      const pos = blockWith(state, text)
      const node = state.doc.nodeAt(pos)!
      made.original = node
      const replaced = replace(node)
      made.nodes.push(replaced)
      const tr = state.tr.replaceWith(pos, pos + node.nodeSize, replaced)
      if (!before) return tr
      const copy = before(node)
      made.nodes.push(copy)
      return tr.insert(pos, copy)
    })
    return { flag, plugin, made }
  }

  it('records no read when two equal nodes match a written block', async () => {
    const { flag, plugin, made } = remakePlugin(
      'P',
      (node) => remake(node),
      (node) => remake(node)
    )
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'P' }))
    ).toBe(partial)
    // The equal step runs: each copy is another object, equal to the
    // written node.
    for (const node of made.nodes) {
      expect(node).not.toBe(made.original)
      expect(node.eq(made.original!)).toBe(true)
    }
    expect(view.state.doc.children.map((node) => node.textContent)).toEqual([
      'A',
      'P',
      'P',
      'B',
    ])
    expect(reads()).toEqual({})
  })

  it('finds a written block through one equal node', async () => {
    const { flag, plugin, made } = remakePlugin('P', (node) => remake(node))
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'P' }))
    ).toBe('Inserted 1 block after block b1: b3.')
    expect(view.state.doc.child(1)).not.toBe(made.original)
    expect(view.state.doc.child(1).eq(made.original!)).toBe(true)
    expect(reads()).toEqual({ b3: '0 full' })
  })

  it('takes the one equal node before the nodes with the same signature', async () => {
    // Both nodes have the signature of the written list. Only the
    // replaced one is equal to it.
    const { flag, plugin, made } = remakePlugin(
      'item',
      (node) => remake(node),
      (node) => remake(node, { ...node.attrs, marker: '+' })
    )
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    const result = content(
      await call('insert_blocks', { after: 'b1', markdown: '- item' })
    )
    const ref = getBlockRefs(view.state)[2]!.ref
    expect(result).toBe(`Inserted 1 block after block b1: ${ref}.`)
    expect(view.state.doc.child(2)).toBe(made.nodes[0])
    expect(reads()).toEqual({ [ref]: '0 full' })
  })

  it('records no read when two nodes with the same signature match a written block', async () => {
    const plus = (node: Node) => remake(node, { ...node.attrs, marker: '+' })
    const { flag, plugin, made } = remakePlugin('item', plus, plus)
    const { view, call, reads } = await setup('A\n\nB', {}, [plugin])
    flag.armed = true
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: '- item' }))
    ).toBe(partial)
    // The signature step runs: no copy is equal to the written node.
    for (const node of made.nodes) expect(node.eq(made.original!)).toBe(false)
    expect(view.state.doc.childCount).toBe(4)
    expect(reads()).toEqual({})
  })
})

describe('a write of equal blocks', () => {
  it('finds a few thousand written blocks', async () => {
    const count = 3000
    const { call, reads } = await setup('A', { maxWriteChars: 50000 })
    const markdown = Array.from({ length: count }, (_, i) => `p${i}`).join(
      '\n\n'
    )
    const result = content(
      await call('insert_blocks', { after: 'b1', markdown })
    )
    expect(result.split(':')[0]).toBe(`Inserted ${count} blocks after block b1`)
    expect(result.endsWith(`and b${count + 1}.`)).toBe(true)
    expect(Object.keys(reads())).toHaveLength(count)
  })

  it('finds the blocks of insert_blocks', async () => {
    const { call, reads } = await setup('X\n\nB')
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'X\n\nX' }))
    ).toBe('Inserted 2 blocks after block b1: b3 and b4.')
    expect(reads()).toEqual({ b3: '0 full', b4: '0 full' })
  })

  it('finds the blocks of edit_block', async () => {
    const { call, readAll, reads } = await setup('X\n\nEnd')
    await readAll()
    expect(
      content(
        await call('edit_block', {
          block: 'b1',
          old_text: 'X',
          new_text: 'X\n\nX\n\nX',
        })
      )
    ).toBe('Edited block b1.\nThe new Markdown makes 3 blocks: b1, b3 and b4.')
    expect(reads()).toEqual({
      b1: '0 full',
      b2: '0 full',
      b3: '0 full',
      b4: '0 full',
    })
  })

  it('finds the blocks of replace_blocks', async () => {
    const { call, readAll, reads } = await setup('A\n\nB\n\nEnd')
    await readAll()
    expect(
      content(
        await call('replace_blocks', {
          from: 'b1',
          to: 'b2',
          markdown: 'X\n\nX',
        })
      )
    ).toBe('Replaced blocks b1 to b2 with 2 blocks: b1 and b2.')
    expect(reads()).toEqual({ b1: '1 full', b2: '1 full', b3: '0 full' })
  })
})

describe('a range that changes while canUse waits', () => {
  /// A session with an async `canUse` for the write tools. `during`
  /// runs while the write waits.
  async function setupWait(value: string) {
    let during: () => void | Promise<void> = () => {}
    const test = await setup(value, {
      canUse: async (tool) => {
        if (tool.readOnly) return true
        await Promise.resolve()
        await during()
        return true
      },
    })
    return {
      ...test,
      during: (fn: () => void | Promise<void>) => {
        during = fn
      },
    }
  }

  /// Insert a paragraph with `text` after the block `ref`.
  function insertAfter(view: EditorView, ref: string, text: string) {
    const block = resolveBlockRef(view.state, ref)!
    const { schema } = view.state
    view.dispatch(
      view.state.tr.insert(
        block.pos + block.node.nodeSize,
        schema.nodes.paragraph!.create(null, schema.text(text))
      )
    )
  }

  it.each([
    ['replace_blocks', { from: 'b1', to: 'b3', markdown: 'X' }],
    ['delete_blocks', { from: 'b1', to: 'b3' }],
  ] as const)(
    '%s returns stale when a block is inserted in the range and read',
    async (tool, input) => {
      const { view, call, readAll, markdown, during } =
        await setupWait('A\n\nB\n\nC\n\nD')
      await readAll()
      during(async () => {
        insertAfter(view, 'b1', 'New')
        await call('read_document', {})
      })
      const error = failure(await call(tool, input))
      expect(error.code).toBe('stale')
      expect(error.message).toBe(
        [
          `The blocks of the range changed while ${tool} waited for permission, so ${tool} did not run, and the document did not change. The range is not the range that the host allowed.`,
          `The current Markdown of the range follows. Make sure that your change is still correct for this content, then call ${tool} again.`,
          '',
          '[b1]',
          'A',
          '',
          '[b5]',
          'New',
          '',
          '[b2]',
          'B',
          '',
          '[b3]',
          'C',
        ].join('\n')
      )
      expect(markdown()).toBe('A\n\nNew\n\nB\n\nC\n\nD\n')

      // The next call asks the host again, and runs.
      during(() => {})
      expect((await call(tool, input)).ok).toBe(true)
    }
  )

  it('does not stop a write when a block outside the range changes', async () => {
    const { view, call, readAll, markdown, during } =
      await setupWait('A\n\nB\n\nC\n\nD')
    await readAll()
    during(() => {
      typeIn(view, 'b1', 'user ')
      insertAfter(view, 'b4', 'Last')
    })
    expect(
      content(
        await call('replace_blocks', { from: 'b2', to: 'b3', markdown: 'X' })
      )
    ).toBe(
      'Replaced blocks b2 to b3 with 1 block: b2.\nThe ref b3 is no longer valid.'
    )
    expect(markdown()).toBe('user A\n\nX\n\nD\n\nLast\n')
  })

  it('edit_block returns stale when its block changes while it waits', async () => {
    const { view, call, markdown, during } = await setupWait('Hello world')
    during(() => typeIn(view, 'b1', 'user '))
    expect(
      failure(
        await call('edit_block', {
          block: 'b1',
          old_text: 'world',
          new_text: 'there',
        })
      )
    ).toEqual({
      code: 'stale',
      message: [
        'The blocks of the range changed while edit_block waited for permission, so edit_block did not run, and the document did not change. The range is not the range that the host allowed.',
        'The current Markdown of the range follows. Make sure that your change is still correct for this content, then call edit_block again.',
        '',
        '[b1]',
        'user Hello world',
      ].join('\n'),
    })
    expect(markdown()).toBe('user Hello world\n')
  })

  it('insert_blocks needs only its anchor', async () => {
    const { view, call, markdown, during } = await setupWait('A\n\nB')
    during(() => typeIn(view, 'b1', 'user '))
    expect(
      content(await call('insert_blocks', { after: 'b1', markdown: 'X' }))
    ).toBe('Inserted 1 block after block b1: b3.')
    expect(markdown()).toBe('user A\n\nX\n\nB\n')
  })

  it('does not change a write with a sync canUse', async () => {
    const { call, readAll } = await setup('A\n\nB', { canUse: () => true })
    await readAll()
    expect(
      content(
        await call('replace_blocks', { from: 'b1', to: 'b2', markdown: 'X' })
      )
    ).toBe(
      'Replaced blocks b1 to b2 with 1 block: b1.\nThe ref b2 is no longer valid.'
    )
  })
})
