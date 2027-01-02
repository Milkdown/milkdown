import type { CommentRange } from '@milkdown/plugin-comment'
import type { EditorView } from '@milkdown/prose/view'

import { getCommentThreads } from '@milkdown/plugin-comment'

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
