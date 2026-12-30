import type { Node } from '@milkdown/prose/model'

import { Schema } from '@milkdown/prose/model'
import { expect, it } from 'vitest'

import { rebaseTarget } from '../__internal__/rebase'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'text*', group: 'block' },
    blockquote: { content: 'block+', group: 'block' },
    horizontal_rule: { group: 'block' },
    image: { group: 'block', attrs: { src: {} } },
    text: {},
  },
})
const paragraph = (text: string) =>
  schema.node('paragraph', null, text ? schema.text(text) : undefined)
const block = (value: string | Node) =>
  typeof value === 'string' ? paragraph(value) : value
const doc = (...blocks: (string | Node)[]) =>
  schema.node('doc', null, blocks.map(block))
const quote = (value: string | Node) =>
  schema.node('blockquote', null, block(value))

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

it.each([
  ['a blockquote', quote],
  ['nested blockquotes', (text: string) => quote(quote(text))],
])('rejects a replaced empty block in %s', (_, wrap) => {
  const base = doc('Head', wrap(''), 'Tail')
  const target = doc('Head', wrap('Proposal'), 'Tail')
  const incoming = doc('Head', wrap('Typed'), 'Tail', wrap(''))
  expect(rebaseTarget(base, incoming, target, {})).toBeNull()
})

it.each([
  ['a horizontal rule', schema.node('horizontal_rule')],
  ['an image', schema.node('image', { src: 'example.png' })],
])('keeps a unique review range containing %s', (_, leaf) => {
  const original = quote(leaf)
  const base = doc('Head', original, 'Tail')
  const target = doc('Head', 'Proposal', 'Tail')
  const incoming = doc('New head', original, 'New tail')
  const expected = doc('New head', 'Proposal', 'New tail')
  expect(rebaseTarget(base, incoming, target, {})?.eq(expected)).toBe(true)
})
