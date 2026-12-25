import type { DiffRange } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  acceptDiffRangeCmd,
  diff,
  diffPluginKey,
  getPendingUnits,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
} from '@milkdown/plugin-diff'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import { DIFF_CLASS_PREFIX } from '../config'
import { chunksOf as diffChunksOf } from '../diff-decoration-plugin'
import { diffComponent } from '../index'

const CUSTOM_BLOCKS = new Set(['table', 'image-block', 'code_block'])

const editors: Editor[] = []

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
})

async function review(
  original: string,
  target: string,
  { ui = false }: { ui?: boolean } = {}
) {
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, original))
    .use(commonmark)
    .use(gfm)
    .use(diff)
  if (ui) editor.use(diffComponent)
  await editor.create()
  editors.push(editor)
  call(editor, startDiffReviewCmd.key, target)
  return editor
}

const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const stateOf = (editor: Editor) => editor.ctx.get(editorViewCtx).state
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const meaningOf = (editor: Editor, markdown: string) =>
  editor.ctx.get(serializerCtx)(editor.ctx.get(parserCtx)(markdown))

/// The ranges that the diff component shows as chunks, with the custom
/// block types of Crepe.
function chunksOf(editor: Editor) {
  const state = stateOf(editor)
  const diffState = diffPluginKey.getState(state)
  if (!diffState) return []
  return diffChunksOf(state.doc, diffState, CUSTOM_BLOCKS)
}

describe('the chunks of the diff component', () => {
  it.each([
    ['> some text\n', '> ```\n> code\n> ```\n'],
    ['- item one\n', '- ```\n  code\n  ```\n'],
  ])('accept %j to %j', async (original, target) => {
    for (const pick of ['first', 'last'] as const) {
      const editor = await review(original, target)
      for (let step = 0; step < 6 && chunksOf(editor).length > 0; step++) {
        const chunks = chunksOf(editor)
        const chunk = pick === 'first' ? chunks[0]! : chunks.at(-1)!
        const before = stateOf(editor).doc
        expect(call(editor, acceptDiffRangeCmd.key, chunk)).toBe(true)
        expect(stateOf(editor).doc.eq(before)).toBe(false)
      }
      expect(diffPluginKey.getState(stateOf(editor))).toBeNull()
      expect(markdownOf(editor)).toBe(meaningOf(editor, target))
    }
  })

  it.each([
    ['> some text\n', '> ```\n> code\n> ```\n'],
    ['- item one\n', '- ```\n  code\n  ```\n'],
  ])('reject %j to %j', async (original, target) => {
    const editor = await review(original, target)
    for (let step = 0; step < 6 && chunksOf(editor).length > 0; step++)
      expect(call(editor, rejectDiffRangeCmd.key, chunksOf(editor)[0])).toBe(
        true
      )
    expect(diffPluginKey.getState(stateOf(editor))).toBeNull()
    expect(markdownOf(editor)).toBe(original)
  })
})

/// Whether two chunks share content in one of the docs, or one is inside
/// the other in both docs.
function meet(a: DiffRange, b: DiffRange): boolean {
  const inside = (x: DiffRange, y: DiffRange) =>
    y.fromA <= x.fromA && x.toA <= y.toA && y.fromB <= x.fromB && x.toB <= y.toB
  return (
    (a.fromA < b.toA && b.fromA < a.toA) ||
    (a.fromB < b.toB && b.fromB < a.toB) ||
    inside(a, b) ||
    inside(b, a)
  )
}

function expectNoOverlap(chunks: readonly DiffRange[], label = '') {
  for (let i = 0; i < chunks.length; i++)
    for (let j = i + 1; j < chunks.length; j++)
      expect(meet(chunks[i]!, chunks[j]!), label).toBe(false)
}

