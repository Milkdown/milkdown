import type { Change } from '@milkdown/prose/changeset'

import { Schema } from '@milkdown/prose/model'
import { EditorState } from '@milkdown/prose/state'
import { expect, it } from 'vitest'

import type { DiffState } from '../types'

import { applyPendingChanges } from '../diff-commands'

it('applies a range that fits only after two other passes', () => {
  // `x` must be there before `y`, and `y` before `z`. A pass goes from
  // the last range to the first, so each pass applies one range.
  const schema = new Schema({
    nodes: {
      doc: {
        content: '(x sep y sep z) | (x sep y sep) | (x sep sep) | (sep sep)',
      },
      x: {},
      y: {},
      z: {},
      sep: {},
      text: {},
    },
  })
  const node = (name: string) => schema.node(name)
  const doc = schema.node('doc', null, [node('sep'), node('sep')])
  const newDoc = schema.node(
    'doc',
    null,
    ['x', 'sep', 'y', 'sep', 'z'].map(node)
  )
  const insert = (at: number, fromB: number) =>
    ({ fromA: at, toA: at, fromB, toB: fromB + 1 }) as Change
  const diffState: DiffState = {
    newDoc,
    changes: [insert(0, 0), insert(1, 2), insert(2, 4)],
    // A reject of each separator. It rejects no insert, and keeps the
    // inserts apart.
    rejectedRanges: [
      { fromA: 0, toA: 1, fromB: 1, toB: 2 },
      { fromA: 1, toA: 2, fromB: 3, toB: 4 },
    ],
    active: true,
  }
  const { tr } = EditorState.create({ doc })
  expect(applyPendingChanges(tr, diffState)).toBe(0)
  expect(tr.doc.eq(newDoc)).toBe(true)
})
