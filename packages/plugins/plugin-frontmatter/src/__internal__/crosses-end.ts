import type { NodeType } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

/// Whether the selection starts in the text of the frontmatter and ends
/// after the frontmatter, in the body.
export function crossesEnd(state: EditorState, type: NodeType): boolean {
  const { $from, to } = state.selection
  const matter = state.doc.firstChild
  return (
    matter?.type === type &&
    $from.depth === 1 &&
    $from.parent === matter &&
    to > matter.nodeSize
  )
}
