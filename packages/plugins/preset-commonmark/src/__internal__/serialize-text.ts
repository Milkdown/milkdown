import type { Fragment, Node } from '@milkdown/prose/model'
import type { SerializerState } from '@milkdown/transformer'

const isBreak = (node?: Node | null) => node?.type.name === 'hardbreak'

const isBlankText = (node?: Node | null) =>
  !!node?.isText && !node.marks.length && /^[ \t]*$/.test(node.text!)

// Markdown has no break at the end of a block. The `\` of a hard break
// is read back as text there. A last line of spaces does not change that,
// because the parser drops these spaces.
export function trimTrailingBreaks(content: Fragment): Fragment {
  let { size } = content
  for (let i = content.childCount - 1; i >= 0; i--) {
    const last = content.child(i)
    const isTrailing =
      isBreak(last) || (isBlankText(last) && isBreak(content.maybeChild(i - 1)))
    if (!isTrailing) break

    size -= last.nodeSize
  }
  return content.cut(0, size)
}

export function serializeText(state: SerializerState, node: Node) {
  state.next(trimTrailingBreaks(node.content))
}
