import type { Node } from '@milkdown/prose/model'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  clearDiffReviewCmd,
  diff,
  diffPluginKey,
  getPendingChanges,
  isChangeRejected,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
} from '..'

const editors: Editor[] = []

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
})

/// Make an editor with commonmark and diff, and start a review.
async function review(original: string, target: string) {
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, original))
    .use(commonmark)
    .use(diff)
  await editor.create()
  editors.push(editor)
  expect(call(editor, startDiffReviewCmd.key, target)).toBe(true)
  return editor
}

const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const diffStateOf = (editor: Editor) =>
  diffPluginKey.getState(editor.ctx.get(editorViewCtx).state)
const pendingOf = (editor: Editor) => getPendingChanges(diffStateOf(editor)!)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())

describe('a rejected deletion', () => {
  it('keeps the deleted block', async () => {
    const editor = await review('A\n\nB\n', 'A\n')
    expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    // Nothing is pending after the reject, so the review ends.
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A\n\nB\n')
  })

  it('stores the rejected deletion once, with its deleted range', async () => {
    const editor = await review('A\n\nB\n\nC\n', 'A\n\nC\n\nD\n')
    const [deletion] = pendingOf(editor)
    expect(deletion!.fromB).toBe(deletion!.toB)
    expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(editor)!.rejectedRanges).toEqual([
      {
        fromA: deletion!.fromA,
        toA: deletion!.toA,
        fromB: deletion!.fromB,
        toB: deletion!.toB,
      },
    ])
  })

  it('keeps the deleted block when the rest is accepted', async () => {
    const editor = await review('A\n\nB\n\nC\n', 'A\n\nC\n\nD\n')
    expect(pendingOf(editor)).toHaveLength(2)
    expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(markdownOf(editor)).toBe('A\n\nB\n\nC\n\nD\n')
  })

  it('keeps only the rejected one of two deletions at the same place', async () => {
    const editor = await review('A\n\nB\n\nC\n\nD\n', 'A\n\nD\n')
    const changes = pendingOf(editor)
    expect(changes).toHaveLength(2)
    expect(changes[0]!.fromB).toBe(changes[1]!.fromB)
    expect(call(editor, rejectDiffChunkCmd.key, 1)).toBe(true)
    expect(pendingOf(editor)).toHaveLength(1)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(markdownOf(editor)).toBe('A\n\nC\n\nD\n')
  })

  it('stays rejected when an accept before it moves it', async () => {
    const editor = await review('A\n\nB\n\nC\n', 'A longer text\n\nC\n')
    // The text of `A` changes, and `B` goes.
    const changes = pendingOf(editor)
    expect(changes).toHaveLength(2)
    expect(changes[1]!.fromB).toBe(changes[1]!.toB)
    expect(call(editor, rejectDiffChunkCmd.key, 1)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A longer text\n\nB\n\nC\n')
  })

  it('is rejected by a range that has it at its edge', async () => {
    // The heading goes, and a paragraph comes in its place: a deletion
    // and an insert that touch.
    const editor = await review('A\n\n# B\n\nC\n', 'A\n\nX\n\nC\n')
    const [deletion, insert] = pendingOf(editor)
    expect(deletion!.fromB).toBe(deletion!.toB)
    expect(deletion!.fromB).toBe(insert!.fromB)
    const range = {
      fromA: deletion!.fromA,
      toA: insert!.toA,
      fromB: insert!.fromB,
      toB: insert!.toB,
    }
    expect(call(editor, rejectDiffRangeCmd.key, range)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A\n\n# B\n\nC\n')
  })

  it('stores a range once, with its range of the current doc', async () => {
    const editor = await review('A\n\n# B\n\nC\n\nD\n', 'A\n\nX\n\nC\n')
    const [deletion, insert] = pendingOf(editor)
    const range = {
      fromA: deletion!.fromA,
      toA: insert!.toA,
      fromB: insert!.fromB,
      toB: insert!.toB,
    }
    expect(call(editor, rejectDiffRangeCmd.key, range)).toBe(true)
    // The range, and each change of each unit that it rejects.
    const stored = [range, ...[deletion!, insert!].map(keyOf)]
    const keys = () =>
      diffStateOf(editor)!.rejectedRanges.map((r, i) =>
        i === 0 ? r : keyOf(r as Required<typeof r>)
      )
    expect(keys()).toEqual(stored)
    // A second reject of the same range adds nothing.
    expect(call(editor, rejectDiffRangeCmd.key, range)).toBe(true)
    expect(keys()).toEqual(stored)
  })

  it('stores a deletion that a range rejects twice once', async () => {
    const editor = await review('A\n\nB\n\nC\n', 'A\n\nC\n\nD\n')
    const [deletion] = pendingOf(editor)
    expect(deletion!.fromB).toBe(deletion!.toB)
    expect(call(editor, rejectDiffRangeCmd.key, deletion)).toBe(true)
    expect(call(editor, rejectDiffRangeCmd.key, deletion)).toBe(true)
    expect(diffStateOf(editor)!.rejectedRanges).toHaveLength(1)
  })
})

const keyOf = (c: { fromA: number; toA: number; fromB: number; toB: number }) =>
  `${c.fromA}-${c.toA}/${c.fromB}-${c.toB}`

/// Call `key` with the index of the pending change `range`.
function callOn(editor: Editor, key: any, range: string): boolean {
  const index = pendingOf(editor).map(keyOf).indexOf(range)
  expect(index, range).toBeGreaterThanOrEqual(0)
  return call(editor, key, index)
}

describe('isChangeRejected', () => {
  const deletion = { fromA: 0, toA: 10, fromB: 3, toB: 3 }

  it('rejects a deletion that shares content with a rejected range', () => {
    expect(
      isChangeRejected(deletion, [{ fromA: 8, toA: 12, fromB: 0, toB: 0 }])
    ).toBe(true)
  })

  it('does not reject a deletion over an empty rejected range', () => {
    // A rejected insert keeps no content of the current doc.
    expect(
      isChangeRejected(deletion, [{ fromA: 5, toA: 5, fromB: 1, toB: 4 }])
    ).toBe(false)
  })

  it('does not reject a deletion that only touches a rejected range', () => {
    expect(
      isChangeRejected(deletion, [{ fromA: 10, toA: 14, fromB: 3, toB: 3 }])
    ).toBe(false)
  })
})

describe('a rejected deletion after other accepts', () => {
  const original =
    'Intro text\n\n- mike delta\n\n  papa lima\n\n- oscar kilo\n\n- bravo alpha\n'
  const target = 'Intro text changed\n\n- mike delta\n\n  papa lima\n'

  it('stays rejected when the next diff splits it', async () => {
    const editor = await review(original, target)
    expect(pendingOf(editor).map(keyOf)).toEqual([
      '11-11/11-19',
      '12-13/20-21',
      '35-64/43-43',
    ])
    expect(callOn(editor, rejectDiffChunkCmd.key, '35-64/43-43')).toBe(true)
    expect(callOn(editor, acceptDiffChunkCmd.key, '11-11/11-19')).toBe(true)
    expect(callOn(editor, acceptDiffChunkCmd.key, '20-21/20-21')).toBe(true)
    // The next diff splits the deletion in two. Both stay rejected, so
    // the review ends. The accepted list chunk makes the list tight.
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(
      'Intro text changed\n\n- mike delta\n\n  papa lima\n- oscar kilo\n- bravo alpha\n'
    )
  })
})

/// A deterministic source of numbers from 0 to 1.
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const BLOCKS = [
  'alpha bravo',
  'charlie delta echo',
  '# foxtrot',
  '- golf\n- hotel',
  '- india\n\n  juliet kilo\n\n- lima',
  '- mike\n  - november\n  - oscar',
  '1. papa\n2. quebec',
  '> romeo sierra',
  '> - tango\n> - uniform',
  '```\nvictor\n```',
]

const pick = <T>(next: () => number, list: readonly T[]) =>
  list[Math.floor(next() * list.length)]!

/// Make a pair of docs: the target keeps, edits, replaces, drops or
/// adds blocks of the original.
function makePair(seed: number): [string, string] {
  const next = random(seed)
  const blocks = Array.from({ length: 2 + Math.floor(next() * 4) }, () =>
    pick(next, BLOCKS)
  )
  const target: string[] = []
  for (const block of blocks) {
    const roll = next()
    if (roll < 0.35) target.push(block)
    else if (roll < 0.55) target.push(block.replace(/[a-z]+/, 'zulu'))
    else if (roll < 0.7) target.push(pick(next, BLOCKS))
    else if (roll < 0.85) continue
    else target.push(block, pick(next, BLOCKS))
  }
  if (target.length === 0) target.push(pick(next, BLOCKS))
  return [`${blocks.join('\n\n')}\n`, `${target.join('\n\n')}\n`]
}

/// The texts of the textblocks of `doc` that are all in `from..to`.
function textsIn(
  doc: Node,
  from: number,
  to: number,
  skip: (pos: number) => boolean = () => false
): string[] {
  const texts: string[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (pos >= from && pos + node.nodeSize <= to && !skip(pos))
      texts.push(node.textContent)
    return false
  })
  return texts
}

