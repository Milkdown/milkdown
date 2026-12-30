import { Schema } from '@milkdown/prose/model'
import { expect, it } from 'vitest'

import { rebaseTarget } from '../__internal__/rebase'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*' },
    text: {},
  },
})
const paragraph = (text: string) =>
  schema.node('paragraph', null, text ? schema.text(text) : undefined)
const doc = (...blocks: string[]) =>
  schema.node('doc', null, blocks.map(paragraph))

it('finds a unique review range in repeated blocks', () => {
  const count = 5
  const head = Array<string>(count).fill('A')
  const middle = [...head, 'B']
  const base = doc('Head', ...head, ...middle, 'Tail')
  const incoming = doc('New head', ...head, ...middle, 'New tail')
  const target = doc('Head', ...head, 'Changed', 'Tail')
  const expected = doc('New head', ...head, 'Changed', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})?.eq(expected)).toBe(true)
})

it('rejects overlapping occurrences of the review range', () => {
  const base = doc('Head', 'A', 'A', 'Tail')
  const target = doc('Head', 'Changed', 'Tail')
  const incoming = doc('New head', 'A', 'A', 'A', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})).toBeNull()
})

it('rejects a review whose empty block was replaced by a new empty block', () => {
  const base = doc('Head', '', 'Tail')
  const target = doc('Head', 'Proposal', 'Tail')
  const incoming = doc('Head', 'Typed', 'Tail', '')
  expect(rebaseTarget(base, incoming, target, {})).toBeNull()
})

it('rejects a pure insert when remote changes edit both sides', () => {
  const base = doc('Head', 'Tail')
  const target = doc('Head', 'Proposal', 'Tail')
  const incoming = doc('New head', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})).toBeNull()
})

it('keeps a unique review range with an empty and a nonempty block', () => {
  const base = doc('Head', '', 'Content', 'Tail')
  const target = doc('Head', 'Proposal', 'Tail')
  const incoming = doc('New head', '', 'Content', 'New tail')
  const expected = doc('New head', 'Proposal', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})?.eq(expected)).toBe(true)
})
