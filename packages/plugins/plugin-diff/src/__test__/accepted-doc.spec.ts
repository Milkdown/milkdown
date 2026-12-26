import type { Editor } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'

import { computeDocDiff } from '@milkdown/prose'
import { afterAll, describe, expect, it } from 'vitest'

import type { DiffUnit } from '../types'
import type { Setup } from './test-utils'

import {
  acceptAllDiffsCmd,
  acceptDiffRangeCmd,
  clearDiffReviewCmd,
  computeAcceptedDoc,
  diffConfig,
  getPendingUnits,
  rejectDiffRangeCmd,
  startDiffReviewFromDocCmd,
} from '..'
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

const SETUP: Readonly<Setup> = Object.freeze({ gfm: true, frontmatter: false })

/// Whether two docs are the same, with no regard to the ids of the
/// headings. The editor sets them after each change.
const same = (a: Node, b: Node) =>
  computeDocDiff(a, b, { ignoreAttrs: { heading: ['id'] } }).length === 0

const BLOCKS: readonly string[] = Object.freeze([
  '# Title',
  'Alpha text',
  'Beta *em* text',
  'line one\\\nline two',
  '* one\n* two',
  '+ one\n+ two',
  '- one\n- two',
  '- one\n- three',
  '1. first\n2. second',
  '1) first\n2) second',
  '```js\nconst a = 1\n```',
  '> a quote',
  '***',
  '| a | b |\n| - | - |\n| 1 | 2 |',
])

const pick = <T>(next: () => number, list: readonly T[]): T =>
  list[Math.floor(next() * list.length)]!

/// Change a block: another list marker or delimiter, another language of
/// a code block, no hard break, or a longer word.
function edit(next: () => number, block: string): string {
  const roll = next()
  if (roll < 0.2 && /^[*+-] /m.test(block))
    return block.replace(/^[*+-] /gm, `${pick(next, ['*', '+', '-'])} `)
  if (roll < 0.3 && /^\d+[.)] /m.test(block))
    return block.replace(/^(\d+)[.)] /gm, `$1${pick(next, ['.', ')'])} `)
  if (roll < 0.4 && block.startsWith('```js'))
    return block.replace('```js', '```ts')
  if (roll < 0.5 && block.includes('\\\n')) return block.replace('\\\n', ' ')
  const words = Array.from(block.matchAll(/[a-z]{2,}/g))
  if (words.length === 0) return block
  const word = pick(next, words)
  const at = word.index! + word[0].length
  return `${block.slice(0, at)}z${block.slice(at)}`
}

function mutate(next: () => number, blocks: string[]): string[] {
  if (next() < 0.04) return []
  const result: string[] = []
  if (next() < 0.15) result.push(pick(next, BLOCKS))
  for (const block of blocks) {
    const roll = next()
    if (roll < 0.35) result.push(block)
    else if (roll < 0.65) result.push(edit(next, block))
    else if (roll < 0.75) result.push(pick(next, BLOCKS))
    else if (roll < 0.87) continue
    else result.push(block, pick(next, BLOCKS))
  }
  return result
}

/// Put empty paragraphs into `doc` at random: at the start, between
/// blocks, or at the end.
function withEmpties(next: () => number, doc: Node): Node {
  const paragraph = doc.type.schema.nodes.paragraph!
  const children: Node[] = []
  const maybe = () => {
    if (next() < 0.12) children.push(paragraph.create())
  }
  maybe()
  doc.forEach((child) => {
    children.push(child)
    maybe()
  })
  if (children.length === 0) children.push(paragraph.create())
  return doc.type.create(doc.attrs, children)
}

interface Case {
  seed: number
  live: Node
  proposed: Node
}

function makeCase(editor: Editor, seed: number): Case {
  const next = random(seed)
  const blocks = Array.from({ length: 1 + Math.floor(next() * 5) }, () =>
    pick(next, BLOCKS)
  )
  const live = withEmpties(next, parse(editor, blocks.join('\n\n')))
  const proposed = withEmpties(
    next,
    parse(editor, mutate(next, blocks).join('\n\n'))
  )
  return { seed, live, proposed }
}

/// Put `doc` in the editor, with no review.
async function load(doc: Node): Promise<Editor> {
  const editor = await pool.load('', SETUP)
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
  )
  return editor
}

