import type { Node } from '@milkdown/prose/model'

import { Schema } from '@milkdown/prose/model'
import { EditorState } from '@milkdown/prose/state'
import { describe, expect, it, vi } from 'vitest'

import { createBlockRefPlugin } from '../block-refs'
import { getBlocks } from '../tools/context'
import { findWritten } from '../tools/write'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'text*',
      attrs: { id: { default: null } },
    },
    text: {},
  },
})

const p = (text: string, id: string | null = null) =>
  schema.nodes.paragraph!.create({ id }, schema.text(text))

/// The signature of a paragraph without its `id`.
const signature = (node: Node) => `${node.type.name}:${node.textContent}`

/// Insert `nodes` after the first block of a document with the blocks
/// `A` and `B`. Returns the input of `findWritten` for this write.
function insert(nodes: readonly Node[]) {
  const before = EditorState.create({
    doc: schema.nodes.doc!.create(null, [p('A'), p('B')]),
    plugins: [createBlockRefPlugin()],
  })
  const tr = before.tr.insert(before.doc.child(0).nodeSize, nodes)
  const state = before.apply(tr)
  const written: Node[] = []
  for (let i = 0; i < nodes.length; i++) written.push(tr.doc.child(1 + i))
  return { blocks: getBlocks(before), state, written }
}

describe('findWritten', () => {
  it('finds many written blocks by identity in linear time', () => {
    const count = 30000
    const nodes = Array.from({ length: count }, (_, i) => p(`x${i}`))
    const { blocks, state, written } = insert(nodes)
    const spy = vi.fn(signature)
    const begin = performance.now()
    const result = findWritten(blocks, 1, 1, written, state, spy)
    const time = performance.now() - begin
    expect(result.missing).toBe(0)
    expect(result.written).toHaveLength(count)
    expect(result.written[count - 1]!.node).toBe(written[count - 1])
    expect(spy).not.toHaveBeenCalled()
    // A scan of the rest of the range for each block needs about 4.5e8
    // comparisons here. The bound is loose, for a slow machine.
    expect(time).toBeLessThan(250)
  })

  it('computes each signature once when no block is found by identity', () => {
    const count = 3000
    const nodes = Array.from({ length: count }, (_, i) => p(`x${i}`))
    const { blocks, state } = insert(nodes)
    // Nodes that are not in the document and not equal to its blocks,
    // but have the same signature: the signature step finds each one.
    const other = nodes.map((node) => p(node.textContent, 'other'))
    const spy = vi.fn(signature)
    const result = findWritten(blocks, 1, 1, other, state, spy)
    expect(result.missing).toBe(0)
    expect(result.written.map((block) => block.index)).toEqual(
      nodes.map((_, i) => 1 + i)
    )
    // One call for each block of the range, and one for each node.
    expect(spy).toHaveBeenCalledTimes(2 * count)
  })
})
