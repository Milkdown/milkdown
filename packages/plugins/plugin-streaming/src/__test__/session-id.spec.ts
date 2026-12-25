import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
} from '@milkdown/core'
import { diff, diffPluginKey } from '@milkdown/plugin-diff'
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

/// Make an editor with commonmark, diff and streaming. A flush runs at
/// each push, with no timer.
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
    .use(diff)
    .use(streaming)
  await editor.create()
  editors.push(editor)
  return editor
}

const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const stateOf = (editor: Editor) => editor.ctx.get(editorViewCtx).state
const streamingOf = (editor: Editor) =>
  streamingPluginKey.getState(stateOf(editor))
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/// Abort session `a` and start session `b`.
async function replaceSession(value = 'original\n') {
  const editor = await createEditor(value)
  expect(call(editor, startStreamingCmd.key, { id: 'a' })).toBe(true)
  expect(call(editor, pushChunkCmd.key, { chunk: 'from a', id: 'a' })).toBe(
    true
  )
  expect(call(editor, abortStreamingCmd.key, { id: 'a' })).toBe(true)
  expect(call(editor, startStreamingCmd.key, { id: 'b' })).toBe(true)
  return editor
}

describe('streaming session id', () => {
  it('keeps the id in the state of the session', async () => {
    const editor = await createEditor('original\n')

    expect(call(editor, startStreamingCmd.key)).toBe(true)
    expect(streamingOf(editor)?.id).toBeNull()
    expect(call(editor, abortStreamingCmd.key)).toBe(true)

    expect(call(editor, startStreamingCmd.key, { id: 'a' })).toBe(true)
    expect(streamingOf(editor)?.id).toBe('a')
  })

  it('refuses a push for a different session', async () => {
    const editor = await replaceSession()

    expect(call(editor, pushChunkCmd.key, { chunk: 'from b', id: 'b' })).toBe(
      true
    )
    expect(call(editor, pushChunkCmd.key, { chunk: ' stale', id: 'a' })).toBe(
      false
    )
    expect(streamingOf(editor)?.buffer).toBe('from b')

    expect(call(editor, endStreamingCmd.key, { id: 'b' })).toBe(true)
    expect(markdownOf(editor)).toBe('from b\n')
  })

  it('refuses an end for a different session', async () => {
    const editor = await replaceSession()

    expect(call(editor, pushChunkCmd.key, { chunk: 'half', id: 'b' })).toBe(
      true
    )
    expect(call(editor, endStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(streamingOf(editor)?.active).toBe(true)

    expect(call(editor, pushChunkCmd.key, { chunk: ' rest', id: 'b' })).toBe(
      true
    )
    expect(call(editor, endStreamingCmd.key, { id: 'b' })).toBe(true)
    expect(markdownOf(editor)).toBe('half rest\n')
  })

  it('refuses an end with diff review for a different session', async () => {
    const editor = await replaceSession()

    expect(call(editor, pushChunkCmd.key, { chunk: 'new', id: 'b' })).toBe(true)
    expect(
      call(editor, endStreamingCmd.key, { id: 'a', diffReview: true })
    ).toBe(false)
    expect(streamingOf(editor)?.active).toBe(true)
    expect(diffPluginKey.getState(stateOf(editor))).toBeFalsy()
  })

  it('refuses an abort for a different session', async () => {
    const editor = await replaceSession()

    expect(call(editor, pushChunkCmd.key, { chunk: 'from b', id: 'b' })).toBe(
      true
    )
    expect(call(editor, abortStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(call(editor, abortStreamingCmd.key, { id: 'a', keep: true })).toBe(
      false
    )
    expect(streamingOf(editor)?.active).toBe(true)
    expect(markdownOf(editor)).toBe('from b\n')

    expect(call(editor, abortStreamingCmd.key, { id: 'b' })).toBe(true)
    expect(markdownOf(editor)).toBe('original\n')
  })

  it('refuses an id when the session has no id', async () => {
    const editor = await createEditor('original\n')

    expect(call(editor, startStreamingCmd.key)).toBe(true)
    expect(call(editor, pushChunkCmd.key, { chunk: 'x', id: 'a' })).toBe(false)
    expect(call(editor, endStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(call(editor, abortStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(streamingOf(editor)?.active).toBe(true)
  })

  it('lets a command without an id act on a session with an id', async () => {
    const editor = await createEditor('original\n')

    expect(call(editor, startStreamingCmd.key, { id: 'a' })).toBe(true)
    expect(call(editor, pushChunkCmd.key, 'plain')).toBe(true)
    expect(call(editor, pushChunkCmd.key, { chunk: ' object' })).toBe(true)
    expect(call(editor, endStreamingCmd.key)).toBe(true)
    expect(markdownOf(editor)).toBe('plain object\n')

    expect(call(editor, startStreamingCmd.key, { id: 'b' })).toBe(true)
    expect(call(editor, abortStreamingCmd.key)).toBe(true)
    expect(streamingOf(editor)).toBeNull()
  })

  it('refuses a payload that has no chunk', async () => {
    const editor = await createEditor('original\n')

    expect(call(editor, startStreamingCmd.key, { id: 'a' })).toBe(true)
    expect(call(editor, pushChunkCmd.key)).toBe(false)
    expect(call(editor, pushChunkCmd.key, { id: 'a' })).toBe(false)
    expect(streamingOf(editor)?.buffer).toBe('')
  })

  it('refuses the dry run of a command for a different session', async () => {
    const editor = await replaceSession()
    const { state } = editor.ctx.get(editorViewCtx)
    const commands = editor.ctx.get(commandsCtx)
    const dryRun = (key: any, payload: unknown) =>
      commands.get(key)(payload)(state)

    expect(dryRun(pushChunkCmd.key, { chunk: 'x', id: 'a' })).toBe(false)
    expect(dryRun(endStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(dryRun(abortStreamingCmd.key, { id: 'a' })).toBe(false)
    expect(dryRun(pushChunkCmd.key, { chunk: 'x', id: 'b' })).toBe(true)
    expect(dryRun(endStreamingCmd.key, { id: 'b' })).toBe(true)
    expect(dryRun(abortStreamingCmd.key, { id: 'b' })).toBe(true)
  })

  it('keeps a new session apart from a producer that did not stop', async () => {
    const editor = await createEditor('original\n')

    async function* provider(name: string) {
      for (let i = 0; i < 6; i++) {
        await tick()
        yield `${name}${i} `
      }
    }

    async function run(id: string) {
      if (!call(editor, startStreamingCmd.key, { id })) return
      for await (const chunk of provider(id))
        if (!call(editor, pushChunkCmd.key, { chunk, id })) return
      call(editor, endStreamingCmd.key, { id })
    }

    const a = run('a')
    for (let i = 0; i < 3; i++) await tick()
    expect(streamingOf(editor)?.buffer).not.toBe('')

    // The user cancels session `a` and starts session `b` immediately.
    expect(call(editor, abortStreamingCmd.key, { id: 'a' })).toBe(true)
    const b = run('b')
    await Promise.all([a, b])

    expect(streamingOf(editor)).toBeNull()
    expect(markdownOf(editor)).toBe('b0 b1 b2 b3 b4 b5\n')
  })
})