/// The texts that a review from `doc` to `newDoc` shows.
function shownTexts(editor: Editor, doc: Node, newDoc: Node) {
  const config = editor.ctx.get(diffConfig.key)
  return computeDocDiff(doc, newDoc, config).map(
    (c) =>
      `${doc.textBetween(c.fromA, c.toA, '|', '|')} -> ${newDoc.textBetween(c.fromB, c.toB, '|', '|')}`
  )
}

type Failure = { seed: number; property: string }

/// Check the properties of `computeAcceptedDoc` for one case. Return the
/// properties that fail.
async function check(seed: number): Promise<string[]> {
  const failed: string[] = []
  const first = await pool.load('', SETUP)
  const { live, proposed } = makeCase(first, seed)
  const editor = await load(live)
  const doc = docOf(editor)
  const config = editor.ctx.get(diffConfig.key)
  const target = computeAcceptedDoc(doc, proposed, config)
  target.check()
  if (!same(computeAcceptedDoc(doc, target, config), target))
    failed.push('idempotent')
  if (
    computeDocDiff(target, proposed, config).length === 0 &&
    JSON.stringify(shownTexts(editor, doc, target)) !==
      JSON.stringify(shownTexts(editor, doc, proposed))
  )
    failed.push('same changes as the proposal')
  if (target === doc) return failed

  const start = async () => {
    const e = await load(live)
    expect(call(e, startDiffReviewFromDocCmd.key, target)).toBe(true)
    return e
  }

  let e = await start()
  if (!diffStateOf(e)) failed.push('starts')
  else {
    call(e, acceptAllDiffsCmd.key)
    if (diffStateOf(e) || !same(docOf(e), target)) failed.push('accept all')
  }

  e = await start()
  const next = random(seed * 7)
  for (let step = 0; diffStateOf(e) && step < 50; step++) {
    const units = getPendingUnits(diffStateOf(e)!)
    if (!call(e, acceptDiffRangeCmd.key, pick(next, units))) break
  }
  if (diffStateOf(e) || !same(docOf(e), target))
    failed.push('accept each chunk')

  e = await start()
  const units = getPendingUnits(diffStateOf(e)!)
  if (units.length > 1) {
    const unit: DiffUnit = pick(next, units)
    const before = docOf(e)
    const newDoc = diffStateOf(e)!.newDoc
    call(e, rejectDiffRangeCmd.key, unit)
    if (diffStateOf(e)) call(e, acceptAllDiffsCmd.key)
    if (diffStateOf(e)) call(e, clearDiffReviewCmd.key)
    // What is left between the result and the target is the rejected
    // chunk.
    const left = computeDocDiff(docOf(e), target, config)
    const a = left.map((c) => docOf(e).textBetween(c.fromA, c.toA)).join('')
    const b = left.map((c) => target.textBetween(c.fromB, c.toB)).join('')
    // The diff can split the text in another way, or pair equal blocks
    // in another way, so compare the letters that the changes add and
    // take out.
    const net = (out: string, put: string) => {
      const count = new Map<string, number>()
      for (const c of put) count.set(c, (count.get(c) ?? 0) + 1)
      for (const c of out) count.set(c, (count.get(c) ?? 0) - 1)
      return [...count]
        .filter(([, n]) => n !== 0)
        .map(([c, n]) => `${c}${n}`)
        .sort((x, y) => x.localeCompare(y))
        .join()
    }
    if (
      net(a, b) !==
      net(
        before.textBetween(unit.fromA, unit.toA),
        newDoc.textBetween(unit.fromB, unit.toB)
      )
    )
      failed.push('a reject keeps only that chunk')
  }
  return failed
}

/// Review `live` with `computeAcceptedDoc` of `proposed` as the target,
/// and accept it on two paths: accept all, and the accept of each chunk.
/// The first accept takes the chunk at the index `first`, and each next
/// accept takes the first chunk. Return both docs and the target.
async function twoPaths(live: Node, proposed: Node, first = 0) {
  let editor = await load(live)
  const config = editor.ctx.get(diffConfig.key)
  const target = computeAcceptedDoc(docOf(editor), proposed, config)
  expect(call(editor, startDiffReviewFromDocCmd.key, target)).toBe(true)
  call(editor, acceptAllDiffsCmd.key)
  const all = docOf(editor)
  editor = await load(live)
  call(editor, startDiffReviewFromDocCmd.key, target)
  for (let step = 0; diffStateOf(editor) && step < 20; step++) {
    const units = getPendingUnits(diffStateOf(editor)!)
    const unit = (step === 0 ? units[first] : undefined) ?? units[0]!
    if (!call(editor, acceptDiffRangeCmd.key, unit)) break
  }
  return { all, chunks: docOf(editor), target }
}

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

  // Seeds 1 to 240 have no case of a known limit. A run with
  // ACCEPTED_DOC_SEEDS=5000 checks more seeds and reports the failures,
  // each with the known limit that it has.
  it('has its properties for random pairs of documents', async () => {
    for (let seed = 1; seed <= 240; seed++)
      expect(await check(seed), `seed ${seed}`).toEqual([])
  })
})

