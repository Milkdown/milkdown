import type { $Remark } from '@milkdown/utils'
import type { Options } from 'remark-gfm'

import { $remark } from '@milkdown/utils'
import remarkGFM from 'remark-gfm'

import { withMeta } from '../__internal__'
import { padShortRows } from '../__internal__/pad-short-rows'

interface FlowNode {
  type: string
  children?: FlowNode[]
  spread?: boolean | null
}

// The blank lines between two blocks, or nothing to let the serializer
// decide.
//
// The serializer writes the blocks of a tight list item without a blank
// line between them. A row of a table cannot continue a paragraph from a
// shallower container: the parser reads it as more text of that
// paragraph. So a table after a container that ends with a paragraph
// needs a blank line.
function joinTable(
  left: FlowNode,
  right: FlowNode,
  parent: FlowNode
): number | undefined {
  if (right.type !== 'table' || parent.spread !== false) return

  let tail = left
  while (
    (tail.type === 'blockquote' ||
      tail.type === 'list' ||
      tail.type === 'listItem') &&
    tail.children?.length
  )
    tail = tail.children[tail.children.length - 1]!

  if (tail === left) return
  return tail.type === 'paragraph' || tail.type === 'definition' ? 1 : undefined
}

/// This plugin wraps
/// [remark-gfm](https://github.com/remarkjs/remark-gfm).
///
/// Its options decide how a table is written. By default the serializer
/// pads every cell so the pipes line up. Turn that off with
/// `tablePipeAlign`:
///
/// ```typescript
/// ctx.set(remarkGFMPlugin.options.key, { tablePipeAlign: false })
/// ```
///
/// The plugin also keeps a table apart from the text before it. In a tight
/// list item, a table that follows a nested list or a block quote gets a
/// blank line before it.
///
/// When it parses a table, it adds the empty cells that a short body row
/// leaves out.
export const remarkGFMPlugin: $Remark<'remarkGFM', Options | null | undefined> =
  $remark(
    'remarkGFM',
    () =>
      function (options) {
        remarkGFM.call(this, options)

        const data = this.data() as { toMarkdownExtensions?: unknown[] }
        data.toMarkdownExtensions ??= []
        data.toMarkdownExtensions.push({ join: [joinTable] })

        return padShortRows
      }
  )

withMeta(remarkGFMPlugin.plugin, {
  displayName: 'Remark<remarkGFMPlugin>',
  group: 'Remark',
})

withMeta(remarkGFMPlugin.options, {
  displayName: 'RemarkConfig<remarkGFMPlugin>',
  group: 'Remark',
})
