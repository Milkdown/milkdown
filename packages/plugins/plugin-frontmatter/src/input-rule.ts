import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'

import { inputRulesCtx, SchemaReady } from '@milkdown/core'
import { paragraphSchema } from '@milkdown/preset-commonmark'
import { InputRule } from '@milkdown/prose/inputrules'
import { Fragment } from '@milkdown/prose/model'
import { TextSelection } from '@milkdown/prose/state'

import { mattersOf, openingFenceOf } from './__internal__/matter-types'
import { withMeta } from './__internal__/with-meta'
import { remarkFrontmatterPlugin } from './remark'
import { frontmatterSchema } from './schema'

// A fence that the rule can match: one line, with no spaces.
const SIMPLE_FENCE = /^\S+$/

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The opening fences of the matters, each with the type of its matter.
// When two matters have the same opening fence, the first one wins, as in
// the parser.
function fencesIn(ctx: Ctx): Map<string, string> {
  const fences = new Map<string, string>()
  mattersOf(ctx.get(remarkFrontmatterPlugin.options.key)).forEach((matter) => {
    const fence = openingFenceOf(matter)
    if (SIMPLE_FENCE.test(fence) && !fences.has(fence))
      fences.set(fence, matter.type)
  })
  return fences
}

function createInputRule(ctx: Ctx): InputRule | null {
  const fences = fencesIn(ctx)
  if (fences.size === 0) return null
  const pattern = [...fences.keys()].map(escape).join('|')

  return new InputRule(
    new RegExp(`^(?:${pattern})$`),
    (state, match, start, end) => {
      const { doc } = state
      const $start = doc.resolve(start)
      const paragraph = $start.parent
      // Only the first child of the doc, when it is a paragraph that holds
      // the fence and nothing else. Else the next rule runs, such as the
      // rule for a thematic break.
      if ($start.depth !== 1 || $start.index(0) !== 0) return null
      if (paragraph.type !== paragraphSchema.type(ctx)) return null
      if (start !== $start.start() || end !== $start.end()) return null

      const format = fences.get(match[0]!)
      if (format == null) return null
      const node = frontmatterSchema.type(ctx).create({ format })
      // The doc must hold a block after the frontmatter. When the paragraph
      // is the only block, an empty paragraph stays after it.
      const content =
        doc.childCount > 1
          ? Fragment.from(node)
          : Fragment.from([node, paragraph.type.create()])
      if (!doc.canReplace(0, 1, content)) return null

      const tr = state.tr.replaceWith(0, paragraph.nodeSize, content)
      return tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView()
    }
  )
}

/// The input rule for a new frontmatter. Type the opening fence of a
/// matter, such as `---` for YAML, in the first paragraph of the
/// document, with no other text in it. The rule then makes an empty
/// frontmatter of that format and puts the cursor in it.
///
/// - When a block follows the paragraph, the frontmatter replaces the
///   paragraph. Else an empty paragraph stays after the frontmatter.
/// - The rule reads the matters from the options of
///   `remarkFrontmatterPlugin`. With `['yaml', 'toml']`, `+++` makes a
///   TOML frontmatter. A custom matter counts when its opening fence is
///   one line with no spaces.
/// - A fence that starts with another configured fence, or with `---`,
///   cannot be typed. The rule for the shorter fence, or the rule for a
///   thematic break, runs first, when the shorter text is complete.
/// - In all other places, `---` stays a thematic break.
/// - Backspace right after the rule gives the typed text back, as for the
///   other input rules.
///
/// A thematic break at the start of the document is not safe. When a
/// `---` comes after it later, the next load reads the two as the fences
/// of a frontmatter.
///
/// The rule for a thematic break of the commonmark preset also matches
/// `---`. Input rules run in the order of `inputRulesCtx`, and the first
/// rule that matches wins. So this plugin puts its rule at the head of
/// `inputRulesCtx`, not at the end as `$inputRule` does. When the plugin
/// is removed, it takes its rule out again.
///
/// The plugin keeps no state outside the editor, so two editors on one
/// page do not share the rule.
export const frontmatterInputRule: MilkdownPlugin = (ctx) => async () => {
  await ctx.wait(SchemaReady)
  const rule = createInputRule(ctx)
  if (!rule) return () => {}
  ctx.update(inputRulesCtx, (rules) => [rule, ...rules])

  return () => {
    if (!ctx.isInjected(inputRulesCtx)) return
    ctx.update(inputRulesCtx, (rules) => rules.filter((x) => x !== rule))
  }
}

withMeta(frontmatterInputRule, {
  displayName: 'InputRule<frontmatterInputRule>',
  kind: 'InputRule',
  target: 'frontmatterInputRule',
  group: 'Frontmatter',
})
