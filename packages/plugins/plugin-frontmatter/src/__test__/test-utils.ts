import type { Ctx } from '@milkdown/ctx'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'

import { frontmatter } from '..'

type EditorPlugins = Parameters<Editor['use']>[0]

export interface Options {
  /// The plugins of the editor. The default is the commonmark preset,
  /// then frontmatter.
  plugins?: EditorPlugins[]
  config?: (ctx: Ctx) => void
}

/// Run `fn` against a fresh editor loaded with `defaultValue` and destroy
/// the editor afterwards.
export async function withEditor<T>(
  defaultValue: string,
  fn: (editor: Editor) => T | Promise<T>,
  { plugins = [commonmark, frontmatter], config }: Options = {}
): Promise<T> {
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, defaultValue)
    config?.(ctx)
  })
  for (const plugin of plugins) editor.use(plugin)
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

/// The document that the editor holds, in the notation of
/// `Node.toString`.
export const docOf = (editor: Editor) => viewOf(editor).state.doc.toString()

/// The document that `markdown` loads as, and the markdown that the
/// editor writes for it.
export function load(markdown: string, options?: Options) {
  return withEditor(
    markdown,
    (editor) => ({ doc: docOf(editor), markdown: markdownOf(editor) }),
    options
  )
}
