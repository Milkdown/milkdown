import { Selection, TextSelection } from '@milkdown/prose/state'
import { $command } from '@milkdown/utils'

import { withMeta } from '../../__internal__'
import { footnoteDefinitionSchema } from './definition'
import { footnoteReferenceSchema } from './reference'
import {
  appendFootnoteDefinition,
  findFootnoteDefinitions,
  isFootnoteLabel,
  nextFootnoteLabel,
} from './utils'

/// A command that inserts a footnote at the end of the selection. It
/// keeps the selected text.
///
/// The payload is the label of the footnote. Without a payload, the label
/// is the first number that no footnote has.
///
/// - When the label has no definition, the command adds an empty
///   definition and moves the cursor into it. See the input rule of the
///   reference for the position of the definition.
/// - When the label has a definition, the cursor goes after the new
///   reference.
///
/// The command does nothing, and returns `false`:
///
/// - When the selection is in a block that cannot have a reference, such
///   as a code block.
/// - When the payload cannot be a label in markdown: a label has no
///   whitespace and no bracket, and it has 1 to 999 characters.
export const insertFootnoteCommand = $command(
  'InsertFootnote',
  (ctx) => (label?: string) => (state, dispatch) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)

    const { $to } = state.selection
    const index = $to.index()
    if (
      !$to.parent.inlineContent ||
      !$to.parent.canReplaceWith(index, index, referenceType)
    )
      return false
    if (label != null && !isFootnoteLabel(label)) return false

    if (!dispatch) return true

    const name =
      label ?? nextFootnoteLabel(state.doc, referenceType, definitionType)
    const tr = state.tr.insert($to.pos, referenceType.create({ label: name }))

    if (findFootnoteDefinitions(tr.doc, definitionType, name).length > 0) {
      tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1))
    } else {
      const pos = appendFootnoteDefinition(tr, definitionType, name)
      tr.setSelection(Selection.near(tr.doc.resolve(pos + 1), 1))
    }

    dispatch(tr.scrollIntoView())
    return true
  }
)

withMeta(insertFootnoteCommand, {
  displayName: 'Command<insertFootnoteCommand>',
  group: 'Footnote',
})
