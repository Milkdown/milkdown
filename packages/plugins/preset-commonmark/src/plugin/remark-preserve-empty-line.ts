import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/transformer'
import type { Join } from 'mdast-util-to-markdown'

import { $remark } from '@milkdown/utils'
import { SKIP, visitParents } from 'unist-util-visit-parents'

import { isBrHtmlValue, withMeta } from '../__internal__'
import { getBlockContainerTypes } from './block-container-types'

type ParentNode = Node & { children: Node[] }

// The serializer emits its empty-line placeholder in two shapes. The
// first is a lone <br /> inside a paragraph, or inside a table cell,
// where mdast flattens a paragraph. The second is a <br /> directly
// inside a block container, before `remarkHtmlTransformer` wraps it.
// This plugin folds those two shapes back into empty paragraphs and
// keeps every other <br> as user-authored inline HTML.
//
// 'tableCell' is a GFM type, and it ships here for the same
// compatibility reason as the `blockContainerTypes` defaults. A phrasing
// container has no registration point, unlike a flow container. That is
// deliberate: this preset's serializer defines the placeholder shapes,
// and a third-party phrasing container that emits its own placeholder
// folds it in its own remark plugin. Never add a phrasing type to
// `blockContainerTypes`. See its doc comment.
const PLACEHOLDER_PARENTS = new Set(['paragraph', 'tableCell'])

function visitEmptyLine(ast: Node, blockContainers: ReadonlySet<string>) {
  return visitParents(
    ast,
    (node: Node) =>
      node.type === 'html' &&
      isBrHtmlValue((node as Node & { value?: string }).value),
    (node: Node, parents: Node[]) => {
      const parent = parents[parents.length - 1] as ParentNode | undefined
      if (!parent) return undefined

      if (PLACEHOLDER_PARENTS.has(parent.type)) {
        if (parent.children.length === 1) parent.children = []
        return undefined
      }

      if (blockContainers.has(parent.type)) {
        // The <br> sits directly in block content, which only happens when
        // `remarkHtmlTransformer` has not wrapped it (standalone
        // composition). Left alone it would be an inline atom in a
        // block-only position and the parser would drop the entire
        // container, so fold it into an empty paragraph in place; SKIP so
        // the rewritten node is not revisited.
        const mutable = node as ParentNode & { value?: string }
        mutable.children = []
        delete mutable.value
        mutable.type = 'paragraph'
        return SKIP
      }

      // Under any other parent, such as a heading, a link, an emphasis
      // or an unknown container, the <br> is user content. Keep it, the
      // same as any other inline html tag.
      return undefined
    }
  )
}

// A placeholder that is alone on its line starts an HTML block, and
// that block ends at a blank line only. A tight list item has no blank
// line between its children, so the block on the next line would be read
// as part of the HTML. Put a blank line after the placeholder there. The
// item reads back as a loose one, which is the only way markdown has to
// keep the two apart.
//
// A paragraph after the placeholder gets a blank line from remark
// already. The placeholder of a task item comes after the checkbox on
// the same line, so it starts no HTML block.
const joinPlaceholder: Join = (left, _right, parent) => {
  if (left.type !== 'paragraph' || left.children?.length !== 1) return
  const child = left.children[0]!
  if (child.type !== 'html' || !isBrHtmlValue(child.value)) return
  if (!('spread' in parent) || parent.spread !== false) return
  if (
    parent.type === 'listItem' &&
    typeof parent.checked === 'boolean' &&
    parent.children[0] === left
  )
    return
  return 1
}

/// @internal
/// Whether the serializer writes an empty paragraph as the `<br />`
/// placeholder. It does while `remarkPreserveEmptyLinePlugin` is in use.
export const preservesEmptyLine = (ctx: Ctx) =>
  // The slice type, not the string id: string lookups scan every
  // registered slice.
  ctx.isInjected(remarkPreserveEmptyLinePlugin.options.key)

/// This plugin makes the empty-line placeholder of the serializer
/// round-trip. The serializer writes a preserved empty paragraph as a
/// lone `<br />`. See `paragraphSchema`. On load this plugin folds the
/// placeholder back into an empty paragraph. A placeholder is a `<br>`
/// that is the only child of a paragraph or a table cell, or a `<br>`
/// that sits on its own between blocks. Any other `<br>` is
/// user-authored HTML and stays, for example one with siblings or one
/// inside a heading, a link or an emphasis.
///
/// In the composed presets `remarkHtmlTransformer` runs first and wraps
/// block-level HTML into paragraphs; this plugin also folds unwrapped
/// block-level `<br>`s itself, so it stays safe without the transformer.
///
/// A placeholder gets a blank line after it where the block on the next
/// line would be read as part of it, as in a tight list item. A tight
/// list item that starts with a block other than a paragraph, such as
/// `- ***`, gets no placeholder for the empty paragraph that the schema
/// puts before that block.
///
/// The serializer writes the placeholder only while this plugin is in
/// use. To write no `<br />` for an empty paragraph, leave the plugin out
/// of the preset. An empty paragraph then has no markdown form. The
/// serializer does not write it, so it is gone after a reload, and the
/// blocks around it read back the same.
///
/// ```typescript
/// const plugins = commonmark.filter(
///   (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
/// )
/// ```
export const remarkPreserveEmptyLinePlugin = $remark(
  'remark-preserve-empty-line',
  (ctx) =>
    function () {
      const data = this.data() as { toMarkdownExtensions?: unknown[] }
      data.toMarkdownExtensions ??= []
      data.toMarkdownExtensions.push({ join: [joinPlaceholder] })

      return (ast: Node) =>
        // Read per run so containers registered after setup are picked up.
        visitEmptyLine(ast, getBlockContainerTypes(ctx))
    }
)

withMeta(remarkPreserveEmptyLinePlugin.plugin, {
  displayName: 'Remark<remarkPreserveEmptyLine>',
  group: 'Remark',
})

withMeta(remarkPreserveEmptyLinePlugin.options, {
  displayName: 'RemarkConfig<remarkPreserveEmptyLine>',
  group: 'Remark',
})
