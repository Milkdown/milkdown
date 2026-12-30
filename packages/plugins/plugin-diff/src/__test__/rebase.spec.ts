import { Node, Schema } from '@milkdown/prose/model'
import { expect, it, vi } from 'vitest'

import { rebaseTarget } from '../__internal__/rebase'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*' },
    text: {},
  },
})
const paragraph = (text: string) =>
  schema.node('paragraph', null, schema.text(text))
const doc = (...blocks: string[]) =>
  schema.node('doc', null, blocks.map(paragraph))

it('finds a unique review range in repeated blocks without quadratic work', () => {
  const count = 500
  const head = Array<string>(count).fill('A')
  const middle = [...head, 'B']
  const base = doc('Head', ...head, ...middle, 'Tail')
  const incoming = doc('New head', ...head, ...middle, 'New tail')
  const target = doc('Head', ...head, 'Changed', 'Tail')
  const expected = doc('New head', ...head, 'Changed', 'New tail')
  const compare = vi.spyOn(Node.prototype, 'eq')
  let result: Node | null
  let comparisons: number
  try {
    result = rebaseTarget(base, incoming, target, {})
    comparisons = compare.mock.calls.length
  } finally {
    compare.mockRestore()
  }
  expect(result?.eq(expected)).toBe(true)
  expect(comparisons).toBeLessThan(30 * count)
})

it('rejects overlapping occurrences of the review range', () => {
  const base = doc('Head', 'A', 'A', 'Tail')
  const target = doc('Head', 'Changed', 'Tail')
  const incoming = doc('New head', 'A', 'A', 'A', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})).toBeNull()
})