/// The texts of the textblocks in `from..to` that no earlier reject
/// kept, so that a text that two rejects keep counts once.
function newlyKept(editor: Editor, from: number, to: number): string[] {
  const doc = editor.ctx.get(editorViewCtx).state.doc
  const ranges = diffStateOf(editor)!.rejectedRanges
  return textsIn(doc, from, to, (pos) =>
    ranges.some(
      (r) => r.fromA != null && r.toA != null && r.fromA <= pos && pos < r.toA
    )
  )
}

const countOf = (list: readonly string[]) => {
  const counts = new Map<string, number>()
  for (const item of list) counts.set(item, (counts.get(item) ?? 0) + 1)
  return counts
}

describe('fuzz: a reject keeps its content', () => {
  it('keeps the content after the accepts of other chunks and accept all', async () => {
    // One editor for all pairs: it is much faster than a new editor for
    // each pair.
    const editor = await review('A\n', 'A\n')
    const view = editor.ctx.get(editorViewCtx)
    for (let seed = 1; seed <= 330; seed++) {
      const [original, target] = makePair(seed)
      call(editor, clearDiffReviewCmd.key)
      const parsed = editor.ctx.get(parserCtx)(original)
      view.dispatch(
        view.state.tr.replaceWith(
          0,
          view.state.doc.content.size,
          parsed.content
        )
      )
      expect(call(editor, startDiffReviewCmd.key, target)).toBe(true)
      const next = random(seed * 7)
      const kept: string[] = []
      const label = `seed ${seed}: ${JSON.stringify([original, target])}`
      const limit = 3 * (diffStateOf(editor)?.changes.length ?? 0) + 3
      for (let step = 0; diffStateOf(editor) && step < limit; step++) {
        const pending = pendingOf(editor)
        const index = Math.floor(next() * pending.length)
        const change = pending[index]!
        const roll = next()
        if (roll < 0.4) {
          const after = pending[index + 1]
          // Reject the change, or a range of it and the change after it.
          if (after && after.fromA === change.toA && next() < 0.5) {
            const range = {
              fromA: change.fromA,
              toA: after.toA,
              fromB: change.fromB,
              toB: after.toB,
            }
            kept.push(...newlyKept(editor, range.fromA, range.toA))
            expect(call(editor, rejectDiffRangeCmd.key, range)).toBe(true)
          } else {
            kept.push(...newlyKept(editor, change.fromA, change.toA))
            expect(call(editor, rejectDiffChunkCmd.key, index)).toBe(true)
          }
        } else if (roll < 0.9) {
          call(editor, acceptDiffChunkCmd.key, index)
        } else {
          call(editor, acceptAllDiffsCmd.key)
        }
      }
      if (diffStateOf(editor)) call(editor, acceptAllDiffsCmd.key)
      const doc = editor.ctx.get(editorViewCtx).state.doc
      doc.check()
      const final = countOf(textsIn(doc, 0, doc.content.size))
      for (const [text, count] of countOf(kept))
        expect(
          final.get(text) ?? 0,
          `${label}: ${text}`
        ).toBeGreaterThanOrEqual(count)
    }
  })
})
