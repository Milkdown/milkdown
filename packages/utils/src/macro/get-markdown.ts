import type { Ctx } from '@milkdown/ctx'
import type { Node, Slice } from '@milkdown/prose/model'

import {
  documentSerializerCtx,
  markdownSourceKey,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'

import { getState } from './get-state'

// True when a range ends in a real empty paragraph rather than a
// truncated start of a nonempty block or the document tail.
function keepsTrailingEmptyParagraph(
  doc: Node,
  from: number,
  to: number,
  slice: Slice
): boolean {
  if (from >= to || (from === 0 && to === doc.content.size)) return false
  const last = slice.content.lastChild
  if (!last || last.type.name !== 'paragraph' || last.content.size !== 0)
    return false
  const $to = doc.resolve(to)
  if ($to.depth === 0) return true
  return $to.parent.type.name === 'paragraph' && $to.parent.content.size === 0
}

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
    const keepTrailingEmpty = keepsTrailingEmptyParagraph(
      state.doc,
      range.from,
      range.to,
      slice
    )
    return serializer(doc, { keepTrailingEmpty })
  }
}
