import type { MilkdownPlugin } from '@milkdown/ctx'
import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { onTestFinished } from 'vitest'

import type { CommentConfig, CommentRange } from '..'

import { comment, commentConfig, getCommentThreads } from '..'

/// Create an editor with commonmark, the comment plugin and `plugins`.
/// The IDs are `id1`, `id2` and so on. The editor is destroyed when the
/// test finishes.
export async function createEditor(
  value: string,
  config: Partial<CommentConfig> = {},
  plugins: MilkdownPlugin[] = []
) {
  let next = 1
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        createId: () => `id${next++}`,
        ...config,
      }))
    })
    .use(commonmark)
    .use(comment)
    .use(plugins)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  const view = editor.ctx.get(editorViewCtx)
  return { editor, view, store: editor.ctx.get(commentConfig.key).store }
}

/// The range of the first occurrence of `text` in one text node of the
/// document.
export function rangeOf(view: EditorView, text: string): CommentRange {
  let range: CommentRange | undefined
  view.state.doc.descendants((node, pos) => {
    if (range || !node.isText) return
    const index = node.text!.indexOf(text)
    if (index >= 0) range = { from: pos + index, to: pos + index + text.length }
  })
  if (!range) throw new Error(`The document does not have "${text}".`)
  return range
}

/// The text of the range of each thread, or `null` for a detached
/// thread, by the ID of the thread.
export function texts(view: EditorView): Record<string, string | null> {
  const { state } = view
  return Object.fromEntries(
    getCommentThreads(state).map(({ thread, range }) => [
      thread.id,
      range
        ? state.doc.textBetween(range.from, range.to, '\n', '\uFFFC')
        : null,
    ])
  )
}
