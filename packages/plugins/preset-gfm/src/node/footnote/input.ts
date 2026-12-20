import { InputRule } from '@milkdown/prose/inputrules'
import { findWrapping } from '@milkdown/prose/transform'
import { $inputRule } from '@milkdown/utils'

import { withMeta } from '../../__internal__'
import { footnoteDefinitionSchema } from './definition'
import { footnoteReferenceSchema } from './reference'
import {
  appendFootnoteDefinition,
  findFootnoteDefinitions,
  footnoteLabelPattern,
  isEmptyFootnoteDefinition,
} from './utils'

/// An input rule for a footnote reference.
/// For example, `text[^1]` makes a reference with the label `1`.
///
/// When the label has no definition, the rule adds an empty one. The
/// cursor stays after the reference.
///
/// The definitions at the top level of the document stay together and in
/// the order of their first references. So the new definition goes before the
/// definition of the next footnote, or after the last definition. Without
/// a definition at the top level, it goes to the end of the document. A
/// definition that is in the document already does not move.
///
/// The rule does not run at the start of a text block and in inline code.
/// At the start of a text block, `[^1]` is the start of a definition:
/// see `footnoteDefinitionInputRule`.
export const footnoteReferenceInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      new RegExp(`\\[\\^(${footnoteLabelPattern})\\]$`),
      (state, match, start, end) => {
        const label = match[1]
        if (!label) return null

        const $start = state.doc.resolve(start)
        if ($start.parentOffset === 0) return null

        const referenceType = footnoteReferenceSchema.type(ctx)
        const definitionType = footnoteDefinitionSchema.type(ctx)
        const index = $start.index()
        if (!$start.parent.canReplaceWith(index, index, referenceType))
          return null

        const tr = state.tr.replaceWith(
          start,
          end,
          referenceType.create({ label })
        )
        if (findFootnoteDefinitions(tr.doc, definitionType, label).length === 0)
          appendFootnoteDefinition(tr, definitionType, label)
        return tr
      },
      { inCodeMark: false }
    )
)

withMeta(footnoteReferenceInputRule, {
  displayName: 'InputRule<footnoteReferenceInputRule>',
  group: 'Footnote',
})

/// An input rule for a footnote definition.
/// For example, `[^1]: ` at the start of a text block wraps the block in
/// a definition with the label `1`.
///
/// An empty definition with the same label is removed, such as the one
/// that `footnoteReferenceInputRule` adds.
///
/// The rule does not run in inline code.
export const footnoteDefinitionInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      new RegExp(`^\\[\\^(${footnoteLabelPattern})\\]:\\s$`),
      (state, match, start, end) => {
        const label = match[1]
        if (!label) return null

        // The rule sees only the last characters before the cursor, so
        // the start of its text is not always the start of the block.
        if (state.doc.resolve(start).parentOffset !== 0) return null

        const definitionType = footnoteDefinitionSchema.type(ctx)
        const tr = state.tr.delete(start, end)
        const range = tr.doc.resolve(start).blockRange()
        const wrapping = range && findWrapping(range, definitionType, { label })
        if (!range || !wrapping) return null
        tr.wrap(range, wrapping)

        // The new definition starts where the wrapped block started.
        findFootnoteDefinitions(tr.doc, definitionType, label)
          .filter(
            ({ node, pos }) =>
              pos !== range.start && isEmptyFootnoteDefinition(node)
          )
          .reverse()
          .forEach(({ node, pos }) => tr.delete(pos, pos + node.nodeSize))

        return tr
      },
      { inCodeMark: false }
    )
)

withMeta(footnoteDefinitionInputRule, {
  displayName: 'InputRule<footnoteDefinitionInputRule>',
  group: 'Footnote',
})
