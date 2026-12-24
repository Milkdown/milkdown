import type { Fragment, Node } from '@milkdown/prose/model'
import type { SerializerState } from '@milkdown/transformer'

const isBreak = (node: Node) => node.type.name === 'hardbreak'

// A text of spaces and tabs. The parser drops such a text at the end of a
// block. An inline code span keeps its spaces, so it is not blank.
const isBlankText = (node: Node) =>
  node.isText &&
  node.marks.every((mark) => !mark.type.spec.code) &&
  /^[ \t]*$/.test(node.text!)

/// Remove the breaks at the end of the inline content of a block, and the
/// blank text after them. Markdown has no break at the end of a block. The
/// `\` of a hard break is read back as text there. A blank text after the
/// break does not change that, because the parser drops it. A blank text
/// before the first of these breaks stays.
export function trimTrailingBreaks(content: Fragment): Fragment {
  let cut = content.childCount
  for (let i = content.childCount - 1; i >= 0; i--) {
    const child = content.child(i)
    if (isBreak(child)) cut = i
    else if (!isBlankText(child)) break
  }

  let size = 0
  for (let i = 0; i < cut; i++) size += content.child(i).nodeSize
  return content.cut(0, size)
}

export function serializeText(state: SerializerState, node: Node) {
  state.next(trimTrailingBreaks(node.content))
}
