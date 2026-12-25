import type { Attrs, Node, NodeType } from '@milkdown/prose/model'
import type { Command } from '@milkdown/prose/state'

import { InputRule } from '@milkdown/prose/inputrules'

/// Get the attributes for a node of `type` that replaces `from`. Each
/// attribute of `from` that `type` also has stays, for example an
/// attribute that `extendSchema` adds to more than one node. The
/// attributes in `attrs` replace the kept ones.
export function keepSharedAttrs(
  type: NodeType,
  from: Node,
  attrs?: Attrs | null
): Attrs {
  const kept: Record<string, unknown> = {}
  for (const name in type.spec.attrs ?? {})
    if (name in from.attrs) kept[name] = from.attrs[name]

  return { ...kept, ...attrs }
}

/// Like `setBlockType` of `prosemirror-commands`, but each textblock
/// keeps the attributes that the target type also has.
export function setBlockTypeKeepAttrs(
  nodeType: NodeType,
  attrs: Attrs | null = null
): Command {
  return (state, dispatch) => {
    const { ranges } = state.selection
    let applicable = false
    for (let i = 0; i < ranges.length && !applicable; i++) {
      const { $from, $to } = ranges[i]!
      state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
        if (applicable) return false
        if (
          !node.isTextblock ||
          node.hasMarkup(nodeType, keepSharedAttrs(nodeType, node, attrs))
        )
          return true
        if (node.type === nodeType) {
          applicable = true
        } else {
          const $pos = state.doc.resolve(pos)
          const index = $pos.index()
          applicable = $pos.parent.canReplaceWith(index, index + 1, nodeType)
        }
        return true
      })
    }
    if (!applicable) return false

    if (dispatch) {
      const tr = state.tr
      ranges.forEach(({ $from, $to }) => {
        tr.setBlockType($from.pos, $to.pos, nodeType, (node) =>
          keepSharedAttrs(nodeType, node, attrs)
        )
      })
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/// Like `textblockTypeInputRule` of `prosemirror-inputrules`, but the
/// textblock keeps the attributes that the target type also has.
export function textblockTypeKeepAttrsInputRule(
  regexp: RegExp,
  nodeType: NodeType,
  getAttrs?: (match: RegExpMatchArray) => Attrs | null
): InputRule {
  return new InputRule(regexp, (state, match, start, end) => {
    const $start = state.doc.resolve(start)
    const attrs = getAttrs?.(match) ?? null
    if (
      !$start
        .node(-1)
        .canReplaceWith($start.index(-1), $start.indexAfter(-1), nodeType)
    )
      return null

    return state.tr
      .delete(start, end)
      .setBlockType(start, start, nodeType, (node) =>
        keepSharedAttrs(nodeType, node, attrs)
      )
  })
}
