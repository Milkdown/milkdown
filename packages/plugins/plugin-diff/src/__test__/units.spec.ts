import type { Editor } from '@milkdown/core'
import type { Transaction } from '@milkdown/prose/state'

import { editorViewCtx } from '@milkdown/core'
import { undo } from '@milkdown/prose/history'
import { Plugin } from '@milkdown/prose/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Setup } from './test-utils'

import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  acceptableRange,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
} from '..'
import { canApplyRange } from '../units'
import {
  call,
  createEditor,
  diffStateOf,
  docOf,
  markdownOf,
  meaningOf,
} from './test-utils'

const editors: Editor[] = []

// The history groups the changes by time. The clock stands still, and a
// test moves it, so the groups do not depend on time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
})

async function review(original: string, target: string, setup?: Setup) {
  const editor = await createEditor(original, setup)
  editors.push(editor)
  expect(call(editor, startDiffReviewCmd.key, target)).toBe(true)
  return editor
}

const keyOf = (r: { fromA: number; toA: number; fromB: number; toB: number }) =>
  `${r.fromA}-${r.toA}/${r.fromB}-${r.toB}`

const unitsOf = (editor: Editor) => getPendingUnits(diffStateOf(editor)!)

const pendingCount = (editor: Editor) => {
  const state = diffStateOf(editor)
  return state ? getPendingChanges(state).length : 0
}

/// Accept the pending change at `index` again and again, and check the
/// doc after each step. Stop when the review ends, or fail after
/// `limit` steps.
function acceptRepeatedly(
  editor: Editor,
  pick: (count: number) => number,
  limit = 10
) {
  for (let step = 0; step < limit; step++) {
    const count = pendingCount(editor)
    if (count === 0) return
    call(editor, acceptDiffChunkCmd.key, pick(count))
    docOf(editor).check()
  }
  throw new Error(`The review did not end after ${limit} steps`)
}

const FM_TARGET = '---\ntitle: a\n---\n\n# Hello\n\nbody\n'
const AB_TARGET = '---\nt: 1\n---\n\nB\n'

describe('changes that touch a node that must be first', () => {
  it('has the chunks that the reviewer saw', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    const changes = getPendingChanges(diffStateOf(editor)!).map(
      ({ fromA, toA, fromB, toB }) => [fromA, toA, fromB, toB]
    )
    // Delete the paragraph, insert the frontmatter, the heading and the
    // paragraph.
    expect(changes).toEqual([
      [0, 10, 0, 0],
      [10, 10, 0, 10],
      [10, 10, 10, 17],
      [10, 10, 17, 23],
    ])
  })

  it('accepts only the frontmatter chunk', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    expect(call(editor, acceptDiffChunkCmd.key, 1)).toBe(true)
    docOf(editor).check()
    expect(docOf(editor).firstChild!.type.name).toBe('frontmatter')
    // The frontmatter goes with the changes that touch it.
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
    expect(diffStateOf(editor)).toBeNull()
  })

  it('rejects the heading chunk, then accepts all', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    expect(call(editor, rejectDiffChunkCmd.key, 2)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    docOf(editor).check()
    // The heading goes with the frontmatter, so the reject keeps the
    // original doc.
    expect(markdownOf(editor)).toBe('Old text\n')
    expect(diffStateOf(editor)).toBeNull()
  })

  it('accepts from the last chunk, one by one', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    acceptRepeatedly(editor, (count) => count - 1)
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
  })

  it('accepts from the first chunk, one by one', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    acceptRepeatedly(editor, () => 0)
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
  })

  it('accepts all with no rejection', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
  })

  it('accepts the frontmatter chunk that replaces a paragraph', async () => {
    const editor = await review('A\n\nB\n', AB_TARGET)
    expect(call(editor, acceptDiffChunkCmd.key, 1)).toBe(true)
    docOf(editor).check()
    expect(markdownOf(editor)).toBe(meaningOf(editor, AB_TARGET))
  })

  it('accepts from the last chunk when a paragraph goes', async () => {
    const editor = await review('A\n\nB\n', AB_TARGET)
    acceptRepeatedly(editor, (count) => count - 1)
    expect(markdownOf(editor)).toBe(meaningOf(editor, AB_TARGET))
  })

  it('rejects the frontmatter chunk that replaces a paragraph', async () => {
    const editor = await review('A\n\nB\n', AB_TARGET)
    expect(call(editor, rejectDiffChunkCmd.key, 1)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    docOf(editor).check()
    expect(markdownOf(editor)).toBe('A\n\nB\n')
  })
})

