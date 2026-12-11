import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node, RemarkPluginRaw } from '@milkdown/transformer'

import {
  blockContainerTypes,
  remarkPreserveEmptyLinePlugin,
} from '@milkdown/preset-commonmark'
import { $remark } from '@milkdown/utils'
import remarkMdx from 'remark-mdx'
import { SKIP, visitParents } from 'unist-util-visit-parents'

import type { RecoverNode } from './recover'

import { withMeta } from './__internal__/with-meta'
import { MDX_INVALID, parseWithRecovery } from './recover'

/// This plugin adds the syntax of MDX to the parser and the serializer,
/// with [remark-mdx](https://github.com/mdx-js/mdx/tree/main/packages/remark-mdx).
///
/// MDX is not a superset of markdown. With this plugin HTML is read as
/// JSX, so `<br>` is an error, and so is an autolink `<https://…>`.
/// Indented code is a paragraph. `{` and `<` in text need an escape.
export const remarkMdxPlugin = $remark(
  'remarkMdx',
  () => remarkMdx as RemarkPluginRaw<Record<string, never>>
)

withMeta(remarkMdxPlugin.plugin, {
  displayName: 'Remark<remarkMdx>',
  group: 'Mdx',
})

withMeta(remarkMdxPlugin.options, {
  displayName: 'RemarkConfig<remarkMdx>',
  group: 'Mdx',
})

/// Options for `remarkMdxRecoverPlugin`.
export interface MdxRecoverOptions {
  /// How many pieces of a text the parser may fail on. The text that
  /// still fails after that is kept as one piece.
  maxAttempts: number
}

interface ParserHost {
  parser?: (document: string, file: unknown) => unknown
  data: () => { toMarkdownExtensions?: unknown[] }
}

/// The parser of MDX throws on text that is not valid MDX, and the parser
/// of markdown never does. This plugin catches that: the piece of text
/// with the error becomes an `mdx_invalid` node that keeps the text as it
/// is, and the text around it is parsed as usual.
///
/// A piece is the lines around the error, up to the next blank line on
/// each side. Text that is indented after a blank line stays with the
/// item of a list above it, so an error in a list item takes the item
/// and what is indented below it. An error inside a component takes the
/// tags of the component with it, one after the other, since a tag with
/// no partner is an error too. No text gets lost.
export const remarkMdxRecoverPlugin = $remark<
  'remarkMdxRecover',
  MdxRecoverOptions
>(
  'remarkMdxRecover',
  () =>
    function (this: unknown, options) {
      const host = this as ParserHost
      const data = host.data()
      data.toMarkdownExtensions ??= []
      data.toMarkdownExtensions.push({
        handlers: {
          [MDX_INVALID]: (node: { value?: string }) => node.value ?? '',
        },
      })

      const { parser } = host
      if (!parser) return
      const attempts = options?.maxAttempts ?? 32
      host.parser = (document, file) =>
        parseWithRecovery(
          document,
          (text) => parser(text, file) as RecoverNode,
          attempts
        )
    } as RemarkPluginRaw<MdxRecoverOptions>,
  { maxAttempts: 32 }
)

withMeta(remarkMdxRecoverPlugin.plugin, {
  displayName: 'Remark<remarkMdxRecover>',
  group: 'Mdx',
})

withMeta(remarkMdxRecoverPlugin.options, {
  displayName: 'RemarkConfig<remarkMdxRecover>',
  group: 'Mdx',
})

const FLOW_ELEMENT = 'mdxJsxFlowElement'
const TEXT_ELEMENT = 'mdxJsxTextElement'

// The containers of the commonmark preset, for an editor that does not
// have the slice.
const DEFAULT_BLOCK_CONTAINERS: readonly string[] = [
  'root',
  'blockquote',
  'listItem',
  'footnoteDefinition',
]

// The same parents as in `remarkPreserveEmptyLinePlugin`.
const PLACEHOLDER_PARENTS: ReadonlySet<string> = new Set([
  'paragraph',
  'tableCell',
])

type JsxNode = Node & {
  name?: string | null
  attributes?: unknown[]
  children?: Node[]
}

const isPlaceholder = (node: Node) => {
  if (node.type !== FLOW_ELEMENT && node.type !== TEXT_ELEMENT) return false
  const { name, attributes, children } = node as JsxNode
  return name === 'br' && !attributes?.length && !children?.length
}

/// The serializer writes an empty paragraph as `<br />`. Without MDX that
/// is HTML, and `remarkPreserveEmptyLinePlugin` makes it an empty
/// paragraph again. With MDX it is a JSX element, which that plugin does
/// not look at. This plugin does the same for the element: a `<br />`
/// with no attributes is an empty paragraph when it is alone in a
/// paragraph or a table cell, or on its own between blocks.
///
/// The serializer writes the `<br />` only while
/// `remarkPreserveEmptyLinePlugin` is in use. Without that plugin an
/// empty paragraph has no markdown form, so this plugin leaves every
/// `<br />` the element it is.
export const remarkMdxEmptyLinePlugin = $remark(
  'remarkMdxEmptyLine',
  (ctx) => () => (tree: Node) => {
    if (!ctx.isInjected(remarkPreserveEmptyLinePlugin.options.key)) return

    const containers = new Set<string>(
      ctx.isInjected(blockContainerTypes.key)
        ? ctx.get(blockContainerTypes.key)
        : DEFAULT_BLOCK_CONTAINERS
    )
    containers.add(FLOW_ELEMENT)

    visitParents(tree, isPlaceholder, (node: Node, parents: Node[]) => {
      const parent = parents.at(-1) as JsxNode | undefined
      if (!parent) return undefined

      if (node.type === TEXT_ELEMENT) {
        if (
          PLACEHOLDER_PARENTS.has(parent.type) &&
          parent.children?.length === 1
        )
          parent.children = []
        return undefined
      }

      if (!containers.has(parent.type)) return undefined
      const paragraph = node as JsxNode
      paragraph.type = 'paragraph'
      paragraph.children = []
      delete paragraph.name
      delete paragraph.attributes
      return SKIP
    })
  }
)

withMeta(remarkMdxEmptyLinePlugin.plugin, {
  displayName: 'Remark<remarkMdxEmptyLine>',
  group: 'Mdx',
})

withMeta(remarkMdxEmptyLinePlugin.options, {
  displayName: 'RemarkConfig<remarkMdxEmptyLine>',
  group: 'Mdx',
})

/// A JSX element between blocks holds blocks. This plugin adds it to
/// `blockContainerTypes` of the commonmark preset, so the plugins that
/// read the slice treat it as such.
export const mdxBlockContainer: MilkdownPlugin = (ctx) => async () => {
  // Every slice is injected before the first plugin gets here. An editor
  // without the preset has no slice to add to.
  const update = (change: (types: readonly string[]) => readonly string[]) => {
    if (ctx.isInjected(blockContainerTypes.key))
      ctx.update(blockContainerTypes.key, change)
  }

  // An entry that was there already belongs to someone else, and it
  // stays when this plugin goes.
  let added = false
  update((types) => {
    if (types.includes(FLOW_ELEMENT)) return types
    added = true
    return [...types, FLOW_ELEMENT]
  })
  return () => {
    if (added) update((types) => types.filter((type) => type !== FLOW_ELEMENT))
  }
}

withMeta(mdxBlockContainer, {
  displayName: 'Ctx<mdxBlockContainer>',
  group: 'Mdx',
})
