import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/transformer'
import type { Handle, Options } from 'mdast-util-to-markdown'

import { $remark } from '@milkdown/utils'
import { defaultHandlers } from 'mdast-util-to-markdown'
import { visit } from 'unist-util-visit'

import { withMeta } from '../__internal__'
import {
  defaultBullet,
  defaultDelimiter,
  isBulletMarker,
  isOrderedDelimiter,
} from '../__internal__/list-marker'

/// The options of `remarkMarker`.
export interface RemarkMarkerOptions {
  /// Keep the marker of a list. It is `true` by default. Set it to
  /// `false` to write every list with the `bullet` and `bulletOrdered`
  /// options of `remarkStringifyOptionsCtx`, whatever the markdown had.
  list?: boolean
}

type ListNode = Node & {
  ordered?: boolean | null
  children: Node[]
  marker?: string
  delimiter?: string
}

type ListOptions = Pick<Options, 'bullet' | 'bulletOther' | 'bulletOrdered'>

// The number of an ordered list item has at most nine digits.
const ORDERED_ITEM_START = /^\d{1,9}(.)/

// The handler keeps the list options of the editor on the state of the
// serializer, for the time of one serialization.
const BASE = Symbol.for('milkdown.listMarker.options')

// Write a list with the marker it has: `marker` for a bullet list and
// `delimiter` for an ordered list. A list with none is written with the
// options of the editor, also when it is inside a list that has one. The
// handler of remark takes both from the options, so set them for the time
// it runs.
const listHandler: Handle = (node, parent, state, info) => {
  const { options } = state
  const { bullet, bulletOther, bulletOrdered } = options
  // The first list that is written sees the options before any list
  // changed them.
  const base = ((state as { [BASE]?: ListOptions })[BASE] ??= {
    bullet,
    bulletOther,
    bulletOrdered,
  })
  const { marker, delimiter } = node as {
    marker?: unknown
    delimiter?: unknown
  }

  if (node.ordered) {
    options.bulletOrdered = isOrderedDelimiter(delimiter)
      ? delimiter
      : base.bulletOrdered
  } else {
    options.bullet = isBulletMarker(marker) ? marker : base.bullet
    // Remark takes `bulletOther` for a list that comes right after another
    // list, and wants it to differ from `bullet`. Without the option it
    // picks one that does.
    options.bulletOther =
      base.bulletOther === options.bullet ? undefined : base.bulletOther
  }

  try {
    return defaultHandlers.list(node, parent, state, info)
  } finally {
    options.bullet = bullet
    options.bulletOther = bulletOther
    options.bulletOrdered = bulletOrdered
  }
}

/// @internal
/// Whether the editor keeps the marker of a list. It does when
/// `remarkMarker` is in use and its `list` option is not off.
export const keepsListMarker = (ctx: Ctx) =>
  ctx.isInjected(remarkMarker.options.key) &&
  ctx.get(remarkMarker.options.key).list !== false

/// This plugin keeps the `_` and `*` marker of an emphasis node and a
/// strong node. It also keeps the marker of a list: `-`, `*` or `+` for a
/// bullet list, and the `.` or `)` after the number for an ordered list.
///
/// It reads the markers from the markdown text, and it makes the
/// serializer write a list with the marker that the list has. The handler
/// for lists is an extension, so a list handler from another remark plugin
/// or from `remarkStringifyOptionsCtx` takes over.
///
/// A list keeps its marker only when that is not the marker that the
/// serializer writes anyway, the `bullet` or `bulletOrdered` option. So
/// with these options set, a list that was written with them stays as it
/// is, and a list with another marker keeps that one. To write every list
/// with the options, turn the list markers off:
///
/// ```typescript
/// ctx.set(remarkMarker.options.key, { list: false })
/// ```
export const remarkMarker = $remark<'remarkMarker', RemarkMarkerOptions>(
  'remarkMarker',
  (ctx) =>
    function (options) {
      const list = options?.list !== false
      if (list) {
        const data = this.data() as { toMarkdownExtensions?: unknown[] }
        data.toMarkdownExtensions ??= []
        data.toMarkdownExtensions.push({ handlers: { list: listHandler } })
      }

      return (tree, file) => {
        const source = file.value as string
        const bullet = defaultBullet(ctx)
        const delimiter = defaultDelimiter(ctx)

        // One walk over the tree for every kind of marker.
        visit(tree, (node: Node) => {
          if (node.type === 'strong' || node.type === 'emphasis') {
            ;(node as Node & { marker: string }).marker = source.charAt(
              node.position!.start.offset!
            )
            return
          }
          if (!list || node.type !== 'list') return

          // A list starts with the marker of its first item. A list item
          // that a plugin made has no position, and such a list has no
          // marker.
          const listNode = node as ListNode
          const offset = listNode.children[0]?.position?.start.offset
          if (offset == null) return

          // The marker that the serializer writes anyway is not kept.
          // A list that the editor made has none either, so both read
          // back as the same list.
          if (listNode.ordered) {
            const start = source.slice(offset, offset + 10)
            const found = ORDERED_ITEM_START.exec(start)?.[1]
            if (isOrderedDelimiter(found) && found !== delimiter)
              listNode.delimiter = found
          } else {
            const found = source.charAt(offset)
            if (isBulletMarker(found) && found !== bullet)
              listNode.marker = found
          }
        })
      }
    },
  {}
)

withMeta(remarkMarker.plugin, {
  displayName: 'Remark<remarkMarker>',
  group: 'Remark',
})

withMeta(remarkMarker.options, {
  displayName: 'RemarkConfig<remarkMarker>',
  group: 'Remark',
})