describe('the chunks of a list with a code block', () => {
  const names = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet'
  const items = names.split(' ').map((name) => `- item ${name}`)
  const original = `${items.join('\n')}\n`
  const target = `${items
    .map((item) =>
      /bravo|echo|india/.test(item)
        ? `${item} CHANGED`
        : item.endsWith('golf')
          ? '- ```\n  golf\n  ```'
          : item
    )
    .join('\n')}\n`

  // A list item must start with a paragraph. So the golf item keeps an
  // empty paragraph, and the code block comes after it: one chunk removes
  // the text, and one chunk adds the code block.
  it('has a chunk for each edit, and none overlap', async () => {
    const editor = await review(original, target)
    const chunks = chunksOf(editor)
    expect(chunks).toHaveLength(5)
    expect(chunks.filter((chunk) => chunk.isCustomBlock)).toHaveLength(1)
    expectNoOverlap(chunks)
  })

  it('keeps a rejected edit when the code block is accepted', async () => {
    const editor = await review(original, target)
    const newDoc = diffPluginKey.getState(stateOf(editor))!.newDoc
    const find = (word: string) =>
      chunksOf(editor).find(
        (chunk) =>
          chunk.fromB < chunk.toB &&
          newDoc.resolve(chunk.toB).parent.textContent.includes(word)
      )!
    expect(call(editor, rejectDiffRangeCmd.key, find('bravo'))).toBe(true)
    expect(call(editor, acceptDiffRangeCmd.key, find('golf'))).toBe(true)
    const markdown = markdownOf(editor)
    expect(markdown).toContain('- item bravo\n')
    expect(markdown).toContain('- item echo\n')
    expect(markdown).toContain('```\n  golf\n  ```')
    // The edits of `echo` and `india`, and the removal of the golf text,
    // are still pending.
    expect(chunksOf(editor)).toHaveLength(3)
  })
})

describe('the accept button of a chunk', () => {
  const buttons = (editor: Editor, name: 'accept' | 'reject') =>
    Array.from(
      editor.ctx
        .get(editorViewCtx)
        .dom.querySelectorAll<HTMLButtonElement>(
          `.milkdown-diff-controls > .milkdown-diff-${name}`
        )
    )

  it('is disabled when the accept cannot apply', async () => {
    const editor = await review(
      '> para one\n>\n> para two\n',
      '> ```\n> para one\n> ```\n>\n> # para two\n',
      { ui: true }
    )
    expect(buttons(editor, 'accept')).toHaveLength(4)
    expect(buttons(editor, 'accept').some((b) => b.disabled)).toBe(false)
    // Reject the code block, and accept the delete of both paragraphs.
    buttons(editor, 'reject')[2]!.click()
    buttons(editor, 'accept')[0]!.click()
    buttons(editor, 'accept')[0]!.click()
    // The quote holds a filler paragraph. Its delete cannot apply before
    // the insert of the heading, so its accept button is disabled. Its
    // reject button is not.
    const accepts = buttons(editor, 'accept')
    expect(accepts).toHaveLength(2)
    expect(accepts.map((b) => b.disabled)).toEqual([true, false])
    expect(accepts[0]!.getAttribute('aria-disabled')).toBe('true')
    expect(buttons(editor, 'reject').some((b) => b.disabled)).toBe(false)
    // After the insert of the heading, the delete can apply.
    accepts[1]!.click()
    const left = buttons(editor, 'accept')
    expect(left.some((b) => b.disabled)).toBe(false)
    left.forEach((b) => b.click())
    expect(diffPluginKey.getState(stateOf(editor))).toBeNull()
    expect(markdownOf(editor)).toBe('> # para two\n')
  })

  it('is disabled and does nothing in a read-only editor', async () => {
    const editor = await review('one\n\ntwo\n', 'one!\n\ntwo!\n', {
      ui: true,
    })
    const view = editor.ctx.get(editorViewCtx)
    expect(buttons(editor, 'accept')).toHaveLength(2)
    view.setProps({ editable: () => false })
    const accepts = buttons(editor, 'accept')
    expect(accepts.map((b) => b.disabled)).toEqual([true, true])
    expect(accepts[0]!.getAttribute('aria-disabled')).toBe('true')
    expect(buttons(editor, 'reject').some((b) => b.disabled)).toBe(false)
    // A click on a disabled button does not fire. The handler also
    // checks the view.
    accepts[0]!.disabled = false
    accepts[0]!.click()
    expect(markdownOf(editor)).toBe('one\n\ntwo\n')

    // A reject does not change the document. The widgets that the view
    // draws again in a read-only view are disabled too.
    buttons(editor, 'reject')[1]!.click()
    expect(buttons(editor, 'accept').map((b) => b.disabled)).toEqual([true])
    expect(markdownOf(editor)).toBe('one\n\ntwo\n')

    view.setProps({ editable: () => true })
    const left = buttons(editor, 'accept')
    expect(left.map((b) => b.disabled)).toEqual([false])
    expect(left[0]!.hasAttribute('aria-disabled')).toBe(false)
    left[0]!.click()
    expect(diffPluginKey.getState(stateOf(editor))).toBeNull()
    expect(markdownOf(editor)).toBe('one!\n\ntwo\n')
  })

  it('keeps a chunk that cannot apply disabled when the view becomes editable', async () => {
    const editor = await review(
      '> para one\n>\n> para two\n',
      '> ```\n> para one\n> ```\n>\n> # para two\n',
      { ui: true }
    )
    buttons(editor, 'reject')[2]!.click()
    buttons(editor, 'accept')[0]!.click()
    buttons(editor, 'accept')[0]!.click()
    const view = editor.ctx.get(editorViewCtx)
    view.setProps({ editable: () => false })
    expect(buttons(editor, 'accept').map((b) => b.disabled)).toEqual([
      true,
      true,
    ])
    view.setProps({ editable: () => true })
    expect(buttons(editor, 'accept').map((b) => b.disabled)).toEqual([
      true,
      false,
    ])
  })
})

