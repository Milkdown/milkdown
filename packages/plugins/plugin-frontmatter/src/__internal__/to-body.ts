import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { TextSelection } from '@milkdown/prose/state'

/// The type of the textblock that the body can start with: the default
/// type after a frontmatter in the doc node. When the default type is a
/// container, such as a blockquote, it is the first textblock that the
/// doc node allows there and that is not for code. `null` means that the
/// body cannot start with a textblock.
export function bodyTextblockOf(doc: Node, type: NodeType): NodeType | null {
  const match = doc.type.contentMatch.matchType(type)
  if (!match) return null
  const block = match.defaultType
  if (block?.isTextblock) return block
  for (let i = 0; i < match.edgeCount; i++) {
    const next = match.edge(i).type
    if (next.isTextblock && !next.spec.code && !next.hasRequiredAttrs())
      return next
  }
  return null
}

/// Put the cursor of `tr` in the body, when `tr` deleted a selection
/// from the text of the frontmatter to the end of a block of the body.
///
/// Such a delete leaves no text of the body, and the cursor is at the
/// end of the text of the frontmatter. The cursor goes to the start of
/// the body, into the first block when it is an empty textblock, else
/// into a new empty block. So the move is a part of the same change as
/// the delete.
///
/// `tr` does not change when the delete left text of the body: that
/// text is then after the cursor in the frontmatter, and
/// `frontmatterBoundaryPlugin` splits it off with the cursor. It also
/// does not change when the body cannot start with a textblock.
export function toBody(tr: Transaction, type: NodeType): void {
  const { doc, selection } = tr
  const matter = doc.firstChild
  const { $from } = selection
  if (
    matter?.type !== type ||
    !selection.empty ||
    $from.depth !== 1 ||
    $from.parent !== matter ||
    $from.parentOffset !== matter.content.size
  )
    return

  const pos = matter.nodeSize
  const next = doc.maybeChild(1)
  if (!(next?.isTextblock && next.content.size === 0)) {
    const block = bodyTextblockOf(doc, type)
    if (!block) return
    tr.insert(pos, block.create())
  }
  tr.setSelection(TextSelection.create(tr.doc, pos + 1))
}
