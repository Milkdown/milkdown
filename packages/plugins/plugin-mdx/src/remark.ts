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
  data: () => {
    toMarkdownExtensions?: unknown[]
    fromMarkdownExtensions?: unknown[]
  }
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
const FLOW_EXPRESSION = 'mdxFlowExpression'
const TEXT_EXPRESSION = 'mdxTextExpression'

// The blocks that hold a line of text with an expression in it.
const TEXT_BLOCKS: ReadonlySet<string> = new Set(['paragraph', 'heading'])

// What the parser gives a handler of a token as `this`. The first node
// of the stack is the tree of the run.
interface CompileContext {
  stack: Node[]
}

interface PrefixToken {
  start: { column: number }
  end: { column: number; offset: number }
}

type ExpressionNode = Node & {
  value?: string
  position?: { start: { offset?: number } }
}

const isExpression = (node: Node) =>
  node.type === FLOW_EXPRESSION || node.type === TEXT_EXPRESSION

// Take up to `indent` characters of white space from the start of each
// line of `value` after the first.
const dedent = (value: string, indent: number) =>
  value.replace(
    /(\r\n|\r|\n)([ \t]+)/g,
    (_match, eol: string, space: string) =>
      eol + space.slice(Math.min(indent, space.length))
  )

/// An expression of many lines in a component got more white space each
/// time the document was read and written. The serializer writes a line
/// of an expression after the first with two spaces, and then it writes
/// each line of the content of a component with two spaces for each
/// component around it. The parser takes two spaces from a line of an
/// expression, and no more.
///
/// This plugin takes the rest. A line of an expression after the first
/// loses as much white space as there is before the block that the
/// expression is in: the expression itself between blocks, or the
/// paragraph or the heading of an expression in a line of text. An
/// expression that is not indented stays as it is, and so does the value
/// of an attribute.
export const remarkMdxExpressionIndentPlugin = $remark(
  'remarkMdxExpressionIndent',
  () =>
    function (this: unknown) {
      const data = (this as ParserHost).data()
      // The width of the white space before a block, by the offset of
      // the block. Each run of the parser has a tree of its own, and the
      // widths are kept by that tree. So the widths of a run that failed
      // are never read: its tree is not given to the transform.
      const prefixes = new WeakMap<Node, Map<number, number>>()

      const transform = (tree: Node) => {
        const widths = prefixes.get(tree)
        if (!widths) return
        visitParents(tree, isExpression, (node: Node, parents: Node[]) => {
          const block =
            node.type === FLOW_EXPRESSION
              ? node
              : [...parents]
                  .reverse()
                  .find((parent) => TEXT_BLOCKS.has(parent.type))
          const offset = (block as ExpressionNode | undefined)?.position?.start
            .offset
          const indent = offset == null ? undefined : widths.get(offset)
          const expression = node as ExpressionNode
          if (indent && expression.value)
            expression.value = dedent(expression.value, indent)
        })
      }

      data.fromMarkdownExtensions ??= []
      data.fromMarkdownExtensions.push({
        enter: {
          linePrefix(this: CompileContext, token: PrefixToken) {
            const tree = this.stack[0]
            if (!tree) return
            let widths = prefixes.get(tree)
            if (!widths) prefixes.set(tree, (widths = new Map()))
            widths.set(token.end.offset, token.end.column - token.start.column)
          },
        },
        transforms: [transform],
      })
    } as RemarkPluginRaw<Record<string, never>>
)

withMeta(remarkMdxExpressionIndentPlugin.plugin, {
  displayName: 'Remark<remarkMdxExpressionIndent>',
  group: 'Mdx',
})

withMeta(remarkMdxExpressionIndentPlugin.options, {
  displayName: 'RemarkConfig<remarkMdxExpressionIndent>',
  group: 'Mdx',
})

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
  displayName: 'Config<mdxBlockContainer>',
  // The plugin changes a slice of another plugin. It injects no slice.
  kind: 'Config',
  target: 'mdxBlockContainer',
  group: 'Mdx',
})