describe('a change that a filler block hides', () => {
  // The diff gives two changes that touch: delete the paragraph of the
  // quote, and insert the heading. The replace of the deletion alone
  // adds an empty paragraph, because a quote must have a block. The
  // replace of the heading alone then gives the same doc as before.
  const original = '> hotel fox\n'
  const target = '> # hotel fox\n'

  it('has one unit for the two changes', async () => {
    const editor = await review(original, target, { frontmatter: false })
    expect(getPendingChanges(diffStateOf(editor)!)).toHaveLength(2)
    expect(unitsOf(editor)).toHaveLength(1)
  })

  it.each([0, 1])('accepts the chunk %i and ends the review', async (index) => {
    const editor = await review(original, target, { frontmatter: false })
    const before = docOf(editor)
    expect(call(editor, acceptDiffChunkCmd.key, index)).toBe(true)
    expect(docOf(editor).eq(before)).toBe(false)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(meaningOf(editor, target))
  })

  it('accepts a range that holds only the deletion as the unit', async () => {
    const editor = await review(original, target, { frontmatter: false })
    const deletion = getPendingChanges(diffStateOf(editor)!)[0]!
    expect(deletion.fromB).toBe(deletion.toB)
    expect(call(editor, acceptDiffRangeCmd.key, deletion)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(meaningOf(editor, target))
  })
})

describe('a range that starts at another depth in each doc', () => {
  it.each([
    ['> some text\n', '> ```\n> code\n> ```\n'],
    ['- item one\n', '- ```\n  code\n  ```\n'],
  ])('is not accepted for %j to %j', async (original, target) => {
    const editor = await review(original, target, { frontmatter: false })
    const [unit] = unitsOf(editor)
    const newDoc = diffStateOf(editor)!.newDoc
    // The range of the current doc is inside the quote or the list. The
    // range of the new doc is the whole quote or list.
    const range = {
      fromA: unit!.fromA,
      toA: unit!.toA,
      fromB: 0,
      toB: newDoc.content.size,
    }
    const before = docOf(editor)
    expect(canApplyRange(before, newDoc, range, { filler: true })).toBe(false)
    expect(call(editor, acceptDiffRangeCmd.key, range)).toBe(false)
    expect(docOf(editor).eq(before)).toBe(true)
  })
})

describe('a reject of a unit', () => {
  /// The types of the nodes that the pending changes put in.
  const insertedTypes = (editor: Editor) => {
    const state = diffStateOf(editor)
    if (!state) return []
    return getPendingChanges(state).flatMap((change) => {
      const types: string[] = []
      state.newDoc.nodesBetween(change.fromB, change.toB, (node, pos) => {
        if (pos >= change.fromB && pos + node.nodeSize <= change.toB)
          types.push(node.type.name)
        return !node.isTextblock
      })
      return types
    })
  }

  it('keeps pending a change that the user did not act on', async () => {
    const editor = await review(
      '> alpha\n>\n> bravo\n',
      '> ```\n> alpha\n> ```\n>\n> ## bravo\n',
      { frontmatter: false }
    )
    // Reject the insert of the heading, accept the delete of `bravo`.
    expect(call(editor, rejectDiffChunkCmd.key, 3)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 1)).toBe(true)
    // The code block is still pending, and the heading is not.
    expect(insertedTypes(editor)).toEqual(['code_block'])
    expect(markdownOf(editor)).toBe('> alpha\n')
  })

  it('keeps pending the inserts after the reject of a delete', async () => {
    const editor = await review(
      '> w7 w8\n>\n> w9 w10 w11\n',
      '> # w7 w8\n>\n> ```\n> w9 w10 w11\n> ```\n',
      { frontmatter: false }
    )
    // Reject the delete of the first paragraph, accept the delete of the
    // second one.
    expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(insertedTypes(editor)).toEqual(['heading', 'code_block'])
  })
})

