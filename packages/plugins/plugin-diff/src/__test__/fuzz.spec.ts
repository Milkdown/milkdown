import type { Editor } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'

import { computeDocDiff } from '@milkdown/prose'
import { Transform } from '@milkdown/prose/transform'
import { afterAll, describe, expect, it } from 'vitest'

import type { DiffRange, DiffUnit } from '../types'
import type { FuzzCase, FuzzMode } from './fuzz-cases'
import type { Setup } from './test-utils'

import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  acceptableRange,
  getPendingChanges,
  getPendingUnits,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
} from '..'
import { canApplyRange, undoesReject } from '../units'
import { PARENT_CHUNKS } from './fixtures/parent-chunks'
import { makeCase, MODES } from './fuzz-cases'
import {
  call,
  diffStateOf,
  docOf,
  editorPool,
  markdownOf,
  meaningOf,
  random,
} from './test-utils'

const pool = editorPool()

afterAll(async () => {
  await pool.destroy()
})

const keyOf = ({ fromA, toA, fromB, toB }: DiffRange) =>
  `${fromA}-${toA}/${fromB}-${toB}`

const IGNORE = { ignoreAttrs: { heading: ['id'] } }

/// Whether two docs are the same, with no regard to the ids of the
/// headings. The editor sets them when the review ends.
const same = (a: Node, b: Node) => computeDocDiff(a, b, IGNORE).length === 0

/// The words of `doc` from `from` to `to`, each with the type of its
/// textblock and its marks, as `type|marks|word`. A word that the range
/// cuts is not in the result. A frontmatter that becomes a paragraph
/// thus gives other entries.
function wordsOf(doc: Node, from: number, to: number): string[] {
  const words: string[] = []
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!node.isText || !parent) return
    const text = node.text!
    const start = Math.max(from, pos) - pos
    const end = Math.min(to, pos + text.length) - pos
    const parts = text.slice(start, end).split(/\s+/)
    if (start > 0 && /\S/.test(text[start - 1]!)) parts.shift()
    if (end < text.length && /\S/.test(text[end]!)) parts.pop()
    const marks = node.marks.map((mark) => mark.type.name).join(',')
    for (const word of parts)
      if (word) words.push(`${parent.type.name}|${marks}|${word}`)
  })
  return words
}

/// The content that a change takes out and puts in, so that a change can
/// be found again after the positions move.
const contentOf = (doc: Node, newDoc: Node, change: DiffRange) =>
  `${doc.textBetween(change.fromA, change.toA, '|', '|')} -> ${newDoc.textBetween(change.fromB, change.toB, '|', '|')}`

const unitsOf = (editor: Editor): DiffUnit[] => {
  const state = diffStateOf(editor)
  return state ? getPendingUnits(state) : []
}

interface Choice {
  unit: DiffUnit
  accept: boolean
  /// Accept all that is pending, instead of one unit.
  all?: boolean
  /// Call the command that takes an index, with this index.
  index?: number
}

type Chooser = (units: DiffUnit[], editor: Editor) => Choice

const indexOf = (editor: Editor, unit: DiffUnit, member = 0) =>
  getPendingChanges(diffStateOf(editor)!).indexOf(unit.changes[member]!)

/// Pick a unit and an action at random. Use the chunk command with the
/// index of a random change of the unit, or the range command. `first`
/// and `last` accept the first or the last unit.
function unitChooser(seed: number, mode: FuzzMode): Chooser {
  const next = random(seed)
  return (units, editor) => {
    if (mode === 'first')
      return {
        unit: units[0]!,
        accept: true,
        index: indexOf(editor, units[0]!),
      }
    if (mode === 'last') return { unit: units.at(-1)!, accept: true }
    const unit = units[Math.floor(next() * units.length)]!
    const accept = mode === 'accept' || (mode === 'mixed' && next() < 0.5)
    if (mode === 'mixed' && next() < 0.1) return { unit, accept, all: true }
    if (next() < 0.5) return { unit, accept }
    const member = Math.floor(next() * unit.changes.length)
    return { unit, accept, index: indexOf(editor, unit, member) }
  }
}

