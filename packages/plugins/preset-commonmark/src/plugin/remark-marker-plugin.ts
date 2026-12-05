import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/transformer'
import type { Options as FromMarkdownOptions } from 'mdast-util-from-markdown'
import type { Handle } from 'mdast-util-to-markdown'

import { $remark } from '@milkdown/utils'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { defaultHandlers } from 'mdast-util-to-markdown'
import { visit } from 'unist-util-visit'

import type { MarkerContext } from '../__internal__'

import {
  attentionHandler,
  isBulletMarker,
  isOrderedDelimiter,
  keepMarkerIn,
  markerContextOf,
  withMeta,
} from '../__internal__'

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

// The number of an ordered list item has at most nine digits.
const ORDERED_ITEM_START = /^\d{1,9}(.)/

// Write a list with the marker it has: `marker` for a bullet list and
// `delimiter` for an ordered list. The handler of remark takes both from
// the options, so set them for the time it runs. A list inside this one
// that has no marker of its own gets the same marker.
const listHandler: Handle = (node, parent, state, info) => {
  const { bullet, bulletOther, bulletOrdered } = state.options
  const { marker, delimiter } = node as {
    marker?: unknown
    delimiter?: unknown
  }

  if (!node.ordered && isBulletMarker(marker)) {
    state.options.bullet = marker
    // Remark takes `bulletOther` for a list that comes right after another
    // list, and wants it to differ from `bullet`. Without the option it
    // picks one that does.
    if (bulletOther === marker) state.options.bulletOther = undefined
  }
  if (node.ordered && isOrderedDelimiter(delimiter))
    state.options.bulletOrdered = delimiter

  try {
    return defaultHandlers.list(node, parent, state, info)
  } finally {
    state.options.bullet = bullet
    state.options.bulletOther = bulletOther
    state.options.bulletOrdered = bulletOrdered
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
/// serializer write a node with the marker that the node has. The
/// handlers are an extension, so a handler from another remark plugin or
/// from `remarkStringifyOptionsCtx` takes over.
///
/// A strong node or an emphasis node takes the other marker only where
/// its own marker does not read back, as for `__a__` right before `_b_`.
/// The plugin writes a paragraph and a heading with the marker of each
/// mark first, and reads the markdown back with the extensions of the
/// editor to check it.
///
/// A list keeps the marker that the markdown has, whatever the `bullet`
/// and `bulletOrdered` options of `remarkStringifyOptionsCtx` are. These
/// options are for a list with no marker, for example one that a command
/// made. To write every list with the options, turn the list markers off:
///
/// ```typescript
/// ctx.set(remarkMarker.options.key, { list: false })
/// ```
///
/// The marker says how a list is written, not what is in it. Leave the
/// `marker` attribute of a bullet list and the `delimiter` attribute of
/// an ordered list out when two documents are compared, as the diff and
/// the streaming plugin do by default.
export const remarkMarker = $remark<'remarkMarker', RemarkMarkerOptions>(
  'remarkMarker',
  () =>
    function (options) {
      const list = options?.list !== false
      const data = this.data() as {
        toMarkdownExtensions?: unknown[]
        micromarkExtensions?: FromMarkdownOptions['extensions']
        fromMarkdownExtensions?: FromMarkdownOptions['mdastExtensions']
        markerContext?: MarkerContext
      }
      data.toMarkdownExtensions ??= []
      const context = markerContextOf(data)
      // Read markdown back the way the editor reads it, with the
      // extensions of every plugin, also the ones added after this one.
      const parse = (markdown: string) =>
        fromMarkdown(markdown, {
          extensions: data.micromarkExtensions,
          mdastExtensions: data.fromMarkdownExtensions,
        })
      // A later extension wins. Put this one first, so a handler from any
      // other remark plugin takes over, also from one that was added
      // before this plugin.
      data.toMarkdownExtensions.unshift({
        handlers: {
          strong: attentionHandler('strong', 2, context),
          emphasis: attentionHandler('emphasis', 1, context),
          paragraph: keepMarkerIn(defaultHandlers.paragraph, parse, context),
          heading: keepMarkerIn(defaultHandlers.heading, parse, context),
          ...(list ? { list: listHandler } : {}),
        },
      })

      return (tree, file) => {
        const source = file.value as string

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

          if (listNode.ordered) {
            const start = source.slice(offset, offset + 10)
            const delimiter = ORDERED_ITEM_START.exec(start)?.[1]
            if (isOrderedDelimiter(delimiter)) listNode.delimiter = delimiter
          } else {
            const marker = source.charAt(offset)
            if (isBulletMarker(marker)) listNode.marker = marker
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
