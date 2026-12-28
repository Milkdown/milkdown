import type { Ctx } from '@milkdown/ctx'

import {
  documentSerializerCtx,
  markdownSourceKey,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'

import { getState } from './get-state'

/// Get content of the editor as markdown string. If range is provided, it will
/// return the markdown string of the range. If range is not provided, it will
/// return the markdown string of the whole document.
///
/// With `preserveSourceCtx` on, the whole document keeps the markdown it
/// was loaded from: all of it while the content is the same, and after an
/// edit every block that did not change.
///
/// It also works on an editor created with `enableView(false)`.
export function getMarkdown(range?: { from: number; to: number }) {
  return (ctx: Ctx): string => {
    const state = getState(ctx)

    if (!range) {
      const serialize = ctx.get(documentSerializerCtx)
      return serialize(state.doc, markdownSourceKey.getState(state))
    }

    const schema = ctx.get(schemaCtx)
    const serializer = ctx.get(serializerCtx)
    const slice = state.doc.slice(range.from, range.to, true)
    const doc = schema.topNodeType.createAndFill(null, slice.content)
    if (!doc) {
      console.error('No document found')
      return ''
    }
    const value = serializer(doc)
    // The serializer drops the last empty paragraph. A range that covers
    // a whole one keeps it. A caret inside the typing area covers none
    // of it and reads nothing (#2746).
    const last = slice.content.lastChild
    const endsEmpty =
      range.from !== range.to &&
      last?.type.name === 'paragraph' &&
      last.content.size === 0
    if (!endsEmpty) return value
    return value.trim() === '' ? '\n\n<br />\n' : value.replace(/\n*$/, '\n\n<br />\n')
  }
}
