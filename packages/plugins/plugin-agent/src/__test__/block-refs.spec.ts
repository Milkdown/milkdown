import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { createNodeSignature } from '@milkdown/prose'
import { Fragment, Schema, Slice } from '@milkdown/prose/model'
import { EditorState, TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import { alignBlockRefs } from '../align'
import {
  createBlockRefPlugin,
  getBlockRefAt,
  getBlockRefs,
  resolveBlockRef,
} from '../block-refs'

const schema = new Schema({
  nodes: {
    // The doc can be empty, to test a doc without blocks.
    doc: { content: 'block*' },
    paragraph: { group: 'block', content: 'inline*' },
    bullet_list: { group: 'block', content: 'list_item+' },
    list_item: { content: 'paragraph+' },
    text: { group: 'inline' },
  },
})

function p(text = '') {
  return schema.nodes.paragraph!.create(null, text ? schema.text(text) : null)
}

function list(...items: string[]) {
  return schema.nodes.bullet_list!.create(
    null,
    items.map((item) => schema.nodes.list_item!.create(null, p(item)))
  )
}

function doc(...blocks: Node[]) {
  return schema.nodes.doc!.create(null, blocks)
}

function create(...blocks: Node[]) {
  return EditorState.create({
    doc: doc(...blocks),
    plugins: [createBlockRefPlugin()],
  })
}

function apply(state: EditorState, change: (tr: Transaction) => void) {
  const { tr } = state
  change(tr)
  return state.apply(tr)
}

/// The position before the top-level block at `index`.
function posOf(state: EditorState, index: number) {
  let pos = 0
  for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize
  return pos
}

/// The refs and revs of `state`, as `ref@rev`.
function refs(state: EditorState) {
  return getBlockRefs(state).map(({ ref, rev }) => `${ref}@${rev}`)
}

/// Replace the full document in one step, as y-prosemirror does for a
/// remote change.
function replaceAll(state: EditorState, blocks: readonly Node[]) {
  return apply(state, (tr) =>
    tr.replace(0, tr.doc.content.size, new Slice(Fragment.from(blocks), 0, 0))
  )
}

/// Make new nodes that are equal to `blocks`, but not the same objects.
function copy(blocks: readonly Node[]) {
  return blocks.map((block) => schema.nodeFromJSON(block.toJSON()))
}

describe('block refs', () => {
  it('gives a ref to each top-level block', () => {
    const state = create(p('a'), p('b'), p('c'))
    expect(refs(state)).toEqual(['b1@0', 'b2@0', 'b3@0'])
  })

  it('gives a new ref to an inserted block', () => {
    let state = create(p('a'), p('b'), p('c'))
    state = apply(state, (tr) => tr.insert(posOf(state, 1), p('x')))
    expect(refs(state)).toEqual(['b1@0', 'b4@0', 'b2@0', 'b3@0'])
  })

  it('removes the ref of a deleted block', () => {
    let state = create(p('a'), p('b'), p('c'))
    state = apply(state, (tr) => tr.delete(posOf(state, 1), posOf(state, 2)))
    expect(refs(state)).toEqual(['b1@0', 'b3@0'])
  })

  it('keeps the ref and increases the rev of an edited block', () => {
    let state = create(p('a'), p('b'), p('c'))
    state = apply(state, (tr) => tr.insertText('!', posOf(state, 1) + 2))
    expect(refs(state)).toEqual(['b1@0', 'b2@1', 'b3@0'])
    state = apply(state, (tr) => tr.insertText('?', posOf(state, 1) + 1))
    expect(refs(state)).toEqual(['b1@0', 'b2@2', 'b3@0'])
  })

  it('keeps the ref for the first part of a split block', () => {
    let state = create(p('a'), p('bb'), p('c'))
    state = apply(state, (tr) => tr.split(posOf(state, 1) + 2))
    expect(state.doc.childCount).toBe(4)
    expect(refs(state)).toEqual(['b1@0', 'b2@1', 'b4@0', 'b3@0'])
  })

  it('keeps the ref of the first block of a merge', () => {
    let state = create(p('a'), p('b'), p('c'))
    state = apply(state, (tr) => tr.join(posOf(state, 2)))
    expect(state.doc.childCount).toBe(2)
    expect(refs(state)).toEqual(['b1@0', 'b2@1'])
  })

  it('keeps the ref and the rev of a moved block', () => {
    let state = create(p('a'), p('b'), p('c'))
    const c = state.doc.child(2)
    state = apply(state, (tr) => {
      tr.delete(posOf(state, 2), tr.doc.content.size)
      tr.insert(0, c)
    })
    expect(state.doc.child(0).textContent).toBe('c')
    expect(refs(state)).toEqual(['b3@0', 'b1@0', 'b2@0'])
  })

  describe('full document replace', () => {
    function edited() {
      let state = create(p('a'), p('b'), p('c'))
      state = apply(state, (tr) => tr.insertText('!', posOf(state, 1) + 1))
      state = apply(state, (tr) => tr.insert(posOf(state, 3), p('d')))
      expect(refs(state)).toEqual(['b1@0', 'b2@1', 'b3@0', 'b4@0'])
      return state
    }

    it('keeps all refs and revs when it uses the same nodes again', () => {
      const before = edited()
      const after = replaceAll(before, before.doc.children)
      expect(refs(after)).toEqual(refs(before))
      expect(getBlockRefs(after)).toBe(getBlockRefs(before))
    })

    it('keeps all refs and revs when the new nodes are equal', () => {
      const before = edited()
      const after = replaceAll(before, copy(before.doc.children))
      expect(after.doc.child(0)).not.toBe(before.doc.child(0))
      expect(refs(after)).toEqual(refs(before))
    })

    it('increases only the rev of the changed block', () => {
      const before = edited()
      const blocks = copy(before.doc.children)
      blocks[2] = p('changed')
      const after = replaceAll(before, blocks)
      expect(refs(after)).toEqual(['b1@0', 'b2@1', 'b3@1', 'b4@0'])
    })
  })

  describe('equal blocks', () => {
    it('removes the ref of the deleted block among equal blocks', () => {
      let state = create(p(), p(), p())
      state = apply(state, (tr) => tr.delete(posOf(state, 1), posOf(state, 2)))
      expect(refs(state)).toEqual(['b1@0', 'b3@0'])
    })

    it('uses the node objects first when a full replace deletes one', () => {
      const state = create(p(), p(), p())
      const [first, , last] = state.doc.children
      expect(refs(replaceAll(state, [first!, last!]))).toEqual(['b1@0', 'b3@0'])
    })
  })

  it('never gives a ref again after a delete', () => {
    let state = create(p('a'), p('b'), p('c'))
    state = apply(state, (tr) => tr.delete(posOf(state, 2), posOf(state, 3)))
    expect(refs(state)).toEqual(['b1@0', 'b2@0'])
    state = apply(state, (tr) => tr.insert(posOf(state, 2), p('x')))
    expect(refs(state)).toEqual(['b1@0', 'b2@0', 'b4@0'])
    expect(resolveBlockRef(state, 'b3')).toBeUndefined()
  })

  it('returns the same state when the doc does not change', () => {
    const before = create(p('a'), p('b'))
    const after = apply(before, (tr) => {
      tr.setSelection(TextSelection.create(tr.doc, 4))
    })
    expect(after.selection.from).toBe(4)
    expect(getBlockRefs(after)).toBe(getBlockRefs(before))
  })

  it('gives new refs when the doc becomes empty and gets content again', () => {
    let state = create(p('a'), p('b'))
    state = apply(state, (tr) => tr.delete(0, tr.doc.content.size))
    expect(refs(state)).toEqual([])
    state = apply(state, (tr) => tr.insert(0, [p('a'), p('c')]))
    expect(refs(state)).toEqual(['b3@0', 'b4@0'])
  })

  it('increases the rev of a list when an item changes', () => {
    let state = create(p('a'), list('one', 'two'), p('c'))
    // The end of the text of the second item: the start of the list,
    // the first item, the starts of the item and its paragraph, `two`.
    const pos = posOf(state, 1) + 1 + list('one').child(0).nodeSize + 2 + 3
    state = apply(state, (tr) => tr.insertText('!', pos))
    expect(state.doc.child(1).textContent).toBe('onetwo!')
    expect(refs(state)).toEqual(['b1@0', 'b2@1', 'b3@0'])
  })

  it('keeps the refs when the state is reconfigured', () => {
    const before = create(p('a'), p('b'))
    const after = before.reconfigure({ plugins: before.plugins })
    expect(getBlockRefs(after)).toBe(getBlockRefs(before))
  })

  it('never uses a ref again in a new state with the same plugin', () => {
    const before = create(p('a'), p('b'))
    const after = EditorState.create({
      doc: doc(p('x')),
      plugins: before.plugins,
    })
    expect(refs(after)).toEqual(['b3@0'])
    expect(resolveBlockRef(after, 'b1')).toBeUndefined()
  })

  it('gives each plugin its own counter', () => {
    const one = create(p('a'))
    const two = create(p('a'), p('b'))
    expect(refs(apply(one, (tr) => tr.insert(0, p('x'))))).toEqual([
      'b2@0',
      'b1@0',
    ])
    expect(refs(two)).toEqual(['b1@0', 'b2@0'])
  })
})

describe('read helpers', () => {
  it('resolves a ref to its block', () => {
    let state = create(p('a'), p('bb'), p('c'))
    state = apply(state, (tr) => tr.insertText('!', posOf(state, 1) + 1))
    const resolved = resolveBlockRef(state, 'b2')
    expect(resolved).toEqual({
      index: 1,
      pos: 3,
      node: state.doc.child(1),
      rev: 1,
    })
    expect(state.doc.nodeAt(resolved!.pos)).toBe(resolved!.node)
    expect(resolveBlockRef(state, 'b9')).toBeUndefined()
  })

  it('gets the ref at an index', () => {
    const state = create(p('a'), p('b'))
    expect(getBlockRefAt(state, 1)).toEqual({ ref: 'b2', rev: 0 })
    expect(getBlockRefAt(state, 2)).toBeUndefined()
  })

  it('returns no refs for a state without the plugin', () => {
    const state = EditorState.create({ schema })
    expect(getBlockRefs(state)).toEqual([])
    expect(resolveBlockRef(state, 'b1')).toBeUndefined()
  })
})

describe('alignBlockRefs', () => {
  function align(
    oldChildren: Node[],
    oldEntries: { ref: string; rev: number }[],
    newChildren: Node[]
  ) {
    let next = 10
    return alignBlockRefs(oldChildren, oldEntries, newChildren, {
      allocate: () => `b${next++}`,
      signature: createNodeSignature(),
    })
  }

  it('aligns lists of nodes outside of an editor state', () => {
    const a = p('a')
    const b = p('b')
    const entries = align(
      [a, b],
      [
        { ref: 'b1', rev: 0 },
        { ref: 'b2', rev: 3 },
      ],
      [p('x'), a, p('b!')]
    )
    expect(entries).toEqual([
      { ref: 'b10', rev: 0 },
      { ref: 'b1', rev: 0 },
      { ref: 'b2', rev: 4 },
    ])
  })

  it('pairs the blocks in the gaps between the matched blocks', () => {
    // Edit `a`, delete the first empty block and edit `c` in one step.
    const a = p('a')
    const empty1 = p()
    const b = p('b')
    const empty2 = p()
    const c = p('c')
    const entries = align(
      [a, empty1, b, empty2, c],
      ['b1', 'b2', 'b3', 'b4', 'b5'].map((ref) => ({ ref, rev: 0 })),
      [p('a!'), b, empty2, p('c!')]
    )
    expect(entries).toEqual([
      { ref: 'b1', rev: 1 },
      { ref: 'b3', rev: 0 },
      { ref: 'b4', rev: 0 },
      { ref: 'b5', rev: 1 },
    ])
  })

  it('does not match equal blocks that occur more than once', () => {
    const entries = align(
      [p('x'), p(), p(), p('y')],
      ['b1', 'b2', 'b3', 'b4'].map((ref) => ({ ref, rev: 0 })),
      [p('x!'), p(), p('y!')]
    )
    expect(entries).toEqual([
      { ref: 'b1', rev: 1 },
      { ref: 'b2', rev: 1 },
      { ref: 'b3', rev: 1 },
    ])
  })

  it('throws when the old entries do not match the old nodes', () => {
    expect(() => align([p('a')], [], [])).toThrow(RangeError)
  })
})
