import type { EditorView } from '@milkdown/prose/view'

import { editorViewCtx } from '@milkdown/core'
import {
  AllSelection,
  NodeSelection,
  TextSelection,
} from '@milkdown/prose/state'
import { CellSelection } from '@milkdown/prose/tables'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveBlockRef } from '..'
import { content, createSession, failure } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
})

const guide = [
  'Intro text.',
  '# Guide',
  '## Install',
  'Run the following command:',
  '```sh\npnpm add @milkdown/kit\n\n[b3]\n```',
  '## Usage',
  'Use **pnpm** here.',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '# Other',
].join('\n\n')

describe('read_document', () => {
  it('reads the full document with a marker before each block', async () => {
    const { session } = await createSession(guide)
    expect(content(await session.call('read_document', {}))).toBe(
      [
        'Blocks b1 to b9: 9 of the 9 blocks in the document.',
        'This is the end of the document.',
        '',
        '[b1]',
        'Intro text.',
        '',
        '[b2]',
        '# Guide',
        '',
        '[b3]',
        '## Install',
        '',
        '[b4]',
        'Run the following command:',
        '',
        '[b5]',
        '```sh',
        'pnpm add @milkdown/kit',
        '',
        '[b3]',
        '```',
        '',
        '[b6]',
        '## Usage',
        '',
        '[b7]',
        'Use **pnpm** here.',
        '',
        '[b8]',
        '| a | b |',
        '| - | - |',
        '| 1 | 2 |',
        '',
        '[b9]',
        '# Other',
      ].join('\n')
    )
  })

  it('reads a range of blocks', async () => {
    const { session } = await createSession(guide)
    expect(
      content(await session.call('read_document', { from: 'b6', to: 'b7' }))
    ).toBe(
      'Blocks b6 to b7: 2 of the 9 blocks in the document.\n\n[b6]\n## Usage\n\n[b7]\nUse **pnpm** here.'
    )
    expect(content(await session.call('read_document', { from: '[b9]' }))).toBe(
      'Block b9: 1 of the 9 blocks in the document.\nThis is the end of the document.\n\n[b9]\n# Other'
    )
    expect(
      content(await session.call('read_document', { from: 'b2', to: 'b2' }))
    ).toBe('Block b2: 1 of the 9 blocks in the document.\n\n[b2]\n# Guide')
  })

  it('shows an empty block as a marker line', async () => {
    const { editor, session } = await createSession('A')
    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    view.dispatch(
      view.state.tr.insert(
        view.state.doc.content.size,
        schema.nodes.paragraph!.create()
      )
    )
    expect(content(await session.call('read_document', {}))).toBe(
      'Blocks b1 to b2: 2 of the 2 blocks in the document.\nThis is the end of the document.\n\n[b1]\nA\n\n[b2]'
    )
  })

  it('stops at a block boundary and gives the ref to continue from', async () => {
    const { session } = await createSession(guide)
    // The first four blocks and their separators have 80 characters.
    const result = content(
      await session.call('read_document', { max_chars: 100 })
    )
    expect(result).toBe(
      [
        'Blocks b1 to b4: 4 of the 9 blocks in the document.',
        'The result stopped at the limit of 100 characters. To continue, call read_document with {"from": "b5"}.',
        '',
        '[b1]',
        'Intro text.',
        '',
        '[b2]',
        '# Guide',
        '',
        '[b3]',
        '## Install',
        '',
        '[b4]',
        'Run the following command:',
      ].join('\n')
    )
    const body = result.slice(result.indexOf('\n\n') + 2)
    expect(body.length).toBeLessThanOrEqual(100)

    // The next read continues at b5 and keeps "to".
    const next = content(
      await session.call('read_document', {
        from: 'b5',
        to: 'b8',
        max_chars: 100,
      })
    )
    expect(next.split('\n').slice(0, 2)).toEqual([
      'Blocks b5 to b7: 3 of the 9 blocks in the document.',
      'The result stopped at the limit of 100 characters. To continue, call read_document with {"from": "b8", "to": "b8"}.',
    ])
  })

  it('cuts the first block when it alone is over the budget', async () => {
    const long = `${'word '.repeat(60)}end`
    const { session } = await createSession(`${long}\n\nNext`)
    const result = content(
      await session.call('read_document', { max_chars: 100 })
    )
    const [status, body] = result.split('\n\n')
    expect(status).toBe(
      [
        'Block b1: 1 of the 2 blocks in the document.',
        'Block b1 does not fit in the limit of 100 characters. The result shows the characters 0 to 95 of its 303 characters of Markdown. To continue inside this block, call read_document with {"from": "b1", "offset": 95}.',
      ].join('\n')
    )
    expect(body).toBe(`[b1]\n${long.slice(0, 95)}`)
  })

  it('continues inside a cut block with offset', async () => {
    const long = `${'word '.repeat(60)}end`
    const { session } = await createSession(`${long}\n\nNext`)
    const parts: string[] = []
    let input: Record<string, unknown> = {
      from: 'b1',
      to: 'b1',
      max_chars: 100,
    }
    for (let i = 0; i < 10; i++) {
      const result = content(await session.call('read_document', input))
      const [status, body] = result.split('\n\n')
      parts.push(body!.slice('[b1]\n'.length))
      const next = /call read_document with (\{.*\})\.$/m.exec(status!)
      if (!next) break
      input = { ...JSON.parse(next[1]!), max_chars: 100 }
    }
    expect(parts.join('')).toBe(long)
    expect(parts).toHaveLength(4)
  })

  it('says where a read with offset starts, and continues with the next block', async () => {
    const long = 'x'.repeat(150)
    const { session } = await createSession(`${long}\n\nNext\n\n${long}`)
    expect(
      content(
        await session.call('read_document', {
          from: 'b1',
          offset: 140,
          max_chars: 100,
        })
      )
    ).toBe(
      [
        'Blocks b1 to b2: 2 of the 3 blocks in the document.',
        'The result starts at character 140 of the Markdown of block b1.',
        'The result stopped at the limit of 100 characters. To continue, call read_document with {"from": "b3"}.',
        '',
        `[b1]\n${'x'.repeat(10)}`,
        '',
        '[b2]\nNext',
      ].join('\n')
    )
  })

  it('returns invalid_input for a bad offset', async () => {
    const { session } = await createSession('Short\n\nNext')
    expect(
      failure(await session.call('read_document', { offset: 2 })).message
    ).toBe(
      'Invalid input for read_document: "offset" needs "from". Give the ref of the block that "offset" counts in.'
    )
    expect(
      failure(await session.call('read_document', { from: 'b1', offset: 5 }))
        .message
    ).toBe(
      'Invalid input for read_document: "offset" (5) is past the end of block b1. Its Markdown has 5 characters.'
    )
    expect(
      failure(await session.call('read_document', { from: 'b1', offset: -1 }))
        .code
    ).toBe('invalid_input')
    expect(
      (await session.call('read_document', { from: 'b1', offset: 0 })).ok
    ).toBe(true)
  })

  it('cuts the last block of the document', async () => {
    const long = 'x'.repeat(200)
    const { session } = await createSession(long)
    const result = content(
      await session.call('read_document', { max_chars: 100 })
    )
    expect(result.split('\n').slice(0, 2)).toEqual([
      'Block b1: 1 of the 1 blocks in the document.',
      'Block b1 does not fit in the limit of 100 characters. The result shows the characters 0 to 95 of its 200 characters of Markdown. To continue inside this block, call read_document with {"from": "b1", "offset": 95}.',
    ])
  })

  it('uses maxReadChars as the default budget', async () => {
    const block = 'y'.repeat(60)
    const { session } = await createSession(
      Array.from({ length: 5 }, () => block).join('\n\n'),
      { maxReadChars: 150 }
    )
    const tool = session.tools.find((item) => item.name === 'read_document')!
    expect(tool.inputSchema.properties!.max_chars!.maximum).toBe(150)
    expect(content(await session.call('read_document', {}))).toContain(
      'The result stopped at the limit of 150 characters. To continue, call read_document with {"from": "b3"}.'
    )
    expect(
      failure(await session.call('read_document', { max_chars: 151 })).code
    ).toBe('invalid_input')
  })

  it('returns unknown_block for a ref that is not in the document', async () => {
    const { session } = await createSession(guide)
    expect(failure(await session.call('read_document', { to: 'b42' }))).toEqual(
      {
        code: 'unknown_block',
        message:
          'No block has the ref "b42" (from "to"). The block was deleted, or the ref is wrong. Call get_outline or read_document to get the current refs.',
      }
    )
  })

  it('returns unknown_block for a deleted block', async () => {
    const { editor, session } = await createSession('A\n\nB')
    const view = editor.ctx.get(editorViewCtx)
    const block = resolveBlockRef(view.state, 'b2')!
    view.dispatch(
      view.state.tr.delete(block.pos, block.pos + block.node.nodeSize)
    )
    expect(
      failure(await session.call('read_document', { from: 'b2' })).code
    ).toBe('unknown_block')
  })

  it('returns invalid_input for a bad ref or a reversed range', async () => {
    const { session } = await createSession(guide)
    expect(
      failure(await session.call('read_document', { from: 'Install' }))
    ).toEqual({
      code: 'invalid_input',
      message:
        'Invalid input for read_document: "from" must be a block ref such as "b7". Got "Install".',
    })
    expect(
      failure(await session.call('read_document', { from: 'b5', to: 'b2' }))
        .message
    ).toBe(
      'Invalid input for read_document: "from" (b5) comes after "to" (b2) in the document. Swap the two refs.'
    )
  })
})

