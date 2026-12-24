import type { Node } from '@milkdown/prose/model'

import { isHistoryTransaction } from '@milkdown/prose/history'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { changedRanges, isOneLineHeading, withMeta } from '../__internal__'

// Call `found` for each break in a heading of level 3 to 6 in the range.
function eachBreak(
  doc: Node,
  from: number,
  to: number,
  found: (pos: number, node: Node) => void
) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (!isOneLineHeading(node)) return false

    // All the descendants, because an inline node such as an MDX element
    // can hold a break.
    node.descendants((child, offset) => {
      // By the name, so that an editor without the hardbreak node keeps
      // this plugin.
      if (child.type.name === 'hardbreak') found(pos + 1 + offset, child)
    })
    return false
  })
}

const hasBreak = (doc: Node, from: number, to: number) => {
  let found = false
  eachBreak(doc, from, to, () => {
    found = true
  })
  return found
}

/// This plugin replaces each break in a heading of level 3 to 6 with a space.
/// The markdown of such a heading has a space in place of the break, so the
/// editor then shows what the markdown keeps. A break gets into such a
/// heading when a block with lines becomes the heading, or when the level of
/// a heading with a break changes.
///
/// The plugin changes only the headings that a change touches. It does not
/// act on an undo, a redo, or a change with `addToHistory` set to `false`.
/// The space keeps the marks of the break. Thus a link across a soft break
/// stays one link.
export const headingBreakPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('MILKDOWN_HEADING_BREAK'),
    appendTransaction: (trs, _oldState, newState) => {
      // An undo or a redo gives back an earlier document. A change without
      // history, such as the new id of `syncHeadingIdPlugin` after an undo,
      // is not a change of the user.
      if (
        trs.some(
          (tr) =>
            isHistoryTransaction(tr) || tr.getMeta('addToHistory') === false
        )
      )
        return

      const breaks = new Map<number, Node>()
      changedRanges(trs, hasBreak).forEach(([from, to]) =>
        eachBreak(newState.doc, from, to, (pos, node) => breaks.set(pos, node))
      )
      if (!breaks.size) return

      const { tr } = newState
      // From the end, so that a replace does not move the next positions.
      ;[...breaks]
        .sort(([a], [b]) => b - a)
        .forEach(([pos, node]) =>
          tr.replaceWith(pos, pos + 1, newState.schema.text(' ', node.marks))
        )
      return tr
    },
  })
})

withMeta(headingBreakPlugin, {
  displayName: 'Prose<headingBreakPlugin>',
  group: 'Heading',
})
