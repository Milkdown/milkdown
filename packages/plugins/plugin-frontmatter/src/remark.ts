import type { Node, RemarkPluginRaw } from '@milkdown/transformer'
import type { $Remark } from '@milkdown/utils'
import type { Options } from 'remark-frontmatter'

import { $remark } from '@milkdown/utils'
import remarkFrontmatter from 'remark-frontmatter'

import { matterTypesOf } from './__internal__/matter-types'
import { withMeta } from './__internal__/with-meta'

/// Options for `remarkFrontmatterPlugin`. They are the options of
/// [remark-frontmatter](https://github.com/remarkjs/remark-frontmatter):
/// `'yaml'`, `'toml'`, a custom matter, or a list of these.
///
/// The `type` of a custom matter must not be the type of another mdast
/// node, such as `code` or `paragraph`.
///
/// Matters that have the same opening fence are not clear: the parser
/// takes the first of them that it can close, in the order of the list.
/// The commands do not take the format of a later one. When two matters
/// have the same type, the serializer writes the last of them.
export type FrontmatterOptions = Options

/// This plugin adds the syntax of frontmatter to the parser and the
/// serializer, with
/// [remark-frontmatter](https://github.com/remarkjs/remark-frontmatter).
///
/// The default option is `'yaml'`. Set the options to read other
/// formats, such as `['yaml', 'toml']`:
///
/// ```typescript
/// Editor.make().config((ctx) => {
///   ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml'])
/// })
/// ```
///
/// The editor reads the options once, when it is created. Set them in
/// `editor.config`.
///
/// A frontmatter is only valid at the first byte of the document. A matter
/// in another place, such as a custom matter with `anywhere: true`,
/// becomes a code block. See `remarkFrontmatterFirstPlugin`.
export const remarkFrontmatterPlugin: $Remark<
  'remarkFrontmatter',
  FrontmatterOptions
> = $remark<'remarkFrontmatter', FrontmatterOptions>(
  'remarkFrontmatter',
  () => remarkFrontmatter as RemarkPluginRaw<FrontmatterOptions>,
  'yaml'
)

withMeta(remarkFrontmatterPlugin.plugin, {
  displayName: 'Remark<remarkFrontmatter>',
  group: 'Frontmatter',
})

withMeta(remarkFrontmatterPlugin.options, {
  displayName: 'RemarkConfig<remarkFrontmatter>',
  group: 'Frontmatter',
})

interface MdastNode extends Node {
  value?: unknown
  children?: MdastNode[]
}

// Whether the matter at `index` of the root starts at the first byte of
// the document. A matter with no position counts when it is the first
// child.
function atStart(node: MdastNode, index: number) {
  const offset = node.position?.start.offset
  return offset == null ? index === 0 : offset === 0
}

/// A frontmatter is valid only at the first byte of the document. This
/// plugin replaces every other matter with a code block: the language is
/// the type of the matter, such as `yaml`, and the text is the text of
/// the matter. No text gets lost. A matter with no position is valid as
/// the first child of the root.
///
/// A matter can be in another place when a custom matter has
/// `anywhere: true`, when `remarkMdxRecoverPlugin` of `plugin-mdx` parses
/// a piece of the text on its own, or when another remark plugin makes
/// one. The doc node does not allow a frontmatter there.
///
/// The plugin looks at all nodes of the tree. A matter can also be in a
/// node that holds blocks, such as a JSX element of `plugin-mdx`, where
/// the text starts at the first column. The plugin reads the types of
/// the matters from the options of `remarkFrontmatterPlugin`, at the same
/// time as that plugin. The code block keeps the position of the matter,
/// so source preservation keeps its text.
export const remarkFrontmatterFirstPlugin: $Remark<
  'remarkFrontmatterFirst',
  Record<string, never>
> = $remark<'remarkFrontmatterFirst', Record<string, never>>(
  'remarkFrontmatterFirst',
  (ctx) => {
    const types = matterTypesOf(ctx.get(remarkFrontmatterPlugin.options.key))
    const visit = (parent: MdastNode, isRoot: boolean) => {
      const { children } = parent
      children?.forEach((child, index) => {
        if (!types.has(child.type)) {
          visit(child, false)
          return
        }
        if (isRoot && atStart(child, index)) return
        children[index] = {
          type: 'code',
          lang: child.type,
          meta: null,
          value: typeof child.value === 'string' ? child.value : '',
          ...(child.position ? { position: child.position } : null),
        } as MdastNode
      })
    }
    return (() => (tree: Node) => {
      visit(tree as MdastNode, true)
    }) as RemarkPluginRaw<Record<string, never>>
  }
)

withMeta(remarkFrontmatterFirstPlugin.plugin, {
  displayName: 'Remark<remarkFrontmatterFirst>',
  group: 'Frontmatter',
})

withMeta(remarkFrontmatterFirstPlugin.options, {
  displayName: 'RemarkConfig<remarkFrontmatterFirst>',
  group: 'Frontmatter',
})
