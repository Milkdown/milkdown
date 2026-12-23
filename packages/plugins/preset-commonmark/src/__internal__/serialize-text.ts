import type { Node } from '@milkdown/prose/model'
import type { SerializerState } from '@milkdown/transformer'

const isBreak = (node?: Node | null) => node?.type.name === 'hardbreak'

const isBlankText = (node?: Node | null) =>
  !!node?.isText && !node.marks.length && /^[ \t]*$/.test(node.text!)

export function serializeText(state: SerializerState, node: Node) {
  let content = node.content
  // Markdown has no break at the end of a block. The `\` of a hard break
  // is read back as text there. A last line of spaces does not change that,
  // because the parser drops these spaces.
  while (
    isBreak(content.lastChild) ||
    (isBlankText(content.lastChild) &&
      isBreak(content.maybeChild(content.childCount - 2)))
  )
    content = content.cut(0, content.size - content.lastChild!.nodeSize)

  state.next(content)
}