describe('get_outline', () => {
  it('gives the heading tree with the size of each section', async () => {
    const { session } = await createSession(guide)
    const result = content(await session.call('get_outline', {}))
    expect(result).toBe(
      [
        'The document has 9 blocks (b1 to b9) and 215 characters. It has 4 headings.',
        'Before the first heading: 1 block (b1), 16 characters.',
        '',
        '[b2] # Guide (183 characters, 7 blocks)',
        '  [b3] ## Install (93 characters, 3 blocks)',
        '  [b6] ## Usage (74 characters, 3 blocks)',
        '[b9] # Other (12 characters, 1 block)',
      ].join('\n')
    )
  })

  it('gives the size that read_document returns for a section', async () => {
    const { session } = await createSession(guide)
    const read = content(
      await session.call('read_document', { from: 'b3', to: 'b5' })
    )
    expect(read.slice(read.indexOf('\n\n') + 2)).toHaveLength(93)
  })

  it('nests the levels, also when a level is skipped', async () => {
    const { session } = await createSession(
      [
        '# A',
        '### A.1',
        'text',
        '## A.2',
        '#### A.2.1',
        '##### A.2.1.1',
        '## A.3',
        '# B',
      ].join('\n\n')
    )
    const result = content(await session.call('get_outline', {}))
    expect(result.slice(result.indexOf('\n\n') + 2)).toBe(
      [
        '[b1] # A (96 characters, 7 blocks)',
        '  [b2] ### A.1 (23 characters, 2 blocks)',
        '  [b4] ## A.2 (48 characters, 3 blocks)',
        '    [b5] #### A.2.1 (35 characters, 2 blocks)',
        '      [b6] ##### A.2.1.1 (18 characters, 1 block)',
        '  [b7] ## A.3 (11 characters, 1 block)',
        '[b8] # B (8 characters, 1 block)',
      ].join('\n')
    )
  })

  it('does not list a heading inside another block', async () => {
    const { session } = await createSession('# Top\n\n> # Quoted\n\n- # Item')
    const result = content(await session.call('get_outline', {}))
    expect(result).toContain('It has 1 heading.')
    expect(result).toContain('[b1] # Top (')
    expect(result).not.toContain('Quoted (')
  })

  it('lists the first blocks of a document without headings', async () => {
    const { session } = await createSession(
      'First paragraph with **bold** text.\n\n- one\n- two\n\n```\ncode\n```'
    )
    expect(content(await session.call('get_outline', {}))).toBe(
      [
        'The document has 3 blocks (b1 to b3) and 77 characters. It has no headings.',
        'All blocks follow. Call read_document to read the blocks.',
        '',
        '[b1] paragraph, 40 characters: "First paragraph with **bold** text."',
        '[b2] bullet_list, 16 characters: "- one\\n- two"',
        '[b3] code_block, 17 characters: "```\\ncode\\n```"',
      ].join('\n')
    )
  })

  it('lists only ten blocks and cuts a long preview', async () => {
    const long = 'z'.repeat(100)
    const { session } = await createSession(
      Array.from({ length: 12 }, () => long).join('\n\n')
    )
    const lines = content(await session.call('get_outline', {})).split('\n')
    expect(lines[1]).toBe(
      'The first 10 blocks follow. Call read_document to read the blocks, or call it with {"from": "b11"} to read the content of the blocks from that ref.'
    )
    expect(lines.slice(3)).toHaveLength(10)
    expect(lines[3]).toBe(
      `[b1] paragraph, 105 characters: "${'z'.repeat(80)}"…`
    )
  })

  it('keeps the list of blocks in the read budget', async () => {
    const long = 'z'.repeat(100)
    const { session } = await createSession(
      Array.from({ length: 12 }, () => long).join('\n\n'),
      { maxReadChars: 250 }
    )
    const result = content(await session.call('get_outline', {}))
    const [status, body] = result.split('\n\n')
    expect(status!.split('\n')[1]).toBe(
      'The first 2 blocks follow. The list stopped at the limit of 250 characters. The blocks from b3 on are not shown. Call read_document to read the blocks, or call it with {"from": "b3"} to read the content of the blocks from that ref.'
    )
    expect(body!.length).toBeLessThanOrEqual(250)
    expect(body!.split('\n')).toHaveLength(2)
  })

  it('gives one block at the minimum read budget', async () => {
    const long = 'z'.repeat(100)
    const { session } = await createSession(
      Array.from({ length: 12 }, () => long).join('\n\n'),
      { maxReadChars: 100 }
    )
    const result = content(await session.call('get_outline', {}))
    const body = result.slice(result.indexOf('\n\n') + 2)
    expect(body.length).toBeLessThanOrEqual(100)
    expect(body).toMatch(/^\[b1\] paragraph, 105 characters: "z+"…$/)
    expect(result).toContain(
      'The first block follows. The list stopped at the limit of 100 characters. The blocks from b2 on are not shown.'
    )
  })
})

