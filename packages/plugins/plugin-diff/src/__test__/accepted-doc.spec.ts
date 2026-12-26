import type { Editor } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'

import { computeDocDiff } from '@milkdown/prose'
import { afterAll, describe, expect, it } from 'vitest'

import type { DiffAction } from '../types'
import type { Setup } from './test-utils'

import {
  acceptAllDiffsCmd,
  acceptDiffRangeCmd,
  computeAcceptedDoc,
  diffConfig,
  diffPluginKey,
  getPendingUnits,
  startDiffReviewFromDocCmd,
} from '..'
import { makeCase } from './fuzz-cases'
import {
  call,
  diffStateOf,
  docOf,
  editorPool,
  parse,
  random,
  viewOf,
} from './test-utils'

const pool = editorPool()

afterAll(async () => {
  await pool.destroy()
})

/// Whether two docs are the same, with no regard to the ids of the
/// headings. The editor sets them after each change.
const same = (a: Node, b: Node) =>
  computeDocDiff(a, b, { ignoreAttrs: { heading: ['id'] } }).length === 0

type Path = 'all' | 'chunks' | 'after a reject'

/// Start a review from `original` to `target`, accept it on `path`, and
/// return the doc after the review.
async function review(
  original: string,
  target: (editor: Editor) => Node,
  setup: Setup,
  path: Path,
  seed: number
): Promise<Node> {
  const editor = await pool.load(original, setup)
  expect(call(editor, startDiffReviewFromDocCmd.key, target(editor))).toBe(true)
  expect(diffStateOf(editor)?.active).toBe(true)
  if (path === 'after a reject') {
    // A reject of a range after the end of the target, which has no
    // change. Accept all then applies each unit on its own, as after a
    // real reject.
    const view = viewOf(editor)
    const far = diffStateOf(editor)!.newDoc.content.size + 10
    view.dispatch(
      view.state.tr.setMeta(diffPluginKey, {
        type: 'reject',
        fromB: far,
        toB: far,
      } satisfies DiffAction)
    )
    expect(diffStateOf(editor)!.rejectedRanges).toHaveLength(1)
  }
  if (path === 'chunks') {
    const next = random(seed)
    for (let step = 0; diffStateOf(editor); step++) {
      expect(step).toBeLessThan(100)
      const units = getPendingUnits(diffStateOf(editor)!)
      const unit = units[Math.floor(next() * units.length)]!
      expect(call(editor, acceptDiffRangeCmd.key, unit)).toBe(true)
    }
  } else {
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
  }
  expect(diffStateOf(editor)).toBeNull()
  return docOf(editor)
}

const SETUPS: Array<[string, Setup]> = [
  ['YAML frontmatter', { gfm: true }],
  ['no frontmatter plugin', { gfm: true, frontmatter: false }],
]

describe.each(SETUPS)('computeAcceptedDoc with %s', (_name, setup) => {
  it('gives a target that each accept path applies in the same way', async () => {
    let reviewed = 0
    let complete = 0
    for (let seed = 1; seed <= 60; seed++) {
      const fuzz = makeCase(seed, setup)
      const label = `seed ${seed}: ${JSON.stringify([fuzz.original, fuzz.target])}`
      const editor = await pool.load(fuzz.original, setup)
      const doc = docOf(editor)
      const proposed = parse(editor, fuzz.target)
      const config = editor.ctx.get(diffConfig.key)
      const accepted = computeAcceptedDoc(doc, proposed, config)
      accepted.check()
      if (accepted === doc) continue
      reviewed++
      // The result has each change that the review shows. When each
      // unit applies, it is the proposed doc for the diff.
      const left = computeDocDiff(accepted, proposed, config)
      if (left.length === 0) complete++
      // A second call finds nothing more to apply.
      expect(same(computeAcceptedDoc(doc, accepted, config), accepted)).toBe(
        true
      )
      for (const path of ['all', 'chunks', 'after a reject'] as const) {
        const result = await review(
          fuzz.original,
          () => accepted,
          setup,
          path,
          seed
        )
        expect(same(result, accepted), `${label}, ${path}`).toBe(true)
      }
    }
    expect(reviewed).toBeGreaterThan(40)
    expect(complete).toBeGreaterThan(30)
  })
})

describe('computeAcceptedDoc', () => {
  it('keeps the doc where the diff shows no change', async () => {
    const editor = await pool.load('* a\n* b\n\nM\n\nZ\n', { gfm: true })
    const doc = docOf(editor)
    const proposed = parse(editor, '- a\n- c\n\nM\n\nQ\n')
    expect(proposed.firstChild!.attrs.marker).toBe('-')
    const config = editor.ctx.get(diffConfig.key)
    const accepted = computeAcceptedDoc(doc, proposed, config)
    expect(accepted.firstChild!.attrs.marker).toBe('*')
    expect(accepted.textContent).toBe('acMQ')
    expect(accepted.child(1)).toBe(doc.child(1))
  })

  it('keeps a nested list marker', async () => {
    const editor = await pool.load('> * a\n> * b\n', { gfm: true })
    const doc = docOf(editor)
    const proposed = parse(editor, '> - a\n> - c\n')
    const config = editor.ctx.get(diffConfig.key)
    const accepted = computeAcceptedDoc(doc, proposed, config)
    expect(accepted.firstChild!.firstChild!.attrs.marker).toBe('*')
    expect(accepted.textContent).toBe('ac')
  })

  it('keeps a trailing empty paragraph that the review does not remove', async () => {
    const editor = await pool.load('A\n\n***\n', { gfm: true })
    const loaded = docOf(editor)
    const { schema } = loaded.type
    const doc = loaded.copy(
      loaded.content.addToEnd(schema.nodes.paragraph!.create())
    )
    const proposed = parse(editor, 'X\n\n***\n')
    const config = editor.ctx.get(diffConfig.key)
    const accepted = computeAcceptedDoc(doc, proposed, config)
    expect(accepted.childCount).toBe(3)
    expect(accepted.lastChild!.content.size).toBe(0)
    expect(accepted.textContent).toBe('X')
  })

  it('returns the doc when the diff finds no change', async () => {
    const editor = await pool.load('* a\n', { gfm: true })
    const doc = docOf(editor)
    const proposed = parse(editor, '- a\n')
    const config = editor.ctx.get(diffConfig.key)
    expect(computeAcceptedDoc(doc, proposed, config)).toBe(doc)
  })
})
