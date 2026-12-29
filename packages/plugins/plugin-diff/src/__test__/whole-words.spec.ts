import { computeDocDiff } from '@milkdown/prose'
import { afterAll, describe, expect, it } from 'vitest'

import type { DiffRange } from '../types'

import {
  acceptDiffChunkCmd,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
} from '../diff-commands'
import { getPendingChanges } from '../diff-plugin'
import { call, diffStateOf, docOf, editorPool, markdownOf } from './test-utils'

const pool = editorPool()

afterAll(async () => {
  await pool.destroy()
})

/// Start a review, and give the deleted and the inserted text of each
/// change.
async function review(original: string, target: string) {
  const editor = await pool.load(original)
  expect(call(editor, startDiffReviewCmd.key, target)).toBe(true)
  const doc = docOf(editor)
  const state = diffStateOf(editor)!
  const changes = getPendingChanges(state).map((c) => [
    doc.textBetween(c.fromA, c.toA, '|'),
    state.newDoc.textBetween(c.fromB, c.toB, '|'),
  ])
  return { editor, changes }
}

const keyOf = ({ fromA, toA, fromB, toB }: DiffRange) =>
  `${fromA}-${toA}/${fromB}-${toB}`

describe('the changes of a review cover whole words', () => {
  it.each<[name: string, before: string, after: string, string[][]]>([
    [
      'words with shared letters',
      'The cost of copying the data exceeds the gain.',
      'Copying the data costs more than the gain.',
      [
        ['The cost of copying', 'Copying'],
        ['exceeds', 'costs more than'],
      ],
    ],
    [
      'Japanese, which has no spaces between words',
      'この関数の性能が悪いので、少し最適化します。',
      'このメソッドの性能が悪いので、少し改善します。',
      [
        ['関数', 'メソッド'],
        ['最適化', '改善'],
      ],
    ],
    [
      'a Latin word in Japanese text',
      '今日はReactを使います',
      '今日はPreactを使います',
      [['React', 'Preact']],
    ],
    ['one character', 'a cat sat', 'a bat sat', [['c', 'b']]],
    ['only added letters', 'one word here', 'one words here', [['', 's']]],
  ])('%s', async (_name, before, after, expected) => {
    expect((await review(before, after)).changes).toEqual(expected)
  })

  it('does not join the changes of two blocks', async () => {
    const { changes } = await review(
      'First matrices\n\nSecond copying\n',
      'First images\n\nSecond Coping\n'
    )
    expect(changes).toEqual([
      ['matrices', 'images'],
      ['copying', 'Coping'],
    ])
  })

  it('keeps changes of whole blocks as the diff gives them', async () => {
    const { editor } = await review('A\n\nB\n', '---\nt: 1\n---\n\nB\n')
    const state = diffStateOf(editor)!
    expect(state.changes.length).toBeGreaterThan(1)
    expect(state.changes.map(keyOf)).toEqual(
      computeDocDiff(docOf(editor), state.newDoc).map(keyOf)
    )
  })

  it('does not make changes that overlap', async () => {
    // `simplifyChanges` expands the last change over the deletion before
    // it.
    const { editor } = await review("aa  a 'a-\u65e5", "b' aa  a'aba'a-c\u65e5")
    const { changes, newDoc } = diffStateOf(editor)!
    changes.slice(1).forEach((change, i) => {
      expect(change.fromA).toBeGreaterThanOrEqual(changes[i]!.toA)
      expect(change.fromB).toBeGreaterThanOrEqual(changes[i]!.toB)
    })
    while (diffStateOf(editor))
      expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(docOf(editor).textContent).toBe(newDoc.textContent)
  })

  it('accepts one word and rejects another one', async () => {
    const { editor } = await review(
      'The cost of copying the data exceeds the gain.',
      'Copying the data costs more than the gain.'
    )
    expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(
      'The cost of copying the data costs more than the gain.\n'
    )
  })
})