describe('search_document', () => {
  it('finds plain text and ignores case', async () => {
    const { session } = await createSession(guide)
    expect(content(await session.call('search_document', { query: 'PNPM' })))
      .toBe(`2 matches in 2 blocks for the text "PNPM".

[b5] match "pnpm", context "\`\`\`sh\\npnpm add @milkdown/kit\\n\\n[b3]\\n\`\`\`"
[b7] match "pnpm", context "Use **pnpm** here."`)
  })

  it('matches the markdown syntax of a block', async () => {
    const { session } = await createSession(guide)
    expect(
      content(await session.call('search_document', { query: '**pnpm**' }))
    ).toContain('[b7] match "**pnpm**"')
  })

  it('does not read regex syntax in plain text', async () => {
    const { session } = await createSession('axb\n\na.b')
    const result = content(
      await session.call('search_document', { query: 'a.b' })
    )
    expect(result).toBe(
      '1 match in 1 block for the text "a.b".\n\n[b2] match "a.b", context "a.b"'
    )
  })

  it('finds a regular expression and each match in a block', async () => {
    const { session } = await createSession('cat bat\n\nrat')
    expect(
      content(
        await session.call('search_document', {
          query: '[cbr]at',
          regex: true,
        })
      )
    ).toBe(
      [
        '3 matches in 2 blocks for the regular expression "[cbr]at".',
        '',
        '[b1] match "cat", context "cat bat"',
        '[b1] match "bat", context "cat bat"',
        '[b2] match "rat", context "rat"',
      ].join('\n')
    )
  })

  it('stops at the limit', async () => {
    const { session } = await createSession('a a a\n\na')
    const result = content(
      await session.call('search_document', { query: 'a', limit: 2 })
    )
    expect(result.split('\n').slice(0, 2)).toEqual([
      '2 matches in 1 block for the text "a".',
      'There are more matches. Use a more specific query, or a higher "limit" (the maximum is 100).',
    ])
  })

  it('says when nothing matches', async () => {
    const { session } = await createSession('Text')
    expect(
      content(await session.call('search_document', { query: 'none' }))
    ).toBe('No match for the text "none".')
  })

  it('skips empty matches', async () => {
    const { session } = await createSession('abc')
    expect(
      content(
        await session.call('search_document', { query: 'x*', regex: true })
      )
    ).toBe(
      'No match for the regular expression "x*".\nThe expression can match empty text, and an empty match does not count. Change the expression so that it matches at least one character.'
    )
    expect(
      content(
        await session.call('search_document', { query: 'b|', regex: true })
      )
    ).toContain('1 match in 1 block')
  })

  it('cuts the context and a long match', async () => {
    const text = `${'a'.repeat(50)}KEY${'b'.repeat(50)}`
    const { session } = await createSession(`${text}\n\n${'c'.repeat(300)}`)
    const result = content(
      await session.call('search_document', { query: 'key' })
    )
    expect(result.split('\n')[2]).toBe(
      `[b1] match "KEY", context …"${'a'.repeat(40)}KEY${'b'.repeat(40)}"…`
    )
    const long = content(
      await session.call('search_document', { query: 'c+', regex: true })
    )
    expect(long.split('\n')[2]).toBe(
      `[b2] match "${'c'.repeat(200)}"… (300 characters), context "${'c'.repeat(200)}"…`
    )
  })

  it('returns invalid_input for a bad regular expression', async () => {
    const { session } = await createSession('Text')
    const error = failure(
      await session.call('search_document', { query: '(a', regex: true })
    )
    expect(error.code).toBe('invalid_input')
    expect(error.message).toMatch(
      /^Invalid input for search_document: "query" is not a valid regular expression: .+\. Fix the expression, or set "regex" to false to search for plain text\.$/
    )
  })

  it('returns invalid_input for a missing or empty query', async () => {
    const { session } = await createSession('Text')
    expect(failure(await session.call('search_document', {})).message).toBe(
      'Invalid input for search_document: The input must have the property "query".'
    )
    expect(
      failure(await session.call('search_document', { query: '' })).message
    ).toBe(
      'Invalid input for search_document: "query" must have at least 1 character.'
    )
    expect(
      failure(await session.call('search_document', { query: 'a', limit: 0 }))
        .code
    ).toBe('invalid_input')
  })

  it('counts the length of the query in code points', async () => {
    const { session } = await createSession('Text')
    expect(
      (await session.call('search_document', { query: '😀'.repeat(1000) })).ok
    ).toBe(true)
    expect(
      failure(
        await session.call('search_document', { query: '😀'.repeat(1001) })
      ).message
    ).toBe(
      'Invalid input for search_document: "query" must have at most 1000 characters. It has 1001.'
    )
  })

  it('stops when the time is over before a block', async () => {
    const { session } = await createSession('alpha\n\nalpha\n\nalpha')
    // The start, the check before b1, the check after the match in b1,
    // then the check before b2 is over the time.
    let calls = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (calls++ < 3 ? 0 : 1000))
    const result = content(
      await session.call('search_document', { query: 'alpha' })
    )
    expect(result.split('\n').slice(0, 2)).toEqual([
      '1 match in 1 block for the text "alpha".',
      'The search stopped after 200 ms in block b2. The result is incomplete: block b2 and the blocks after it are not fully searched. Use a simpler query.',
    ])
  })

  it('stops when the time is over inside a block', async () => {
    const { session } = await createSession('alpha alpha alpha\n\nalpha')
    // The start, the check before b1, then the check after the first
    // match in b1 is over the time.
    let calls = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (calls++ < 2 ? 0 : 1000))
    const result = content(
      await session.call('search_document', { query: 'alpha' })
    )
    expect(result.split('\n').slice(0, 2)).toEqual([
      '1 match in 1 block for the text "alpha".',
      'The search stopped after 200 ms in block b1. The result is incomplete: block b1 and the blocks after it are not fully searched. Use a simpler query.',
    ])
  })

  it('says that the result is incomplete when the time is over after the last match', async () => {
    const { session } = await createSession('beta\n\nalpha')
    // The start, the checks before b1 and b2, then the check after the
    // match in b2, the last block, is over the time.
    let calls = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (calls++ < 3 ? 0 : 1000))
    const result = content(
      await session.call('search_document', { query: 'alpha' })
    )
    expect(result.split('\n')[1]).toBe(
      'The search stopped after 200 ms in block b2. The result is incomplete: block b2 and the blocks after it are not fully searched. Use a simpler query.'
    )
  })
})

