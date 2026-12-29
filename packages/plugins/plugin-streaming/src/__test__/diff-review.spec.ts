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
  clearDiffReviewCmd,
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
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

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
const streamOf = (editor: Editor) =>
  streamingPluginKey.getState(stateOf(editor))
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const meaningOf = (editor: Editor, markdown: string) =>
  editor.ctx.get(serializerCtx)(editor.ctx.get(parserCtx)(markdown))

/// Stream `markdown` in chunks of 3 characters over the doc of `editor`,
/// as a diff review.
function streamToReview(editor: Editor, markdown: string) {
  const { doc } = stateOf(editor)
  expect(call(editor, startStreamingCmd.key, { mode: 'review' })).toBe(true)
  for (let i = 0; i < markdown.length; i += 3) {
    expect(call(editor, pushChunkCmd.key, markdown.slice(i, i + 3))).toBe(true)
    expect(stateOf(editor).doc).toBe(doc)
  }
  expect(call(editor, endStreamingCmd.key)).toBe(true)
  expect(diffStateOf(editor)).toBeTruthy()
}

const FM_TARGET = '---\ntitle: a\n---\n\n# Hello\n\nbody\n'
const AB_TARGET = '---\nt: 1\n---\n\nB\n'

describe('a review stream with a new frontmatter', () => {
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

describe('a diff review during a direct stream', () => {
  it('does not start', async () => {
    const editor = await createEditor('A\n')
    expect(call(editor, startStreamingCmd.key, { insertAt: 'cursor' })).toBe(
      true
    )
    call(editor, pushChunkCmd.key, 'B')
    const before = stateOf(editor)
    expect(call(editor, startDiffReviewCmd.key, 'Other\n')).toBe(false)
    const other = editor.ctx.get(parserCtx)('Other\n')
    expect(call(editor, startDiffReviewFromDocCmd.key, other)).toBe(false)
    expect(stateOf(editor)).toBe(before)
    expect(diffStateOf(editor)).toBeFalsy()
    expect(streamOf(editor)?.active).toBe(true)

    expect(call(editor, endStreamingCmd.key)).toBe(true)
    expect(diffStateOf(editor)).toBeFalsy()
    expect(markdownOf(editor)).toBe('BA\n')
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

describe('a review stream', () => {
  const START = 'one\n\ntwo old end\n\nthree\n'

  /// Start a review stream over the word `old`.
  async function start() {
    const editor = await createEditor(START)
    const view = editor.ctx.get(editorViewCtx)
    // `old` is after `one` and `two `.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 10, 13))
    )
    const { doc } = view.state
    expect(doc.textBetween(10, 13)).toBe('old')
    const options = { mode: 'review', insertAt: 'selection' }
    expect(call(editor, startStreamingCmd.key, options)).toBe(true)
    return { editor, view, doc }
  }

  const targetOf = (editor: Editor) =>
    editor.ctx.get(serializerCtx)(diffStateOf(editor)!.newDoc)

  it('shows the content as a review that grows, and does not change the doc', async () => {
    const { editor, view, doc } = await start()
    expect(diffStateOf(editor)).toBeNull()
    call(editor, pushChunkCmd.key, 'new')
    expect(targetOf(editor)).toBe('one\n\ntwo new end\n\nthree\n')
    call(editor, pushChunkCmd.key, 'er\n\n- item')
    expect(targetOf(editor)).toBe(
      'one\n\ntwo newer\n\n- item\n\n&#x20;end\n\nthree\n'
    )
    expect(view.state.doc).toBe(doc)

    expect(call(editor, endStreamingCmd.key)).toBe(true)
    expect(streamOf(editor)).toBeNull()
    expect(view.state.doc).toBe(doc)
    expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
    expect(markdownOf(editor)).toBe(
      'one\n\ntwo newer\n\n- item\n\n&#x20;end\n\nthree\n'
    )
  })

  it('takes no action on the review and no edit before its end', async () => {
    const { editor, view, doc } = await start()
    call(editor, pushChunkCmd.key, 'new')
    const review = diffStateOf(editor)
    for (const [key, payload] of [
      [acceptAllDiffsCmd.key],
      [acceptDiffChunkCmd.key, 0],
      [rejectDiffChunkCmd.key, 0],
      [clearDiffReviewCmd.key],
      [startDiffReviewCmd.key, 'Other'],
    ] as const)
      expect(call(editor, key, payload)).toBe(false)
    view.dispatch(view.state.tr.insertText('X', 1))
    expect(diffStateOf(editor)).toBe(review)
    expect(view.state.doc).toBe(doc)

    call(editor, endStreamingCmd.key)
    expect(call(editor, acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(markdownOf(editor)).toContain('new')
  })

  it('removes the review on an abort', async () => {
    const { editor, view, doc } = await start()
    call(editor, pushChunkCmd.key, 'new')
    expect(call(editor, abortStreamingCmd.key)).toBe(true)
    expect(streamOf(editor)).toBeNull()
    expect(diffStateOf(editor)).toBeNull()
    expect(view.state.doc).toBe(doc)
    view.dispatch(view.state.tr.insertText('X', 1))
    expect(markdownOf(editor)).toContain('Xone')
  })

  it('keeps a review of the partial content on an abort with keep', async () => {
    const { editor, view, doc } = await start()
    call(editor, pushChunkCmd.key, 'new')
    expect(call(editor, abortStreamingCmd.key, { keep: true })).toBe(true)
    expect(streamOf(editor)).toBeNull()
    expect(view.state.doc).toBe(doc)
    expect(targetOf(editor)).toBe('one\n\ntwo new end\n\nthree\n')
  })

  it('leaves no review when there is no content or no change', async () => {
    for (const chunk of ['', 'old']) {
      const { editor } = await start()
      call(editor, pushChunkCmd.key, chunk)
      expect(call(editor, endStreamingCmd.key)).toBe(true)
      expect(diffStateOf(editor)).toBeNull()
      expect(markdownOf(editor)).toBe(START)
    }
  })

  it('does not start while a review is active, and takes the mode of the config', async () => {
    const editor = await createEditor('A\n')
    call(editor, startDiffReviewCmd.key, 'Other\n')
    const review = diffStateOf(editor)
    for (const mode of ['review', 'direct'])
      expect(call(editor, startStreamingCmd.key, { mode })).toBe(false)
    expect(diffStateOf(editor)).toBe(review)
    call(editor, clearDiffReviewCmd.key)

    editor.ctx.update(streamingConfig.key, (prev) => ({
      ...prev,
      mode: 'review' as const,
    }))
    expect(call(editor, startStreamingCmd.key)).toBe(true)
    expect(streamOf(editor)?.mode).toBe('review')
    call(editor, abortStreamingCmd.key)
    call(editor, startStreamingCmd.key, { mode: 'direct' })
    expect(streamOf(editor)?.mode).toBe('direct')
  })

  it('does not start without the diff plugin', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const editor = Editor.make().use(commonmark).use(streaming)
    await editor.create()
    editors.push(editor)
    expect(call(editor, startStreamingCmd.key, { mode: 'review' })).toBe(false)
    expect(warn).toHaveBeenCalledOnce()
  })
})
