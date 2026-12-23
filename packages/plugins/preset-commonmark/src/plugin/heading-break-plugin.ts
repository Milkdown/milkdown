import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { isOneLineHeading, withMeta } from '../__internal__'

/// This plugin replaces each break in a heading of level 3 to 6 with a space.
/// The markdown of such a heading has a space in place of the break, so the
/// editor then shows what the markdown keeps. A break gets into such a
/// heading when a block with lines becomes the heading, or when the level of
/// a heading with a break changes.
export const headingBreakPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('MILKDOWN_HEADING_BREAK'),
    appendTransaction: (trs, _oldState, newState) => {
      if (!trs.some((tr) => tr.docChanged)) return

      // The ranges that the transactions changed, in newState.doc.
      let ranges: [number, number][] = []
      trs.forEach((tr) => {
        tr.mapping.maps.forEach((map) => {
          ranges = ranges.map(([from, to]) => [
            map.map(from, -1),
            map.map(to, 1),
          ])
          map.forEach((_oldFrom, _oldTo, from, to) => {
            ranges.push([from, to])
          })
        })
      })

      const breaks = new Set<number>()
      ranges.forEach(([from, to]) => {
        newState.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isTextblock) return true
          if (!isOneLineHeading(node)) return false

          node.forEach((child, offset) => {
            // By the name, so that an editor without the hardbreak node keeps
            // this plugin.
            if (child.type.name === 'hardbreak') breaks.add(pos + 1 + offset)
          })
          return false
        })
      })
      if (!breaks.size) return

      const { tr } = newState
      // From the end, so that a replace does not move the next positions.
      ;[...breaks]
        .sort((a, b) => b - a)
        .forEach((pos) =>
          tr.replaceWith(pos, pos + 1, newState.schema.text(' '))
        )
      return tr
    },
  })
})

withMeta(headingBreakPlugin, {
  displayName: 'Prose<headingBreakPlugin>',
  group: 'Heading',
})
