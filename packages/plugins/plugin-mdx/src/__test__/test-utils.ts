import type { Ctx } from '@milkdown/ctx'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'

import { mdx } from '..'

type EditorPlugins = Parameters<Editor['use']>[0]

export interface Options {
  plugins?: EditorPlugins[]
  config?: (ctx: Ctx) => void
}

/// Run `fn` against a fresh editor loaded with `defaultValue` and destroy
/// the editor afterwards. The editor has the commonmark preset, then
/// `plugins`, then MDX.
export async function withEditor<T>(
  defaultValue: string,
  fn: (editor: Editor) => T | Promise<T>,
  { plugins = [], config }: Options = {}
): Promise<T> {
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, defaultValue)
    config?.(ctx)
  })
  for (const plugin of [commonmark, ...plugins, mdx]) editor.use(plugin)
  // Outside the try: destroy() never settles on a half-created editor, so
  // a creation failure must propagate directly instead of timing out.
  await editor.create()
  try {
    return await fn(editor)
  } finally {
    await editor.destroy().catch(() => {})
  }
}

export const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

export const markdownOf = (editor: Editor) => editor.action(getMarkdown())

export function roundTrip(markdown: string, options?: Options) {
  return withEditor(markdown, markdownOf, options)
}

/// The document that `markdown` loads as, in the notation of
/// `Node.toString`.
export function docOf(markdown: string, options?: Options) {
  return withEditor(
    markdown,
    (editor) => viewOf(editor).state.doc.toString(),
    options
  )
}