describe('the chunks of a table', () => {
  const original = '| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n'
  const target = '| a | bz |\n| - | - |\n| 1z | 2 |\n| 3 | 4z |\n'

  it('has one chunk for the edits of the cells', async () => {
    const editor = await review(original, target)
    expect(diffPluginKey.getState(stateOf(editor))!.changes.length).toBe(3)
    expect(chunksOf(editor)).toHaveLength(1)
  })

  it.each([true, false])(
    'accepts or rejects it as a whole: %s',
    async (accept) => {
      const editor = await review(original, target)
      const [chunk] = chunksOf(editor)
      const key = accept ? acceptDiffRangeCmd.key : rejectDiffRangeCmd.key
      expect(call(editor, key, chunk)).toBe(true)
      expect(diffPluginKey.getState(stateOf(editor))).toBeNull()
      expect(markdownOf(editor)).toBe(
        meaningOf(editor, accept ? target : original)
      )
    }
  )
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
  '# charlie',
  '- delta\n- echo',
  '- foxtrot\n  - golf',
  '> hotel india',
  '> - juliet',
  '```\nkilo\n```',
  '***',
  '- lima\n- mike\n- november',
  '| a | b |\n| - | - |\n| oscar | papa |',
]

/// Change a block: keep it, make its first paragraph a code block or a
/// heading, change a word, replace it, or drop it.
function mutate(next: () => number, block: string): string[] {
  const roll = next()
  if (roll < 0.3) return [block]
  if (roll < 0.45 && /^> [a-z]/.test(block))
    return [block.replace(/^> [^\n]*/, '> ```\n> code\n> ```')]
  if (roll < 0.45 && /^- [a-z]/.test(block))
    return [block.replace(/^- [^\n]*/, '- ```\n  code\n  ```')]
  if (roll < 0.55 && /^(- |> )[a-z]/.test(block))
    return [block.replace(/^(- |> )/, '$1# ')]
  if (roll < 0.7) return [block.replace(/[a-z]+/, 'zulu')]
  if (roll < 0.85) return [BLOCKS[Math.floor(next() * BLOCKS.length)]!]
  return []
}

function makePair(seed: number): [string, string] {
  const next = random(seed)
  const blocks = Array.from(
    { length: 1 + Math.floor(next() * 4) },
    () => BLOCKS[Math.floor(next() * BLOCKS.length)]!
  )
  let target = blocks.flatMap((block) => mutate(next, block))
  if (target.length === 0) target = ['alpha bravo']
  return [`${blocks.join('\n\n')}\n`, `${target.join('\n\n')}\n`]
}

/// The texts of the textblocks of `doc` that are whole in `from..to`.
function textsIn(doc: Node, from: number, to: number): string[] {
  const texts: string[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (pos >= from && pos + node.nodeSize <= to) texts.push(node.textContent)
    return false
  })
  return texts
}