// The known limits. Each test checks that all accept paths give the
// same document, and fails now. See the docs of `computeAcceptedDoc`.
describe('computeAcceptedDoc: known limits', () => {
  it.fails('a change next to two lists that differ only in the marker', async () => {
    const editor = await pool.load('', SETUP)
    const live = parse(
      editor,
      '## Sub\n\n- one\n- two\n\n+ one\n+ two\n\n3. third\n4. fourth'
    )
    const proposed = parse(editor, '## Subz\n\n- one\n- two\n\n+ one\n+ twoz')
    const { all, chunks } = await twoPaths(live, proposed)
    expect(all.child(1).attrs.marker).toBe('-')
    expect(same(chunks, all)).toBe(true)
  })

  it.fails('an empty paragraph that becomes the last block', async () => {
    const editor = await pool.load('', SETUP)
    const text = parse(editor, 'Alpha text')
    const live = text.copy(
      text.content.addToStart(text.type.schema.nodes.paragraph!.create())
    )
    const proposed = parse(editor, '***')
    // Accept the delete of "Alpha text" first. The empty paragraph is
    // then the last block, and the review does not show its delete.
    const { all, chunks } = await twoPaths(live, proposed, 1)
    expect(same(chunks, all)).toBe(true)
  })
})

/// The known limits of `computeAcceptedDoc`. See its docs.
function knownLimit(seed: number, editor: Editor): string | null {
  const { live, proposed } = makeCase(editor, seed)
  const lists = (doc: Node) => {
    let found = false
    const visit = (node: Node) => {
      let prev: Node | null = null
      node.forEach((child) => {
        if (
          prev &&
          child.type.name.endsWith('_list') &&
          prev.type === child.type
        )
          found = true
        prev = child
        visit(child)
      })
    }
    visit(doc)
    return found
  }
  if (lists(live) || lists(proposed)) return 'adjacent lists'
  // Lists of one type with more than one marker or delimiter, and a
  // change of the number of lists: a split or a join of lists.
  const kinds = (doc: Node) => {
    const found: string[] = []
    doc.descendants((node) => {
      if (node.type.name.endsWith('_list'))
        found.push(
          `${node.type.name}:${node.attrs.marker ?? node.attrs.delimiter}`
        )
    })
    return found
  }
  const before = kinds(live)
  const after = kinds(proposed)
  for (const type of ['bullet_list', 'ordered_list']) {
    const of = (list: string[]) => list.filter((k) => k.startsWith(type))
    const attrs = new Set([...of(before), ...of(after)])
    const [b, c] = [of(before).length, of(after).length]
    if (b !== c && b > 0 && c > 0)
      return attrs.size > 1 ? 'a split or a join of lists' : 'a join of lists'
  }
  let empty = false
  live.forEach((child) => {
    if (child.isTextblock && child.content.size === 0) empty = true
  })
  return empty ? 'empty paragraph' : null
}

// A long run: ACCEPTED_DOC_SEEDS=5000 pnpm vitest run <this file>.
const { process: node } = globalThis as {
  process?: { env: Record<string, string | undefined> }
}
const SEEDS = Number(node?.env.ACCEPTED_DOC_SEEDS ?? 0)

describe.runIf(SEEDS > 0)('computeAcceptedDoc fuzz', () => {
  it('reports the seeds that fail', async () => {
    const failures: Failure[] = []
    for (let seed = 1; seed <= SEEDS; seed++)
      for (const property of await check(seed)) {
        const limit = knownLimit(seed, await pool.load('', SETUP))
        failures.push({ seed, property: `${property}: ${limit}` })
      }
    const counts: Record<string, number> = {}
    for (const f of failures) counts[f.property] = (counts[f.property] ?? 0) + 1
    console.warn(
      'FUZZ',
      JSON.stringify(counts),
      JSON.stringify(failures.filter((f) => /null|idempotent/.test(f.property)))
    )
  }, 600000)
})