interface RunResult {
  /// The units before each step.
  steps: string[]
  /// The number of steps on a unit of more than one change.
  grouped: number
}

/// Review `fuzz` with the choices of `chooser`, and check each step.
async function run(
  fuzz: FuzzCase,
  mode: FuzzMode,
  chooser: Chooser
): Promise<RunResult> {
  const editor = await pool.load(fuzz.original, fuzz.setup)
  const steps: string[] = []
  let grouped = 0
  const label = `seed ${fuzz.seed}, ${mode}`
  const original = docOf(editor)
  expect(call(editor, startDiffReviewCmd.key, fuzz.target)).toBe(true)
  // A review with no change does not start.
  if (!diffStateOf(editor)) {
    expect(markdownOf(editor)).toBe(meaningOf(editor, fuzz.target))
    return { steps, grouped }
  }
  const newDoc = diffStateOf(editor)!.newDoc
  const kept: string[] = []
  // The ranges of newDoc of the changes with content that the run
  // rejected. NewDoc does not change, so the range names the change. The
  // text of a deletion can be in the doc more than once, so it names no
  // change. The fuzz of `reject-deletion.spec.ts` checks the deletions.
  const rejected = new Set<string>()
  const rejectedKey = (change: DiffRange) => `${change.fromB}-${change.toB}`
  // The diff after an accept can split the rest of the changes in
  // another way, so a review can take more steps than it has changes at
  // the start. Each accept changes the doc and puts content of the
  // target in its place, so the review still ends.
  const limit = 2 * getPendingChanges(diffStateOf(editor)!).length + 2

  // A change that the run rejected never becomes pending again.
  const checkRejected = () => {
    const after = diffStateOf(editor)
    if (!after) return
    for (const change of getPendingChanges(after))
      expect(rejected.has(rejectedKey(change)), label).toBe(false)
  }

  for (let step = 0; diffStateOf(editor); step++) {
    expect(step, `${label}: the review ends`).toBeLessThan(limit)
    const units = unitsOf(editor)
    expect(units.length).toBeGreaterThan(0)
    steps.push(units.map(keyOf).join(' '))
    const before = docOf(editor)
    const state = diffStateOf(editor)!
    const pendingBefore = getPendingChanges(state)
    const choice = chooser(units, editor)
    const { unit } = choice
    if (unit.changes.length > 1) grouped++

    // An accept never undoes a reject. When it would, it returns
    // `false`, and the run rejects the unit instead.
    let accept = choice.accept
    if (choice.all) {
      if (call(editor, acceptAllDiffsCmd.key)) {
        expect(docOf(editor).eq(before), label).toBe(false)
        docOf(editor).check()
        const after = diffStateOf(editor)
        if (!after) {
          for (const u of units) kept.push(...wordsOf(newDoc, u.fromB, u.toB))
          break
        }
        // Accept all skips only the units that cannot apply.
        for (const u of getPendingUnits(after))
          expect(acceptableRange(after, docOf(editor), u), label).toBeNull()
        checkRejected()
        continue
      }
      expect(docOf(editor).eq(before), label).toBe(true)
      accept = false
    } else if (accept && undoesReject(unit, state.rejectedRanges)) {
      expect(call(editor, acceptDiffRangeCmd.key, unit), label).toBe(false)
      expect(docOf(editor).eq(before), label).toBe(true)
      accept = false
    }

    if (accept) {
      // The unit goes in its place as it is in the target.
      expect(canApplyRange(before, newDoc, unit, { filler: true }), label).toBe(
        true
      )
      const done =
        choice.index == null
          ? call(editor, acceptDiffRangeCmd.key, unit)
          : call(editor, acceptDiffChunkCmd.key, choice.index)
      expect(done, label).toBe(true)
      // An accept that returns `true` changes the doc.
      expect(docOf(editor).eq(before), label).toBe(false)
      const expected = new Transform(before).replace(
        unit.fromA,
        unit.toA,
        newDoc.slice(unit.fromB, unit.toB)
      ).doc
      expect(same(docOf(editor), expected), label).toBe(true)
      kept.push(...wordsOf(newDoc, unit.fromB, unit.toB))
      // A pending change apart from the unit stays pending.
      const after = diffStateOf(editor)
      const pendingAfter = after
        ? getPendingChanges(after).map((c) =>
            contentOf(docOf(editor), newDoc, c)
          )
        : []
      for (const change of pendingBefore) {
        if (change.toA >= unit.fromA && change.fromA <= unit.toA) continue
        expect(pendingAfter, label).toContain(contentOf(before, newDoc, change))
      }
    } else {
      const done =
        choice.index == null || choice.all
          ? call(editor, rejectDiffRangeCmd.key, unit)
          : call(editor, rejectDiffChunkCmd.key, choice.index)
      expect(done, label).toBe(true)
      expect(docOf(editor).eq(before)).toBe(true)
      // The reject takes out the changes of the unit, and no other.
      const after = diffStateOf(editor)
      const pending = after ? getPendingChanges(after).map(keyOf) : []
      expect(pending, label).toEqual(
        pendingBefore
          .filter((change) => !unit.changes.includes(change))
          .map(keyOf)
      )
      kept.push(...wordsOf(before, unit.fromA, unit.toA))
      for (const change of unit.changes)
        if (change.fromB < change.toB) rejected.add(rejectedKey(change))
    }
    docOf(editor).check()
    checkRejected()
  }

  const final = docOf(editor)
  final.check()
  if (mode === 'reject') {
    expect(markdownOf(editor), label).toBe(meaningOf(editor, fuzz.original))
    expect(same(final, original)).toBe(true)
  } else if (mode !== 'mixed') {
    expect(markdownOf(editor), label).toBe(meaningOf(editor, fuzz.target))
  }
  // No word gets lost, and each word keeps its textblock and its marks.
  const words = new Set(wordsOf(final, 0, final.content.size))
  for (const word of kept) expect(words, label).toContain(word)
  return { steps, grouped }
}