const countOf = (list: readonly string[], text: string) =>
  list.filter((item) => item === text).length

describe('fuzz: the chunks of the diff component', () => {
  it.each(['first', 'last', 'reject', 'mixed'] as const)(
    'reviews random pairs: %s',
    async (mode) => {
      for (let seed = 1; seed <= 80; seed++) {
        const [original, target] = makePair(seed)
        const label = `seed ${seed}: ${JSON.stringify([original, target])}`
        const editor = await review(original, target)
        const next = random(seed * 13)
        const start = diffPluginKey.getState(stateOf(editor))
        const newDoc = start?.newDoc
        const limit = 2 * (start?.changes.length ?? 0) + 2
        // The texts that a reject kept, and the texts that only a
        // rejected chunk puts in.
        const kept: string[] = []
        const left: string[] = []
        for (let step = 0; chunksOf(editor).length > 0; step++) {
          expect(step, label).toBeLessThan(limit)
          const chunks = chunksOf(editor)
          expectNoOverlap(chunks, label)
          const chunk =
            mode === 'last'
              ? chunks.at(-1)!
              : mode === 'first'
                ? chunks[0]!
                : chunks[Math.floor(next() * chunks.length)]!
          const before = stateOf(editor).doc
          let accept = mode !== 'reject' && (mode !== 'mixed' || next() < 0.5)
          if (accept && !call(editor, acceptDiffRangeCmd.key, chunk)) {
            // An accept that would undo a reject does nothing.
            expect(mode, label).toBe('mixed')
            expect(stateOf(editor).doc.eq(before), label).toBe(true)
            accept = false
          } else if (accept) {
            expect(stateOf(editor).doc.eq(before), label).toBe(false)
          }
          if (!accept) {
            const all = textsIn(before, 0, before.content.size)
            for (const text of textsIn(before, chunk.fromA, chunk.toA))
              if (!kept.includes(text)) kept.push(text)
            for (const text of textsIn(newDoc!, chunk.fromB, chunk.toB))
              if (countOf(all, text) === 0) left.push(text)
            expect(call(editor, rejectDiffRangeCmd.key, chunk), label).toBe(
              true
            )
            expect(stateOf(editor).doc.eq(before), label).toBe(true)
          }
          stateOf(editor).doc.check()
          // A later accept never takes out what a reject kept, and never
          // puts in what a reject left out.
          const doc = stateOf(editor).doc
          const texts = textsIn(doc, 0, doc.content.size)
          for (const text of kept) expect(texts, label).toContain(text)
          for (const text of left)
            if (countOf(textsIn(newDoc!, 0, newDoc!.content.size), text) === 1)
              expect(texts, `${label}: ${text}`).not.toContain(text)
        }
        if (mode === 'reject')
          expect(markdownOf(editor), label).toBe(meaningOf(editor, original))
        else if (mode !== 'mixed')
          expect(markdownOf(editor), label).toBe(meaningOf(editor, target))
        await editors.pop()!.destroy()
      }
    }
  )
})

describe('the DOM of the controls', () => {
  const controlsOf = (editor: Editor) => [
    ...editor.ctx
      .get(editorViewCtx)
      .dom.querySelectorAll(`.${DIFF_CLASS_PREFIX}-controls`),
  ]

  it.each(['reject', 'accept'] as const)(
    'stays for the other changes after a %s of the last change',
    async (action) => {
      const editor = await review(
        'one\n\ntwo\n\nthree',
        'ONE\n\nTWO\n\nTHREE',
        { ui: true }
      )
      const before = controlsOf(editor)
      expect(before).toHaveLength(3)
      const units = getPendingUnits(diffPluginKey.getState(stateOf(editor))!)
      const command =
        action === 'accept' ? acceptDiffRangeCmd : rejectDiffRangeCmd
      expect(call(editor, command.key, units[2])).toBe(true)
      const after = controlsOf(editor)
      expect(after).toHaveLength(2)
      expect(after.every((el, i) => el === before[i])).toBe(true)
    }
  )
})