describe('get_selection', () => {
  async function setup(value: string) {
    const { editor, session } = await createSession(value)
    const view = editor.ctx.get(editorViewCtx)
    return { view, session }
  }

  /// The position in the text of block `ref` at `offset`.
  function at(view: EditorView, ref: string, offset: number) {
    return resolveBlockRef(view.state, ref)!.pos + 1 + offset
  }

  function select(view: EditorView, from: number, to = from) {
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
  }

  it('gives the block of the cursor for an empty selection', async () => {
    const { view, session } = await setup('A\n\nSome **bold** text')
    select(view, at(view, 'b2', 3))
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection is empty. The cursor is in block b2. The block follows.\n\n[b2]\nSome **bold** text'
    )
  })

  it('gives the markdown of a selection inside one block', async () => {
    const { view, session } = await setup('A\n\nSome **bold** text')
    // "me bo" with the start of the bold mark.
    select(view, at(view, 'b2', 2), at(view, 'b2', 7))
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection is inside block b2.\nThe selected content follows as Markdown. It is not a full block, so it has no marker.\n\nme **bo**'
    )
  })

  it('gives the markdown of a selection across blocks', async () => {
    const { view, session } = await setup('# Title\n\nOne\n\n- item\n\nEnd')
    select(view, at(view, 'b1', 2), at(view, 'b4', 1))
    expect(content(await session.call('get_selection', {}))).toBe(
      [
        'The selection starts in block b1 and ends in block b4.',
        'The selected content follows as Markdown. It is not a full block, so it has no marker.',
        '',
        '# tle',
        '',
        'One',
        '',
        '- item',
        '',
        'E',
      ].join('\n')
    )
  })

  it('gives all blocks for a selection of the full document', async () => {
    const { view, session } = await setup('A\n\nB\n\nC')
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    expect(
      content(await session.call('get_selection', {})).split('\n')[0]
    ).toBe('The selection starts in block b1 and ends in block b3.')
  })

  it('gives one block for a node selection of a block', async () => {
    const { view, session } = await setup('A\n\n***\n\nC')
    const hr = resolveBlockRef(view.state, 'b2')!
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, hr.pos))
    )
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection is inside block b2.\nThe selected content follows as Markdown. It is not a full block, so it has no marker.\n\n***'
    )
  })

  it('does not report a block that the selection ends at the start of', async () => {
    const { view, session } = await setup('One\n\nTwo\n\nThree')
    select(view, at(view, 'b1', 0), at(view, 'b3', 0))
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection starts in block b1 and ends in block b2.\nThe selected content follows as Markdown. It is not a full block, so it has no marker.\n\nOne\n\nTwo'
    )
  })

  /// Remove the text of block `ref`, so that it is an empty paragraph.
  function clear(view: EditorView, ref: string) {
    const block = resolveBlockRef(view.state, ref)!
    view.dispatch(
      view.state.tr.delete(block.pos + 1, block.pos + block.node.nodeSize - 1)
    )
  }

  const inside = (ref: string, body: string) =>
    `The selection is inside block ${ref}.\nThe selected content follows as Markdown. It is not a full block, so it has no marker.\n\n${body}`

  it('does not report a block that the selection starts at the end of', async () => {
    // A heading.
    let { view, session } = await setup('# One\n\nTwo')
    select(view, at(view, 'b1', 3), at(view, 'b2', 2))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b2', 'Tw')
    )

    // A list item. The text of the item starts two positions after the
    // start of the list.
    ;({ view, session } = await setup('- one\n\nTwo'))
    select(view, at(view, 'b1', 2 + 3), at(view, 'b2', 2))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b2', 'Tw')
    )

    // An empty paragraph.
    ;({ view, session } = await setup('A\n\nTwo'))
    clear(view, 'b1')
    select(view, at(view, 'b1', 0), at(view, 'b2', 2))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b2', 'Tw')
    )
  })

  it('does not report a block that the selection ends at the start of, for each kind of block', async () => {
    // A heading.
    let { view, session } = await setup('One\n\n# Two')
    select(view, at(view, 'b1', 1), at(view, 'b2', 0))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b1', 'ne')
    )

    // A list item.
    ;({ view, session } = await setup('One\n\n- two'))
    select(view, at(view, 'b1', 1), at(view, 'b2', 2))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b1', 'ne')
    )

    // An empty paragraph.
    ;({ view, session } = await setup('One\n\nB'))
    clear(view, 'b2')
    select(view, at(view, 'b1', 1), at(view, 'b2', 0))
    expect(content(await session.call('get_selection', {}))).toBe(
      inside('b1', 'ne')
    )
  })

  it('cuts a long selection', async () => {
    const long = 'q'.repeat(150)
    const { editor, session } = await createSession(`${long}\n\nB`, {
      maxReadChars: 100,
    })
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    expect(content(await session.call('get_selection', {}))).toBe(
      [
        'The selection starts in block b1 and ends in block b2.',
        'The selected content follows as Markdown. It is not a full block, so it has no marker.',
        'The content has 153 characters, more than the limit. The result shows only the first 100 characters. Call read_document to read the blocks.',
        '',
        'q'.repeat(100),
      ].join('\n')
    )
  })

  /// The position of the cell at `row` and `column` of the table block.
  function cellPos(view: EditorView, ref: string, row: number, column: number) {
    const table = resolveBlockRef(view.state, ref)!
    let pos = table.pos + 1
    for (let i = 0; i < row; i++) pos += table.node.child(i).nodeSize
    const rowNode = table.node.child(row)
    pos += 1
    for (let i = 0; i < column; i++) pos += rowNode.child(i).nodeSize
    return pos
  }

  const table = 'Intro\n\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |'

  it('gives a table for a cell selection of all cells', async () => {
    const { view, session } = await setup(table)
    view.dispatch(
      view.state.tr.setSelection(
        CellSelection.create(
          view.state.doc,
          cellPos(view, 'b2', 0, 0),
          cellPos(view, 'b2', 2, 1)
        )
      )
    )
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection is inside block b2.\nThe selected content follows as Markdown. It is not a full block, so it has no marker.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |'
    )
  })

  it('gives a table for a cell selection with the header row', async () => {
    const { view, session } = await setup(table)
    view.dispatch(
      view.state.tr.setSelection(
        CellSelection.create(
          view.state.doc,
          cellPos(view, 'b2', 0, 1),
          cellPos(view, 'b2', 1, 1)
        )
      )
    )
    expect(
      content(await session.call('get_selection', {})).split('\n\n')[1]
    ).toBe('| b |\n| - |\n| 2 |')
  })

  it('gives the text of the cells when they do not make a table', async () => {
    const { view, session } = await setup(table)
    view.dispatch(
      view.state.tr.setSelection(
        CellSelection.create(
          view.state.doc,
          cellPos(view, 'b2', 1, 0),
          cellPos(view, 'b2', 2, 1)
        )
      )
    )
    expect(content(await session.call('get_selection', {}))).toBe(
      'The selection is inside block b2.\nThe selected cells follow as plain text: one line for each row, with " | " between two cells.\n\n1 | 2\n3 | 4'
    )
  })
})
