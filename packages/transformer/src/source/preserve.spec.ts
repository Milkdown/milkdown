import { describe, expect, it, vi } from 'vitest'

import type { SerializedSegments } from '../serializer/segments'
import type { DetachedSource, SourceBlock } from './source'

import { preserveSource } from './preserve'

// A source made of parts. A block is `[text, key, requires?]`: the text it
// has in the source, what the serializer writes for it, and the detached
// pieces it needs. A string is the text between two blocks, and
// `{ detach }` is a piece of text with no node, here a link definition.
type Part =
  | string
  | [text: string, key: string, requires?: string[]]
  | { detach: string }

function sourceOf(...parts: Part[]) {
  let source = ''
  const blocks: SourceBlock[] = []
  const detached: DetachedSource[] = []
  const keys: string[] = []
  let tail = 0

  parts.forEach((part) => {
    const from = source.length
    if (typeof part === 'string') {
      source += part
      return
    }
    if (Array.isArray(part)) {
      const [text, key, requires = []] = part
      source += text
      blocks.push({ from, to: source.length, requires })
      keys.push(key)
    } else {
      source += `[${part.detach}]: /url`
      detached.push({ from, to: source.length, id: part.detach })
    }
    tail = source.length
  })

  return { source, blocks, detached, keys, tail }
}

// What the serializer wrote for the document as it is now.
function segmentsOf(...texts: string[]): SerializedSegments {
  return {
    full: `${texts.join('\n\n')}\n`,
    texts,
    keys: texts,
    separators: texts.slice(1).map(() => '\n\n'),
    nodes: null,
  }
}

const accept = () => true

