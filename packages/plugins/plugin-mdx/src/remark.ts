import type { RemarkPluginRaw } from '@milkdown/transformer'

import { $remark } from '@milkdown/utils'
import remarkMdx from 'remark-mdx'

import { withMeta } from './__internal__/with-meta'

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
