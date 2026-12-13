import type { Ctx } from '@milkdown/kit/ctx'
import type { MdxJsxAttributeNode } from '@milkdown/kit/plugin/mdx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'

import { parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core'

// Whether a block comes back the same when it is written as markdown
// and read again.
function comesBack(ctx: Ctx, block: Node): boolean {
  try {
    const holder = ctx.get(schemaCtx).topNodeType.create(null, block)
    const markdown = ctx.get(serializerCtx)(holder)
    return ctx.get(parserCtx)(markdown).eq(holder)
  } catch {
    return false
  }
}

/// Whether the element at `pos` can have `attributes` where it is in
/// the document. What an attribute can hold depends on the place: a
/// heading and a line of a table have one line in the markdown, a `|`
/// ends a cell of a table, and an empty line ends a paragraph. A value
/// that does not fit makes the text around the element an `mdx_invalid`
/// block when the document is read again.
///
/// It writes the block of the document that the element is in, with
/// the new attributes, as markdown, reads that again, and checks that
/// the same block comes back. It does not touch the document of the
/// editor.
///
/// `null` when it can not tell: the block does not come back the same
/// as it is now, for a reason that has nothing to do with the
/// attributes.
export function fitsPlace(
  ctx: Ctx,
  state: EditorState,
  pos: number,
  attributes: MdxJsxAttributeNode[]
): boolean | null {
  const node = state.doc.nodeAt(pos)
  if (!node) return null
  const $pos = state.doc.resolve(pos)
  const start = $pos.depth > 0 ? $pos.before(1) : pos

  const before = state.doc.nodeAt(start)
  if (!before || !comesBack(ctx, before)) return null

  const changed = state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    attributes,
  }).doc
  const after = changed.nodeAt(start)
  return !!after && comesBack(ctx, after)
}
