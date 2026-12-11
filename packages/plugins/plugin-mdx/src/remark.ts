import type { RemarkPluginRaw } from '@milkdown/transformer'

import { $remark } from '@milkdown/utils'
import remarkMdx from 'remark-mdx'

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