const SETUPS: Array<[string, Setup, number]> = [
  ['YAML frontmatter', { gfm: true }, 24],
  ['YAML and TOML frontmatter', { gfm: true, formats: ['yaml', 'toml'] }, 16],
  ['no frontmatter plugin', { gfm: true, frontmatter: false }, 20],
]

describe.each(SETUPS)('fuzz with %s', (_name, setup, count) => {
  it.each(MODES)('reviews random pairs: %s', async (mode) => {
    let grouped = 0
    for (let seed = 1; seed <= count; seed++) {
      const fuzz = makeCase(seed, setup)
      const chooser = unitChooser(seed * 17 + MODES.indexOf(mode), mode)
      grouped += (await run(fuzz, mode, chooser)).grouped
    }
    // The pairs have units of more than one change.
    expect(grouped).toBeGreaterThan(0)
  })
})

describe('fuzz with documents above 500 blocks', () => {
  // Above 500 children, the diff compares the tokens of the whole doc.
  const tail = Array.from({ length: 502 }, (_, i) => `Line ${i}`).join('\n\n')
  // No gfm here: it makes the parse of a large doc slower.
  const pairs: Array<[string, string, Setup]> = [
    ['Old text\n', '---\ntitle: a\n---\n\n# Hello\n\nbody\n', {}],
    ['A\n\nB\n', '---\nt: 1\n---\n\nB\n', {}],
    ['---\nt: 1\n---\n\nA\n', '# t: 1\n\nA\n', {}],
    // No frontmatter plugin: a paragraph becomes a heading.
    ['Title\n\nA\n', '# Title\n\nA\n', { frontmatter: false }],
  ]

  // A large doc is slow, so these pairs run in two modes only.
  const modes: FuzzMode[] = ['reject', 'last']

  it.each(modes)('reviews fixed pairs: %s', async (mode) => {
    for (const [i, [original, target, setup]] of pairs.entries()) {
      const fuzz = {
        seed: i,
        original: `${original}\n${tail}\n`,
        target: `${target}\n${tail}\n`,
        setup,
      }
      await run(fuzz, mode, unitChooser(i * 23 + MODES.indexOf(mode), mode))
    }
  })
})

