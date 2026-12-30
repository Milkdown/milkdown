import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { NodeSchema } from '@milkdown/transformer'

import { docSchema } from '@milkdown/preset-commonmark'
import { $nodeSchema } from '@milkdown/utils'

import { matterTypesOf } from './__internal__/matter-types'
import { withMeta } from './__internal__/with-meta'
import { remarkFrontmatterPlugin } from './remark'

// The rule for the frontmatter has to be asked before the rule of the
// commonmark preset for `pre`, which has the default priority of 50.
const PRE_PRIORITY = 60

/// Schema for the frontmatter of the document. The node holds the text
/// between the fences as it is in the markdown. The editor does not parse
/// it.
///
/// `format` is the type of the mdast node, such as `yaml` or `toml`. The
/// parser reads every type that the options of `remarkFrontmatterPlugin`
/// give, also a custom one. The serializer writes the node with its
/// `format` as the type. A node with a `format` that the options do not
/// give is written as a code block with `format` as the language. In
/// HTML, such a node is left to the code block of the commonmark preset.
///
/// The node has no group. Only the content of the doc node can hold it,
/// as its first child. Use it with `frontmatterDoc`, which changes the
/// doc node, and use both after the commonmark preset. The `frontmatter`
/// list of plugins does that.
export const frontmatterSchema = $nodeSchema('frontmatter', (ctx) => {
  // The types of the matters. The parser and the serializer need them
  // after the editor is created, so the options are read at the first
  // use, once for each creation. `remarkFrontmatterPlugin` reads the
  // same options when the editor is created.
  let types: Set<string> | null = null
  const typesOf = () =>
    (types ??= matterTypesOf(ctx.get(remarkFrontmatterPlugin.options.key)))

  return {
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    isolating: true,
    attrs: {
      format: { default: 'yaml', validate: 'string' },
    },
    parseDOM: [
      {
        tag: 'pre[data-type="frontmatter"]',
        priority: PRE_PRIORITY,
        preserveWhitespace: 'full',
        // A format that the editor does not read is left to the rule of
        // the commonmark preset, which makes it a code block.
        getAttrs: (dom) => {
          const format = dom.dataset.format ?? 'yaml'
          return typesOf().has(format) ? { format } : false
        },
      },
    ],
    toDOM: (node) => [
      'pre',
      { 'data-type': 'frontmatter', 'data-format': node.attrs.format },
      ['code', 0],
    ],
    parseMarkdown: {
      match: (node) => typesOf().has(node.type),
      runner: (state, node, type) => {
        state.openNode(type, { format: node.type })
        if (node.value) state.addText(node.value as string)
        state.closeNode()
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'frontmatter',
      runner: (state, node) => {
        const format: string = node.attrs.format
        // The serializer has a handler only for the configured types. A
        // node with another format becomes a code block, so no text
        // gets lost.
        if (!typesOf().has(format)) {
          state.addNode('code', undefined, node.textContent, { lang: format })
          return
        }
        // An empty frontmatter is written too, as two fences.
        state.addNode(format, undefined, node.textContent)
      },
    },
  }
})

withMeta(frontmatterSchema.node, {
  displayName: 'NodeSchema<frontmatter>',
  group: 'Frontmatter',
})
withMeta(frontmatterSchema.ctx, {
  displayName: 'NodeSchemaCtx<frontmatter>',
  group: 'Frontmatter',
})

const PREFIX = 'frontmatter?'
const NAMES_FRONTMATTER = /\bfrontmatter\b/

// Put an optional frontmatter before the content of the doc node. A
// content with alternatives gets parentheses, because `|` binds less than
// a sequence. A content that names the frontmatter already stays as it
// is.
function withFrontmatter(content: string) {
  if (NAMES_FRONTMATTER.test(content)) return content
  if (!content) return PREFIX
  return content.includes('|')
    ? `${PREFIX} (${content})`
    : `${PREFIX} ${content}`
}

type GetNodeSchema = (ctx: Ctx) => NodeSchema

/// This plugin lets the doc node hold a frontmatter as its first child.
/// It puts `frontmatter?` before the content of the doc node, so
/// `block+` becomes `frontmatter? block+`. A content that changed in
/// another plugin keeps that change. A content with alternatives gets
/// parentheses: `a | b` becomes `frontmatter? (a | b)`. A content that
/// names `frontmatter` already stays as it is.
///
/// The plugin changes `docSchema` of the commonmark preset in its setup
/// phase. Use it after the preset. Before the preset it throws
/// `Context "doc" not found`. When the plugin is removed, it stops its
/// change. A change of another plugin after it stays.
export const frontmatterDoc: MilkdownPlugin = (ctx) => {
  let active = true
  let previous: GetNodeSchema | undefined
  let next: GetNodeSchema | undefined

  ctx.update(docSchema.key, (prev) => {
    previous = prev
    next = (ctx) => {
      const spec = prev(ctx)
      if (!active) return spec
      return { ...spec, content: withFrontmatter(spec.content?.trim() ?? '') }
    }
    return next
  })

  return async () => () => {
    active = false
    // No other plugin changed the doc node after this one. Take the
    // change out of the chain. Else it stays in the chain and does
    // nothing.
    if (!ctx.isInjected(docSchema.key)) return
    ctx.update(docSchema.key, (current) =>
      current === next && previous ? previous : current
    )
  }
}

withMeta(frontmatterDoc, {
  displayName: 'Config<frontmatterDoc>',
  // The plugin changes a slice of another plugin. It injects no slice.
  kind: 'Config',
  target: 'frontmatterDoc',
  group: 'Frontmatter',
})
