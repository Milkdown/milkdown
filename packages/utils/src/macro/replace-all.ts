import type { Ctx } from '@milkdown/ctx'

import {
  type MarkdownSourceMeta,
  editorStateManagerCtx,
  editorViewCtx,
  markdownSourceKey,
  sourceParserCtx,
} from '@milkdown/core'
import { Slice } from '@milkdown/prose/model'

/// Replace all content of the editor with markdown string.
/// If flush is true, the editor state will be re-created.
export function replaceAll(markdown: string, flush = false) {
  return (ctx: Ctx): void => {
    const view = ctx.get(editorViewCtx)
    // The source parser also tells the editor which markdown the new
    // document stands for. A new editor state finds that out on its own.
    // The transaction below has to say it.
    const { doc, source } = ctx.get(sourceParserCtx)(markdown)
    if (!doc) return

    if (!flush) {
      const { state } = view
      const tr = state.tr.replace(
        0,
        state.doc.content.size,
        new Slice(doc.content, 0, 0)
      )
      // Without source preservation nobody keeps a source, and the
      // transaction is the one it always was, with no metadata.
      if (markdownSourceKey.getState(state)) {
        const meta: MarkdownSourceMeta = { source }
        tr.setMeta(markdownSourceKey, meta)
      }
      return view.dispatch(tr)
    }

    // The state manager makes the state with the plugins and the state
    // options of the editor, and gives it to the view.
    const manager = ctx.get(editorStateManagerCtx)
    manager.replace(manager.create(doc))
  }
}