describe('the units of a review', () => {
  it('has one unit for the changes around a new frontmatter', async () => {
    const editor = await review(
      'Old text\n\nKeep\n\nX\n',
      `${FM_TARGET}\nKeep\n\nY\n`
    )
    const units = unitsOf(editor)
    expect(units).toHaveLength(2)
    expect(units[0]!.changes).toHaveLength(4)
    expect(units[1]!.changes).toHaveLength(1)
  })

  it('accepts a range that covers a part of a unit as the whole unit', async () => {
    const editor = await review('Old text\n', FM_TARGET)
    const fm = getPendingChanges(diffStateOf(editor)!)[1]!
    expect(call(editor, acceptDiffRangeCmd.key, fm)).toBe(true)
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
  })

  it('rejects a range that covers a part of a unit as the whole unit', async () => {
    const editor = await review('A\n\nB\n', AB_TARGET)
    const deletion = getPendingChanges(diffStateOf(editor)!)[0]!
    expect(deletion.fromB).toBe(deletion.toB)
    expect(call(editor, rejectDiffRangeCmd.key, deletion)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A\n\nB\n')
  })

  it('joins the tokens of a block that changes its type above 500 blocks', async () => {
    const tail = Array.from({ length: 510 }, (_, i) => `Line ${i}`).join('\n\n')
    const target = `# Title\n\n${tail}\n`
    // No frontmatter plugin: the rule does not depend on a node.
    const editor = await review(`Title\n\n${tail}\n`, target, {
      frontmatter: false,
    })
    // The opening token and the closing token change.
    expect(getPendingChanges(diffStateOf(editor)!)).toHaveLength(2)
    expect(unitsOf(editor)).toHaveLength(1)
    // The accept of the closing token changes the type too.
    expect(call(editor, acceptDiffChunkCmd.key, 1)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(meaningOf(editor, target))
  })
})

describe('the history', () => {
  it('takes back each accept after the review', async () => {
    const original = 'Old text\n\nKeep\n\nX\n'
    const target = `${FM_TARGET}\nKeep\n\nY\n`
    const editor = await createEditor(original, { history: true })
    editors.push(editor)
    call(editor, startDiffReviewCmd.key, target)
    const steps = [markdownOf(editor)]
    // The unit of the frontmatter, then the last change.
    for (const index of [1, 0]) {
      vi.setSystemTime(Date.now() + 1000)
      expect(call(editor, acceptDiffChunkCmd.key, index)).toBe(true)
      docOf(editor).check()
      steps.push(markdownOf(editor))
    }
    expect(diffStateOf(editor)).toBeNull()
    expect(steps).toEqual([
      original,
      meaningOf(editor, `${FM_TARGET}\nKeep\n\nX\n`),
      meaningOf(editor, target),
    ])

    const view = editor.ctx.get(editorViewCtx)
    for (let i = steps.length - 2; i >= 0; i--) {
      expect(undo(view.state, view.dispatch)).toBe(true)
      docOf(editor).check()
      expect(markdownOf(editor)).toBe(steps[i])
    }
  })

  it('takes back an accept after a reject', async () => {
    const original = 'A\n\nB\n\nX\n'
    const editor = await createEditor(original, { history: true })
    editors.push(editor)
    call(editor, startDiffReviewCmd.key, '---\nt: 1\n---\n\nB\n\nY\n')
    // Reject the unit of the frontmatter, accept the last change.
    expect(call(editor, rejectDiffChunkCmd.key, 1)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A\n\nB\n\nY\n')
    const view = editor.ctx.get(editorViewCtx)
    expect(undo(view.state, view.dispatch)).toBe(true)
    expect(markdownOf(editor)).toBe(original)
  })
})

describe('the plugins of the frontmatter', () => {
  const pairs: Array<[string, string, Setup?]> = [
    ['Body\n', '---\nt: 1\n---\n\nBody\n'],
    ['---\nt: 1\n---\n\nBody\n', 'Body\n'],
    ['---\nt: 1\n---\n\nBody\n', '---\nt: 2\n---\n\nBody\n'],
    [
      '---\nt: 1\n---\n\nBody\n',
      '+++\nt: 1\n+++\n\nBody\n',
      { formats: ['yaml', 'toml'] },
    ],
    ['---\nt: 1\n---\n\nBody\n', 't: 1\n\nBody\n'],
    ['Old text\n', FM_TARGET],
    ['A\n\nB\n', AB_TARGET],
  ]

  it.each(pairs)(
    'let the accept of %j to %j apply as it is',
    async (original, target, setup) => {
      for (const accept of [true, false]) {
        const applied: Transaction[] = []
        const editor = await createEditor(original, setup)
        editors.push(editor)
        // Watch each transaction that applies, also an appended one.
        editor.ctx.get(editorViewCtx).updateState(
          editor.ctx.get(editorViewCtx).state.reconfigure({
            plugins: [
              ...editor.ctx.get(editorViewCtx).state.plugins,
              new Plugin({
                state: {
                  init: () => null,
                  apply: (tr) => {
                    applied.push(tr)
                    return null
                  },
                },
              }),
            ],
          })
        )
        call(editor, startDiffReviewCmd.key, target)
        const before = docOf(editor)
        while (diffStateOf(editor)) {
          const count = applied.length
          const key = accept ? acceptDiffChunkCmd.key : rejectDiffChunkCmd.key
          const doc = docOf(editor)
          expect(call(editor, key, 0)).toBe(true)
          // The transaction of the command applied. No plugin refused it,
          // and no other transaction changed the frontmatter.
          const [own, ...others] = applied.slice(count)
          expect(own!.getMeta(diffPluginKey)).toBeTruthy()
          expect(own!.before.eq(doc)).toBe(true)
          expect(own!.docChanged).toBe(accept)
          for (const tr of others) {
            expect(tr.getMeta(diffPluginKey)).toBeUndefined()
            expect(tr.before.firstChild!.eq(tr.doc.firstChild!)).toBe(true)
          }
        }
        docOf(editor).check()
        if (accept) expect(markdownOf(editor)).toBe(meaningOf(editor, target))
        else expect(docOf(editor).eq(before)).toBe(true)
      }
    }
  )
})

describe('a rejected insert', () => {
  /// The index in `getPendingChanges` of the first change of `unit`.
  const indexOf = (editor: Editor, unit: number) =>
    getPendingChanges(diffStateOf(editor)!).indexOf(
      unitsOf(editor)[unit]!.changes[0]!
    )

  // The accept puts content at the point of the rejected insert, so the
  // mapped point moves to the right of it. The next diff puts the insert
  // at the left of it.
  it('stays rejected after an accept next to it', async () => {
    const editor = await review('Alpha\n', '# One\n\nAlpha beta\n\nAlpha\n', {
      frontmatter: false,
    })
    expect(call(editor, rejectDiffChunkCmd.key, indexOf(editor, 0))).toBe(true)
    expect(unitsOf(editor)).toHaveLength(1)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('Alpha beta\n\nAlpha\n')
  })

  it('stays rejected in a quote after an accept after it', async () => {
    const editor = await review(
      '> one\n>\n> two\n>\n> three\n',
      '> one x\n>\n> ```\n> two\n> ```\n>\n> three y\n',
      { frontmatter: false }
    )
    const state = diffStateOf(editor)!
    const code = getPendingChanges(state).findIndex((change) =>
      state.newDoc
        .slice(change.fromB, change.toB)
        .content.textBetween(0, change.toB - change.fromB, '|')
        .includes('two')
    )
    expect(code).toBeGreaterThanOrEqual(0)
    expect(call(editor, rejectDiffChunkCmd.key, code)).toBe(true)
    const last = getPendingChanges(diffStateOf(editor)!).length - 1
    expect(call(editor, acceptDiffChunkCmd.key, last)).toBe(true)
    // Each pending change can still be accepted, and accept all ends the
    // review.
    for (const unit of unitsOf(editor))
      expect(
        acceptableRange(diffStateOf(editor)!, docOf(editor), unit)
      ).not.toBeNull()
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).not.toContain('```')
    expect(markdownOf(editor)).toContain('three y')
  })
})

describe('accept all', () => {
  it('keeps a reject that is before an accept in the doc', async () => {
    const editor = await review(
      'alpha\n\n- [ ] nuq\n\n- [ ] raq siq\n\n- [ ] zeq boq\n',
      'alpha beta gamma delta epsilon zeta eta theta\n\n- [ ] nuq\n- [x] zeq boq\n',
      { frontmatter: false, gfm: true }
    )
    // Keep `raq siq`, and accept the change of the list spread.
    const kept = { fromA: 15, toA: 27, fromB: 55, toB: 56 }
    expect(call(editor, rejectDiffRangeCmd.key, kept)).toBe(true)
    const spread = { fromA: 7, toA: 8, fromB: 47, toB: 48 }
    expect(call(editor, acceptDiffRangeCmd.key, spread)).toBe(true)
    expect(unitsOf(editor).map(keyOf)).toEqual(['6-6/6-46', '21-23/61-63'])
    // Only the change of `alpha` can apply. The other would undo the
    // reject, so the review stays open with it.
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(markdownOf(editor)).toContain('raq siq')
    expect(markdownOf(editor)).toContain('alpha beta gamma')
    expect(unitsOf(editor)).toHaveLength(1)
    // Accept all can do nothing more.
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(false)
  })

  it('has no change for an item that only gets another number', async () => {
    const editor = await review(
      '1. nuq\n2. raq siq\n3. zeq boq\n',
      '1. nuq\n2. zeq boq\n',
      { frontmatter: false }
    )
    expect(unitsOf(editor)).toHaveLength(1)
    expect(call(editor, rejectDiffRangeCmd.key, unitsOf(editor)[0])).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('1. nuq\n2. raq siq\n3. zeq boq\n')
  })

  it('applies the units that can apply, and skips the others', async () => {
    const editor = await review(
      '> para one\n>\n> para two\n',
      '> ```\n> para one\n> ```\n>\n> # para two\n',
      { frontmatter: false }
    )
    // Reject the insert of the code block, and accept the two deletes.
    expect(call(editor, rejectDiffChunkCmd.key, 2)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    // The quote holds a filler paragraph. Its delete cannot apply before
    // the insert of the heading.
    expect(unitsOf(editor)).toHaveLength(2)
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('> # para two\n')
  })
})
