import type { Node, NodeParserSpec, Root } from '@milkdown/transformer'

import { remarkCtx, schemaCtx } from '@milkdown/core'
import { $remark } from '@milkdown/utils'
import { SKIP, visit } from 'unist-util-visit'

import { withMeta } from '../__internal__'
import { getBlockContainerTypes } from './block-container-types'

type ParentNode = Node & { children: Node[] }
type Spec = { parseMarkdown?: Pick<NodeParserSpec, 'match'> }

/// This plugin keeps markdown that the schema has no node or mark for as
/// text. Without it the parser throws on such markdown.
///
/// An editor that leaves a node out of a preset still gets markdown with
/// the syntax of that node: from a file, from a paste or from
/// `replaceAll`. With this plugin an image in an editor with no image
/// node is the text `![alt](url)`, and a thematic break in an editor with
/// no such node is a paragraph with the text `---`. The text is what the
/// markdown has for the node, so nothing is lost, and the serializer
/// writes it as text.
///
/// It is not part of the `commonmark` preset. Add it after the presets
/// and after every other remark plugin, so that it sees the tree the
/// parser gets:
///
/// ```typescript
/// Editor.make().use(commonmark).use(remarkUnsupportedPlugin)
/// ```
///
/// It asks every node and mark of the schema whether it matches, the same
/// way the parser does. A node inside one of `blockContainerTypes`
/// becomes a paragraph, and any other node becomes text.
///
/// A node that a remark plugin made has no text in the markdown, so the
/// text is what the serializer writes for the node. A reference to a
/// definition is such a node: an image `![alt][id]` is the text
/// `![alt](url)`, with the URL of the definition. A node that the
/// serializer cannot write is taken out.
export const remarkUnsupportedPlugin = $remark(
  'remarkUnsupported',
  (ctx) => () => (tree: Node, file) => {
    const schema = ctx.get(schemaCtx)
    const specs = [
      ...Object.values(schema.nodes),
      ...Object.values(schema.marks),
    ].map((type) => (type.spec as Spec).parseMarkdown)
    const supported = (node: Node) =>
      specs.some((spec) => spec?.match(node as never))

    const source = String(file.value)
    const blockContainers = getBlockContainerTypes(ctx)

    // The text that the markdown has for a node. A node that a remark
    // plugin made is not in the markdown, so write it. A reference to a
    // definition is such a node: `remarkInlineLinkPlugin` replaces it.
    const textOf = (node: Node, inBlock: boolean) => {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start != null && end != null) return source.slice(start, end)

      const block = inBlock ? node : { type: 'paragraph', children: [node] }
      try {
        const root = { type: 'root', children: [block] } as Root
        return ctx.get(remarkCtx).stringify(root).trimEnd()
      } catch {
        // The serializer has no handler for the node either.
        return ''
      }
    }

    visit(tree, (node: Node, index, parent: ParentNode | undefined) => {
      if (!parent || index == null || supported(node)) return undefined

      const inBlock = blockContainers.has(parent.type)
      const value = textOf(node, inBlock)
      if (!value) {
        parent.children.splice(index, 1)
        return [SKIP, index] as const
      }

      const text: Node & { value: string } = {
        type: 'text',
        value,
        position: node.position,
      }
      const paragraph: ParentNode = {
        type: 'paragraph',
        children: [text],
        position: node.position,
      }
      parent.children[index] = inBlock ? paragraph : text
      return SKIP
    })
  }
)

withMeta(remarkUnsupportedPlugin.plugin, {
  displayName: 'Remark<remarkUnsupportedPlugin>',
  group: 'Remark',
})

withMeta(remarkUnsupportedPlugin.options, {
  displayName: 'RemarkConfig<remarkUnsupportedPlugin>',
  group: 'Remark',
})
