import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { AttrStep } from '@milkdown/prose/transform'
import { $prose } from '@milkdown/utils'

import { isOneLineHeading, withMeta } from '../__internal__'

// One range, in the last document, that holds each change of the
// transactions. One range keeps this linear in the number of steps.
function changedRange(trs: readonly Transaction[]): [number, number] | null {
  let range: [number, number] | null = null
  const add = (from: number, to: number) => {
    range = range
      ? [Math.min(range[0], from), Math.max(range[1], to)]
      : [from, to]
  }
  trs.forEach((tr) => {
    tr.steps.forEach((step, index) => {
      const map = tr.mapping.maps[index]!
      if (range) range = [map.map(range[0], -1), map.map(range[1], 1)]
      map.forEach((_oldFrom, _oldTo, from, to) => add(from, to))
      // An attribute step, such as a new level, has an empty map.
      if (step instanceof AttrStep) add(step.pos, step.pos + 1)
    })
  })
  return range
}

/// This plugin replaces each break in a heading of level 3 to 6 with a space.
/// The markdown of such a heading has a space in place of the break, so the
/// editor then shows what the markdown keeps. A break gets into such a
/// heading when a block with lines becomes the heading, or when the level of
/// a heading with a break changes.
///
/// The space keeps the marks of the break. Thus a link across a soft break
/// stays one link.
export const headingBreakPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('MILKDOWN_HEADING_BREAK'),
    appendTransaction: (trs, _oldState, newState) => {
      const range = changedRange(trs)
      if (!range) return

      const breaks: { pos: number; node: Node }[] = []
      newState.doc.nodesBetween(range[0], range[1], (node, pos) => {
        if (!node.isTextblock) return true
        if (!isOneLineHeading(node)) return false

        // All the descendants, because an inline node such as an MDX
        // element can hold a break.
        node.descendants((child, offset) => {
          // By the name, so that an editor without the hardbreak node keeps
          // this plugin.
          if (child.type.name === 'hardbreak')
            breaks.push({ pos: pos + 1 + offset, node: child })
        })
        return false
      })
      if (!breaks.length) return

      const { tr } = newState
      // From the end, so that a replace does not move the next positions.
      breaks
        .sort((a, b) => b.pos - a.pos)
        .forEach(({ pos, node }) =>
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
