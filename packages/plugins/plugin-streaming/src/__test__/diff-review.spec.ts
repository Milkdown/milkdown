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
  diffConfig,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
  startDiffReviewFromDocCmd,
} from '@milkdown/plugin-diff'
import { frontmatter } from '@milkdown/plugin-frontmatter'
import { commonmark } from '@milkdown/preset-commonmark'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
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
/// streaming. Only collaborative sessions buffer the proposal until review.
async function createEditor(value: string, collaborative = false) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      if (collaborative)
        ctx.update(diffConfig.key, (prev) => ({
          ...prev,
          isRemoteTransaction: (tr) => tr.getMeta('remote') === true,
        }))
      ctx.update(streamingConfig.key, (config) => ({
        ...config,
        diffReviewOnEnd: collaborative,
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

describe('a remote change before diff review', () => {
  async function start(markdown = 'A\n\nold\n\nB\n', from = 4) {
    const editor = await createEditor(markdown, true)
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, from, from + 3)
      )
    )
    call(editor, startStreamingCmd.key, { insertAt: 'selection' })
    const sync = (text: string) => {
      // A sync can replace the whole document in one step.
      const doc = editor.ctx.get(parserCtx)(text)
      view.dispatch(
        view.state.tr
          .replaceWith(0, view.state.doc.content.size, doc.content)
          .setMeta('remote', true)
      )
    }
    return { editor, view, sync }
  }

  it('keeps the proposal local and follows the selection across syncs', async () => {
    const { editor, view, sync } = await start()
    sync('Alpha\n\nold\n\nB')
    view.dispatch(view.state.tr.insertText('local', 1))
    call(editor, pushChunkCmd.key, 'new')
    expect(markdownOf(editor)).toBe('Alpha\n\nold\n\nB\n')
    sync('Alpha\n\nold\n\nBeta')
    call(editor, endStreamingCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\nold\n\nBeta\n')
    expect(diffStateOf(editor)?.active).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\nnew\n\nBeta\n')
  })

  it('follows changes on both sides in one sync', async () => {
    const { editor, sync } = await start()
    sync('Alpha\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    call(editor, endStreamingCmd.key)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\nnew\n\nBeta\n')
  })

  it.each([
    ['A\n\nold\n\nold\n\nB', 9, 'Alpha\n\nold\n\nBeta'],
    ['A\n\nold\n\nB', 4, 'Alpha\n\nold\n\nold\n\nBeta'],
  ] as const)(
    'rejects an ambiguous target in %s',
    async (before, from, after) => {
      const { editor, sync } = await start(before, from)
      call(editor, pushChunkCmd.key, 'new')
      sync(after)
      expect(call(editor, endStreamingCmd.key)).toBe(false)
      expect(diffStateOf(editor)).toBeNull()
      expect(markdownOf(editor)).toBe(after + '\n')
    }
  )

  it('distinguishes a quoted paragraph from a top-level target', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\nB', 11)
    sync('Alpha\n\n> old\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    call(editor, endStreamingCmd.key)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nnew\n\nBeta\n')
  })

  it('does not redirect a deleted paragraph into a quote', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\nB', 11)
    sync('Alpha\n\n> old\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(false)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nBeta\n')
  })

  it('keeps the stream when a quoted duplicate is edited', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\nB', 11)
    sync('Alpha\n\n> edited\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\n> edited\n\nnew\n\nBeta\n')
  })

  it('rejects a deleted duplicate non-textblock target', async () => {
    const editor = await createEditor('A\n\n> old\n\n> old\n\nB', true)
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 10))
    )
    call(editor, startStreamingCmd.key, { insertAt: 'selection' })
    call(editor, pushChunkCmd.key, 'new')
    const doc = editor.ctx.get(parserCtx)('Alpha\n\n> old\n\nB')
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta('remote', true)
    )
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nB\n')
  })

  it('does not use an unrelated quote to preserve a deleted target', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\n> keep\n\nB', 11)
    sync('Alpha\n\nold\n\n> keep\n\nBeta')
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('Alpha\n\nold\n\n> keep\n\nBeta\n')
  })

  it('keeps a unique block target when a preceding deletion ends at its boundary', async () => {
    const editor = await createEditor('A\n\n> old\n\nB', true)
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 3))
    )
    expect(call(editor, startStreamingCmd.key, { insertAt: 'selection' })).toBe(
      true
    )
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    const doc = editor.ctx.get(parserCtx)('> old\n\nB')
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta('remote', true)
    )
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('new\n\nB\n')
  })

  it('keeps a quoted target when a preceding sibling is inserted', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\nB', 11)
    sync('X\n\nA\n\n> old\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('X\n\nA\n\n> old\n\nnew\n\nBeta\n')
  })

  it('rejects a deleted duplicate block target when the diff ends at zero', async () => {
    const editor = await createEditor('A\n\n> old\n\n> old\n\nB', true)
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 10))
    )
    call(editor, startStreamingCmd.key, { insertAt: 'selection' })
    call(editor, pushChunkCmd.key, 'new')
    const doc = editor.ctx.get(parserCtx)('> old\n\nB')
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta('remote', true)
    )
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('> old\n\nB\n')
  })

  it('ignores trailing edits when following a surviving target', async () => {
    const { editor, sync } = await start('A\n\n> old\n\nold\n\n1234567890', 11)
    sync('Alpha\n\n> old\n\nold\n\nB')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nnew\n\nB\n')
  })

  it('rejects a deleted target when another quote remains on the same side', async () => {
    const { editor, sync } = await start(
      'A\n\n> keep\n\n> old\n\nold\n\n1234567890',
      19
    )
    sync('Alpha\n\n> keep\n\nold\n\nB')
    call(editor, pushChunkCmd.key, 'new')
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('Alpha\n\n> keep\n\nold\n\nB\n')
  })

  it('keeps a block target with an unchanged duplicate after it', async () => {
    const editor = await createEditor('A\n\n> old\n\nB\n\n> old', true)
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 3))
    )
    call(editor, startStreamingCmd.key, { insertAt: 'selection' })
    call(editor, pushChunkCmd.key, 'new')
    const doc = editor.ctx.get(parserCtx)('> old\n\nB\n\n> old')
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta('remote', true)
    )
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('new\n\nB\n\n> old\n')
  })

  it('keeps a surviving quote when an earlier quote is deleted', async () => {
    const { editor, sync } = await start('A\n\n> keep\n\n> old\n\nold\n\nB', 19)
    sync('Alpha\n\n> old\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nnew\n\nBeta\n')
  })

  it('rejects multiple deleted quotes claiming one survivor', async () => {
    const { editor, sync } = await start(
      'A\n\n> keep\n\n> old\n\n> old\n\nold\n\nB',
      26
    )
    sync('Alpha\n\n> old\n\nold\n\nBeta')
    call(editor, pushChunkCmd.key, 'new')
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\nold\n\nBeta\n')
  })

  it('keeps unchanged repeated quotes around the target', async () => {
    const { editor, sync } = await start('A\n\n> old\n\n> old\n\nold\n\nB', 18)
    sync('Alpha\n\n> old\n\n> old\n\nold\n\nBeta')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('Alpha\n\n> old\n\n> old\n\nnew\n\nBeta\n')
  })

  it.each([[11, 'Alpha\n\nold\n\nBeta']] as const)(
    'rejects a surviving duplicate that can have changed containers (%i)',
    async (from, after) => {
      const { editor, sync } = await start('A\n\n> old\n\nold\n\nB', from)
      call(editor, pushChunkCmd.key, 'new')
      sync(after)
      expect(call(editor, endStreamingCmd.key)).toBe(false)
      expect(diffStateOf(editor)).toBeNull()
      expect(markdownOf(editor)).toBe(after + '\n')
    }
  )

  it('ignores a duplicate outside the changed range', async () => {
    const { editor, sync } = await start('old\n\nA\n\nold\n\nB', 9)
    sync('old\n\nAlpha\n\nold\n\nBeta')
    call(editor, pushChunkCmd.key, 'new')
    call(editor, endStreamingCmd.key)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('old\n\nAlpha\n\nnew\n\nBeta\n')
  })

  it('keeps repeated characters away from the target on both sides', async () => {
    const { editor, sync } = await start()
    sync('AA\n\nold\n\nB')
    sync('AA\n\nold\n\nBB')
    call(editor, pushChunkCmd.key, 'new')
    call(editor, endStreamingCmd.key)
    call(editor, acceptAllDiffsCmd.key)
    expect(markdownOf(editor)).toBe('AA\n\nnew\n\nBB\n')
  })

  it('still flushes live when a session opts out of review', async () => {
    const editor = await createEditor('old', true)
    call(editor, startStreamingCmd.key, { diffReview: false })
    call(editor, pushChunkCmd.key, 'live')
    expect(markdownOf(editor)).toBe('live\n')
    call(editor, endStreamingCmd.key)
    expect(diffStateOf(editor)).toBeNull()
  })

  it('keeps a remote change on abort', async () => {
    const { editor, sync } = await start()
    call(editor, pushChunkCmd.key, 'partial')
    sync('A\n\nold\n\nBeta')
    call(editor, abortStreamingCmd.key)
    expect(markdownOf(editor)).toBe('A\n\nold\n\nBeta\n')
  })

  it('can keep a partial response on top of a remote edit', async () => {
    const { editor, sync } = await start()
    sync('A\n\nold\n\nBeta')
    call(editor, pushChunkCmd.key, 'partial')
    call(editor, abortStreamingCmd.key, { keep: true })
    expect(markdownOf(editor)).toBe('A\n\npartial\n\nBeta\n')
  })

  it('discards a whole-document proposal when the shared document changes', async () => {
    const editor = await createEditor('A\n', true)
    const view = editor.ctx.get(editorViewCtx)
    call(editor, startStreamingCmd.key)
    call(editor, pushChunkCmd.key, 'new')
    view.dispatch(view.state.tr.insertText('B', 2).setMeta('remote', true))
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(markdownOf(editor)).toBe('AB\n')
  })

  it('ends the stream when a remote edit changes the selection', async () => {
    const { editor, sync } = await start()
    sync('A\n\nchanged\n\nB')
    expect(call(editor, pushChunkCmd.key, 'new')).toBe(false)
    expect(call(editor, endStreamingCmd.key)).toBe(false)
    expect(diffStateOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('A\n\nchanged\n\nB\n')
  })
})