describe('preserveSource', () => {
  const base = sourceOf(
    ['- a', '* a'],
    '\n\n\n',
    ['Title\n===', '# Title'],
    '\n',
    ['text', 'text']
  )

  it('keeps the text of the blocks that did not change', () => {
    const result = preserveSource({
      ...base,
      current: segmentsOf('* a', '# Title', 'text changed'),
      verify: accept,
    })

    expect(result).toBe('- a\n\n\nTitle\n===\n\ntext changed')
  })

  it('keeps what was between two blocks only when both are kept', () => {
    const result = preserveSource({
      ...base,
      current: segmentsOf('* a', '# Changed', 'text'),
      verify: accept,
    })

    expect(result).toBe('- a\n\n# Changed\n\ntext')
  })

  it('writes a new block with the separator of the serializer', () => {
    const current = segmentsOf('* a', 'new', '# Title', 'text')
    current.separators[0] = '\n\n<!---->\n\n'

    const result = preserveSource({ ...base, current, verify: accept })

    expect(result).toBe('- a\n\n<!---->\n\nnew\n\nTitle\n===\ntext')
  })

  it('keeps the start and the end of the source', () => {
    const source = sourceOf('\n\n', ['a', 'a'], '\n\n', ['b', 'b'], '\n\n\n')

    const result = preserveSource({
      ...source,
      current: segmentsOf('a', 'b changed'),
      verify: accept,
    })

    expect(result).toBe('\n\na\n\nb changed\n\n\n')
  })

  it('keeps the text of a block that moved', () => {
    const result = preserveSource({
      ...base,
      current: segmentsOf('text', '* a', '# Title'),
      verify: accept,
    })

    expect(result).toBe('text\n\n- a\n\n\nTitle\n===')
  })

  it('tells the check which blocks it reused', () => {
    const verify = vi.fn(accept)

    preserveSource({
      ...base,
      current: segmentsOf('new', 'text', '* a'),
      verify,
    })

    expect(verify).toHaveBeenCalledWith(
      'new\n\ntext\n\n- a',
      [null, 2, 0],
      false
    )
  })

  it('follows the line endings of the source', () => {
    const source = sourceOf(['- a', '* a'], '\r\n\r\n', ['b', 'b'], '\r\n')

    const result = preserveSource({
      ...source,
      current: segmentsOf('* a', 'b\nc', 'd'),
      verify: accept,
    })

    expect(result).toBe('- a\r\n\r\nb\r\nc\r\n\r\nd\r\n')
  })

  it('ignores the line endings inside a block', () => {
    const source = sourceOf(
      ['```\na\r\nb\n```', '```\na\r\nb\n```'],
      '\n\n',
      ['c', 'c'],
      '\n\n',
      ['d', 'd'],
      '\n'
    )

    const result = preserveSource({
      ...source,
      current: segmentsOf('```\na\r\nb\n```', 'c changed', 'd'),
      verify: accept,
    })

    expect(result).toBe('```\na\r\nb\n```\n\nc changed\n\nd\n')
  })

  it('follows the line endings of a block when nothing is between blocks', () => {
    const source = sourceOf(['a\r\nb', 'a\nb'])

    const result = preserveSource({
      ...source,
      current: segmentsOf('a\nb', 'c'),
      verify: accept,
    })

    expect(result).toBe('a\r\nb\r\n\r\nc')
  })

  describe('blocks with the same text', () => {
    const twins = sourceOf(['---', '***'], '\n\n', ['text', 'text'], '\n\n', [
      '* * *',
      '***',
    ])

    it('takes them in the order of the source', () => {
      const result = preserveSource({
        ...twins,
        current: segmentsOf('***', 'text changed', '***'),
        verify: accept,
      })

      expect(result).toBe('---\n\ntext changed\n\n* * *')
    })

    it('prefers the block that is the same node', () => {
      const verify = vi.fn(accept)

      const result = preserveSource({
        ...twins,
        // The first block was removed. The one that is left is the last.
        current: segmentsOf('text', '***'),
        sameBlock: (index) => [1, 2][index],
        verify,
      })

      expect(result).toBe('text\n\n* * *')
      expect(verify).toHaveBeenCalledWith('text\n\n* * *', [1, 2], false)
    })
  })

  describe('detached pieces', () => {
    const linked = sourceOf(
      ['[a][x]', '[a](/url)', ['x']],
      '\n\n',
      { detach: 'x' },
      '\n\n',
      ['text', 'text'],
      '\n\n',
      { detach: 'unused' },
      '\n'
    )

    it('keeps a piece that a kept block needs', () => {
      const result = preserveSource({
        ...linked,
        current: segmentsOf('[a](/url)', 'text changed'),
        verify: accept,
      })

      // The piece that nothing needs stays where it is.
      expect(result).toBe(
        '[a][x]\n\n[x]: /url\n\ntext changed\n\n[unused]: /url\n'
      )
    })

    it('drops a piece when no kept block needs it', () => {
      const result = preserveSource({
        ...linked,
        current: segmentsOf('[a](/url) changed', 'text'),
        verify: accept,
      })

      expect(result).toBe('[a](/url) changed\n\ntext\n\n[unused]: /url\n')
    })

    it('keeps a piece that no block ever needed next to its neighbor', () => {
      const result = preserveSource({
        ...linked,
        current: segmentsOf('[a](/url)', 'new', 'text'),
        verify: accept,
      })

      expect(result).toBe(
        '[a][x]\n\n[x]: /url\n\nnew\n\ntext\n\n[unused]: /url\n'
      )
    })

    it('puts a piece before the first kept block after it', () => {
      const source = sourceOf(['a', 'a'], '\n\n', { detach: 'x' }, '\n\n', [
        '[b][x]',
        '[b](/url)',
        ['x'],
      ])

      const result = preserveSource({
        ...source,
        current: segmentsOf('a changed', '[b](/url)'),
        verify: accept,
      })

      expect(result).toBe('a changed\n\n[x]: /url\n\n[b][x]')
    })
  })

  describe('the place of a detached piece', () => {
    it('stays after a block that changed', () => {
      const source = sourceOf(
        ['[a][x]', '[a](/url)', ['x']],
        '\n\n',
        ['two', 'two'],
        '\n\n',
        { detach: 'x' },
        '\n'
      )

      const result = preserveSource({
        ...source,
        current: segmentsOf('[a](/url)', 'two changed'),
        verify: accept,
      })

      expect(result).toBe('[a][x]\n\ntwo changed\n\n[x]: /url\n')
    })

    it('stays between a block that changed and the block after it', () => {
      const source = sourceOf(
        ['one', 'one'],
        '\n\n',
        ['two', 'two'],
        '\n\n',
        { detach: 'x' },
        '\n\n',
        ['[a][x]', '[a](/url)', ['x']]
      )

      const result = preserveSource({
        ...source,
        current: segmentsOf('one', 'two changed', '[a](/url)'),
        verify: accept,
      })

      expect(result).toBe('one\n\ntwo changed\n\n[x]: /url\n\n[a][x]')
    })

    it('stays when nothing needs it and the blocks around it changed', () => {
      const source = sourceOf(
        ['one', 'one'],
        '\n\n',
        ['two', 'two'],
        '\n\n',
        { detach: 'unused' },
        '\n'
      )

      const result = preserveSource({
        ...source,
        current: segmentsOf('one', 'two changed'),
        verify: accept,
      })

      expect(result).toBe('one\n\ntwo changed\n\n[unused]: /url\n')
    })

    it('stays when the block before it is removed', () => {
      const source = sourceOf(
        ['one', 'one'],
        '\n\n',
        ['two', 'two'],
        '\n\n',
        { detach: 'unused' },
        '\n\n',
        ['three', 'three']
      )

      const result = preserveSource({
        ...source,
        current: segmentsOf('one', 'three'),
        verify: accept,
      })

      expect(result).toBe('one\n\n[unused]: /url\n\nthree')
    })
  })

  describe('a block with no known place in the source', () => {
    // The second block has no place. Its text is `???` in the source.
    const source = sourceOf(['- a', '* a'], '\n\n???\n\n', ['_c_', '*c*'], '\n')
    const withUnknown = {
      ...source,
      blocks: [source.blocks[0]!, null, source.blocks[1]!],
      keys: ['* a', 'b', '*c*'],
    }

    it('is written by the serializer, and the text around it is not kept', () => {
      const verify = vi.fn(accept)

      const result = preserveSource({
        ...withUnknown,
        current: segmentsOf('* a', 'b', '*c* changed'),
        verify,
      })

      expect(result).toBe('- a\n\nb\n\n*c* changed\n')
      expect(verify).toHaveBeenCalledWith(result, [0, null, null], false)
    })

    it('does not keep the text around a detached piece next to it', () => {
      // The text of the block with no place is `old`, after the piece.
      const parts = sourceOf(
        ['Title\n===', '# Title'],
        '\n\n',
        { detach: 'unused' },
        '\n\nold\n\n',
        ['end', 'end']
      )

      const result = preserveSource({
        ...parts,
        blocks: [parts.blocks[0]!, null, parts.blocks[1]!],
        keys: ['# Title', 'old', 'end'],
        current: segmentsOf('# Title', 'new', 'end'),
        verify: accept,
      })

      expect(result).toBe('Title\n===\n\nnew\n\n[unused]: /url\n\nend')
    })

    it('does not take the text between the blocks around it', () => {
      const result = preserveSource({
        ...withUnknown,
        current: segmentsOf('new', '* a', 'b', '*c*'),
        verify: accept,
      })

      expect(result).toBe('new\n\n- a\n\nb\n\n_c_\n')
    })

    it('keeps only the blank text at the ends when it is first or last', () => {
      const edges = sourceOf('\n', ['_a_', '*a*'], '\n\n???\n\n')
      const result = preserveSource({
        ...edges,
        blocks: [null, edges.blocks[0]!, null],
        keys: ['x', '*a*', 'y'],
        // The source ends after its last block with a known place.
        tail: edges.blocks[0]!.to,
        current: segmentsOf('x', '*a*', 'y changed'),
        verify: accept,
      })

      expect(result).toBe('\nx\n\n_a_\n\ny changed\n\n')
    })

    it('does not count the line endings of its text', () => {
      // The text of the block with no place has many `\n`.
      const parts = sourceOf(
        ['a', 'a'],
        `\r\n\r\n${'x\n'.repeat(10)}\r\n\r\n`,
        ['b', 'b'],
        '\r\n\r\n',
        ['c', 'c'],
        '\r\n'
      )

      const result = preserveSource({
        ...parts,
        blocks: [parts.blocks[0]!, null, parts.blocks[1]!, parts.blocks[2]!],
        keys: ['a', 'x', 'b', 'c'],
        current: segmentsOf('a', 'x', 'b', 'c changed'),
        verify: accept,
      })

      expect(result).toBe('a\r\n\r\nx\r\n\r\nb\r\n\r\nc changed\r\n')
    })
  })

  describe('when the check fails', () => {
    it('serializes the blocks next to a change and tries again', () => {
      const source = sourceOf(
        ['a', 'a'],
        '\n',
        ['- b', '* b'],
        '\n',
        ['- c', '* c'],
        '\n',
        ['d', 'd']
      )
      // The block between the two lists is gone.
      const lists = sourceOf(
        ['a', 'a'],
        '\n',
        ['- b', '* b'],
        '\n',
        ['x', 'x'],
        '\n',
        ['- c', '* c'],
        '\n',
        ['d', 'd']
      )
      const verify = vi.fn(
        (markdown: string) => !markdown.includes('- b\n\n- c')
      )

      const result = preserveSource({
        ...lists,
        current: segmentsOf('a', '* b', '- c', 'd'),
        verify,
      })

      expect(verify).toHaveBeenCalledTimes(2)
      expect(result).toBe('a\n\n* b\n\n- c\n\nd')
      // With nothing removed, every block keeps its text.
      expect(
        preserveSource({
          ...source,
          current: segmentsOf('a', '* b', '* c', 'd changed'),
          verify,
        })
      ).toBe('a\n- b\n- c\n\nd changed')
    })

    it('gives up after the second try', () => {
      const verify = vi.fn(() => false)

      const result = preserveSource({
        ...base,
        current: segmentsOf('* a', 'new', '# Title', 'text'),
        verify,
      })

      expect(result).toBeNull()
      expect(verify).toHaveBeenCalledTimes(2)
    })
  })

  it('has nothing to keep when no block is the same', () => {
    const verify = vi.fn(accept)

    const result = preserveSource({
      ...base,
      current: segmentsOf('all', 'new'),
      verify,
    })

    expect(result).toBeNull()
    expect(verify).not.toHaveBeenCalled()
  })

  it('does not check a result that is what the serializer wrote', () => {
    const source = sourceOf(['a', 'a'], '\n\n', ['b', 'b'], '\n')
    const verify = vi.fn(accept)

    const result = preserveSource({
      ...source,
      current: segmentsOf('a', 'b', 'c'),
      verify,
    })

    expect(result).toBe('a\n\nb\n\nc\n')
    expect(verify).not.toHaveBeenCalled()
  })
})
