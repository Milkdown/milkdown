import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  diff,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
  startDiffReviewFromDocCmd,
} from '@milkdown/plugin-diff'
import { frontmatter } from '@milkdown/plugin-frontmatter'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streaming,
  streamingConfig,
  streamingPluginKey,
} from '..'

const editors: Editor[] = []

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
})

/// Make an editor with commonmark, the frontmatter plugins, diff and
/// streaming. A flush runs at each push, with no timer.
async function createEditor(value: string) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(streamingConfig.key, (config) => ({
        ...config,
        throttleMs: 0,
        scrollFollow: false,
      }))
    })
    .use(commonmark)
    .use(frontmatter)
    .use(diff)
    .use(streaming)
  await editor.create()
  editors.push(editor)
  return editor
}

const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const stateOf = (editor: Editor) => editor.ctx.get(editorViewCtx).state
const diffStateOf = (editor: Editor) => diffPluginKey.getState(stateOf(editor))
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const meaningOf = (editor: Editor, markdown: string) =>
  editor.ctx.get(serializerCtx)(editor.ctx.get(parserCtx)(markdown))

/// Stream `markdown` in chunks of 3 characters over the doc of `editor`,
/// and hand the result to the diff review.
function streamToReview(editor: Editor, markdown: string) {
  expect(call(editor, startStreamingCmd.key)).toBe(true)
  for (let i = 0; i < markdown.length; i += 3) {
    expect(call(editor, pushChunkCmd.key, markdown.slice(i, i + 3))).toBe(true)
    stateOf(editor).doc.check()
  }
  expect(call(editor, endStreamingCmd.key, { diffReview: true })).toBe(true)
  expect(diffStateOf(editor)).toBeTruthy()
}

const FM_TARGET = '---\ntitle: a\n---\n\n# Hello\n\nbody\n'
const AB_TARGET = '---\nt: 1\n---\n\nB\n'

describe('a stream that hands a new frontmatter to the diff review', () => {
  it.each([
    ['Old text\n', FM_TARGET],
    ['A\n\nB\n', AB_TARGET],
  ])(
    'shows the changes around it as one unit: %j',
    async (original, target) => {
      const editor = await createEditor(original)
      streamToReview(editor, target)
      expect(markdownOf(editor)).toBe(original)
      const state = diffStateOf(editor)!
      expect(getPendingChanges(state).length).toBeGreaterThan(1)
      expect(getPendingUnits(state)).toHaveLength(1)
    }
  )

  it.each([
    ['Old text\n', FM_TARGET],
    ['A\n\nB\n', AB_TARGET],
  ])('accepts the frontmatter chunk of %j', async (original, target) => {
    const editor = await createEditor(original)
    streamToReview(editor, target)
    expect(call(editor, acceptDiffChunkCmd.key, 1)).toBe(true)
    stateOf(editor).doc.check()
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe(meaningOf(editor, target))
  })

  it('rejects a chunk, then accepts all', async () => {
    const editor = await createEditor('Old text\n')
    streamToReview(editor, FM_TARGET)
    expect(call(editor, rejectDiffChunkCmd.key, 2)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    stateOf(editor).doc.check()
    expect(markdownOf(editor)).toBe('Old text\n')
  })

  it('accepts from the last chunk, one by one', async () => {
    const editor = await createEditor('Old text\n')
    streamToReview(editor, FM_TARGET)
    for (let step = 0; diffStateOf(editor); step++) {
      expect(step).toBeLessThan(4)
      const count = getPendingChanges(diffStateOf(editor)!).length
      expect(call(editor, acceptDiffChunkCmd.key, count - 1)).toBe(true)
      stateOf(editor).doc.check()
    }
    expect(markdownOf(editor)).toBe(meaningOf(editor, FM_TARGET))
  })
})

describe('a diff review during streaming', () => {
  it('does not start, and the stream ends with its own review', async () => {
    const editor = await createEditor('A\n')
    expect(call(editor, startStreamingCmd.key, { insertAt: 'cursor' })).toBe(
      true
    )
    call(editor, pushChunkCmd.key, 'B')
    const before = stateOf(editor)
    call(editor, startDiffReviewCmd.key, 'Other\n')
    const other = editor.ctx.get(parserCtx)('Other\n')
    call(editor, startDiffReviewFromDocCmd.key, other)
    expect(stateOf(editor)).toBe(before)
    expect(diffStateOf(editor)).toBeFalsy()
    expect(streamingPluginKey.getState(stateOf(editor))?.active).toBe(true)

    expect(call(editor, endStreamingCmd.key, { diffReview: true })).toBe(true)
    expect(streamingPluginKey.getState(stateOf(editor))).toBeNull()
    expect(diffStateOf(editor)?.active).toBe(true)
    expect(markdownOf(editor)).toBe('A\n')
    call(editor, acceptAllDiffsCmd.key)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).not.toBe('A\n')
    expect(markdownOf(editor)).toContain('B')
  })

  it('starts again after the stream ends', async () => {
    const editor = await createEditor('A\n')
    call(editor, startStreamingCmd.key, { insertAt: 'cursor' })
    call(editor, startDiffReviewCmd.key, 'Other\n')
    expect(diffStateOf(editor)).toBeFalsy()
    call(editor, abortStreamingCmd.key)
    call(editor, startDiffReviewCmd.key, 'Other\n')
    expect(diffStateOf(editor)?.active).toBe(true)
  })
})
