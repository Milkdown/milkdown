import type { Ctx } from '@milkdown/kit/ctx'
import type { MdxJsxAttributeNode } from '@milkdown/kit/plugin/mdx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'

import { parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core'

// The check writes and reads a block twice, and the time for that
// grows with the block: about 80ms for this size. A larger block, such
// as a table with hundreds of lines, is not checked this way.
const MAX_BLOCK_SIZE = 10000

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
/// `null` when it can not tell: the block is too large to check in the
/// time of a key press, or it does not come back the same as it is now,
/// for a reason that has nothing to do with the attributes.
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
  if (!before || before.nodeSize > MAX_BLOCK_SIZE) return null
  if (!comesBack(ctx, before)) return null

  const changed = state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    attributes,
  }).doc
  const after = changed.nodeAt(start)
  return !!after && comesBack(ctx, after)
}
