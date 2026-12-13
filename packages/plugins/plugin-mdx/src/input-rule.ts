import type { Node } from '@milkdown/prose/model'

import { paragraphSchema } from '@milkdown/preset-commonmark'
import { InputRule } from '@milkdown/prose/inputrules'
import { Fragment, Mark } from '@milkdown/prose/model'
import { TextSelection } from '@milkdown/prose/state'
import { $inputRule } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { defaultAttributesOf } from './attributes'
import { componentSpecOf, mdxComponentsConfig } from './config'
import { mdxJsxFlowSchema, mdxJsxTextSchema } from './schema'

// A part of a tag name, as the parser of MDX reads it: a JavaScript
// identifier that can also have dashes.
const NAME_PART = String.raw`[$_\p{ID_Start}][-$_\u200C\u200D\p{ID_Continue}]*`

// A self-closing tag with no attributes, such as `<Chart />`, `<Chart/>`,
// `<Tabs.Item />` or `<svg:rect />`. An inline leaf node is read as
// U+FFFC, which is not in a name, so the match never takes one.
const SELF_CLOSING_TAG = new RegExp(
  `<(${NAME_PART}(?:(?:\\.${NAME_PART})+|:${NAME_PART})?) ?/>$`,
  'u'
)

/// Make a JSX element when the self-closing tag of a component is typed,
/// such as `<Chart />` or `<Chart/>`.
///
/// - The name must be in `mdxComponentsConfig`. Any other tag stays text.
/// - The typed tag has no attributes. The element gets the default
///   values of the props of the component, as `insertMdxJsxCommand`
///   gives them.
/// - When the tag is all the text of a paragraph, and the component does
///   not have `content: 'inline'`, the paragraph becomes an element
///   between blocks. With `content: 'block'` the element has an empty
///   paragraph that the cursor goes in. With `content: 'none'` an empty
///   paragraph comes after the element, and the cursor goes there.
/// - In any other case the tag becomes an element in the line, with the
///   marks of the text it replaces, and the cursor goes after it. Where
///   the line takes no such element, the tag stays text.
/// - The rule does nothing in a code block or in inline code, and
///   nothing when the tag goes across another node.
/// - A `<br />` with no attributes that is alone in its line stays text,
///   because the document reads that element as an empty paragraph.
/// - Text that comes in one event, as from an input method, makes an
///   element only when the tag starts at or before the start of that
///   text.
///
/// The rule reads the config each time it runs, so a component that is
/// added after the editor is created works too.
export const insertMdxJsxInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      SELF_CLOSING_TAG,
      (state, match, start, end) => {
        const name = match[1]
        if (!name) return null
        const spec = componentSpecOf(ctx.get(mdxComponentsConfig.key), name)
        if (!spec) return null

        const { doc, tr } = state
        // Text that comes in one event, as from an input method, can
        // have the start of the tag in it. That text is not in the
        // document yet, so there is nothing to replace.
        if (start > end || start > state.selection.from) return null
        const $start = doc.resolve(start)
        const $end = doc.resolve(end)
        const parent = $end.parent
        // The text of the tag is in one textblock, with no other node in
        // it, such as the edge of an inline element.
        if ($start.parent !== parent) return null
        let onlyText = true
        parent.nodesBetween($start.parentOffset, $end.parentOffset, (node) => {
          if (!node.isText) onlyText = false
          return false
        })
        if (!onlyText) return null

        const attributes = defaultAttributesOf(spec)
        const paragraph = paragraphSchema.type(ctx)

        const alone =
          $start.parentOffset === 0 && $end.parentOffset === parent.content.size
        // `remarkMdxEmptyLinePlugin` reads such an element as an empty
        // paragraph, so the document would not keep it.
        if (alone && name === 'br' && attributes.length === 0) return null

        const wholeParagraph = alone && parent.type === paragraph
        if (wholeParagraph && spec.content !== 'inline') {
          const block = spec.content === 'block'
          const element = mdxJsxFlowSchema
            .type(ctx)
            .create({ name, attributes }, block ? paragraph.create() : null)
          const nodes: Node[] = block
            ? [element]
            : [element, paragraph.create()]

          const container = $end.node(-1)
          const index = $end.index(-1)
          // A paragraph that has to stay a paragraph, such as the first
          // one of a list item, gets an element in the line instead.
          if (container.canReplace(index, index + 1, Fragment.from(nodes))) {
            const before = $end.before()
            tr.replaceWith(before, $end.after(), nodes)
            // In the paragraph of the element, or in the one after it.
            const cursor = block ? before + 2 : before + element.nodeSize + 1
            tr.setSelection(TextSelection.create(tr.doc, cursor))
            return tr.scrollIntoView()
          }
        }

        const type = mdxJsxTextSchema.type(ctx)
        const marks = parent.type.allowedMarks(
          $start.marksAcross($end) ?? Mark.none
        )
        if (!parent.canReplaceWith($start.index(), $end.index(), type, marks))
          return null

        const element = type.create({ name, attributes }, null, marks)
        tr.replaceWith(start, end, element)
        tr.setSelection(TextSelection.create(tr.doc, start + element.nodeSize))
        return tr.scrollIntoView()
      },
      { inCodeMark: false }
    )
)

withMeta(insertMdxJsxInputRule, {
  displayName: 'InputRule<insertMdxJsxInputRule>',
  group: 'Mdx',
})