describe('fuzz with no frontmatter plugin, against the parent commit', () => {
  const setup: Setup = { gfm: true, frontmatter: false }

  it('has the chunks of the parent commit', async () => {
    for (const [i, [original, target, chunks]] of PARENT_CHUNKS.entries()) {
      const fuzz = { seed: i, original, target, setup }
      for (const mode of ['first', 'reject'] as const) {
        const result = await run(fuzz, mode, unitChooser(i, mode))
        expect(result.steps[0], `${i}: ${original} -> ${target}`).toBe(chunks)
      }
    }
  })

  it('has a unit for each change when each change applies on its own', async () => {
    let checked = 0
    for (let seed = 1; seed <= 60; seed++) {
      const fuzz = makeCase(seed, setup)
      const editor = await pool.load(fuzz.original, setup)
      call(editor, startDiffReviewCmd.key, fuzz.target)
      const state = diffStateOf(editor)
      if (!state) continue
      const doc = docOf(editor)
      const alone = state.changes.every((change) =>
        canApplyRange(doc, state.newDoc, change, { filler: false })
      )
      if (!alone) continue
      checked++
      expect(getPendingUnits(state).map(keyOf)).toEqual(
        getPendingChanges(state).map(keyOf)
      )
    }
    expect(checked).toBeGreaterThan(30)
  })
})

// A loose list becomes a tight list with fewer items, after a paragraph
// that changes. The run rejects a unit, accepts a unit before it in the
// doc, and then accepts all. The accept moves the rejected range, so the
// checks of accept all must see it at its new place.
describe('fuzz: a partial accept all keeps each reject', () => {
  const WORDS = ['nuq', 'raq', 'siq', 'zeq', 'boq', 'vaq', 'muq', 'teq']

  it('keeps the words of a reject', async () => {
    const setup: Setup = { frontmatter: false }
    let partial = 0
    for (let seed = 1; seed <= 150; seed++) {
      const next = random(seed * 31)
      const word = () => WORDS[Math.floor(next() * WORDS.length)]!
      const items = Array.from(
        { length: 2 + Math.floor(next() * 3) },
        () => `${word()} ${word()}`
      )
      const original = `alpha\n\n${items.map((item, i) => `${i + 1}. ${item}`).join('\n\n')}\n`
      const left = items.filter((_, i) => i === 0 || next() < 0.5)
      const target = `alpha ${word()} ${word()}\n\n${left.map((item, i) => `${i + 1}. ${item}`).join('\n')}\n`
      const label = `seed ${seed}: ${JSON.stringify([original, target])}`
      const editor = await pool.load(original, setup)
      expect(call(editor, startDiffReviewCmd.key, target)).toBe(true)
      const units = unitsOf(editor)
      if (units.length < 2) continue
      const before = docOf(editor)
      const rejected = units[1 + Math.floor(next() * (units.length - 1))]!
      const kept = wordsOf(before, rejected.fromA, rejected.toA)
      expect(call(editor, rejectDiffRangeCmd.key, rejected), label).toBe(true)
      const earlier = unitsOf(editor).filter((u) => u.toB <= rejected.fromB)
      if (earlier.length > 0)
        call(
          editor,
          acceptDiffRangeCmd.key,
          earlier[Math.floor(next() * earlier.length)]!
        )
      if (diffStateOf(editor)) call(editor, acceptAllDiffsCmd.key)
      const doc = docOf(editor)
      doc.check()
      const state = diffStateOf(editor)
      if (state) {
        partial++
        for (const unit of getPendingUnits(state))
          expect(acceptableRange(state, doc, unit), label).toBeNull()
      }
      const words = new Set(wordsOf(doc, 0, doc.content.size))
      for (const w of kept) expect(words, label).toContain(w)
    }
    // The pairs have reviews that accept all leaves open.
    expect(partial).toBeGreaterThan(0)
  })
})
