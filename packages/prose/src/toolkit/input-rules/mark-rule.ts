import type { Mark, MarkType } from '../../model'
import type { EditorState } from '../../state'
import type { Captured, Options } from './common'

import { InputRule } from '../../inputrules'
import { hasCodeMark, rangeHasCodeMark } from './code-mark'

// The character being typed carries no marks of its own yet, so they have to be
// inferred from the insertion point, exactly like the editor does when it
// inserts the text. A non-inclusive code mark is already dropped by `marks()`
// at the end of a span, so the position only reports one while the caret is
// inside the span.
function typedCharInCodeSpan(state: EditorState, pos: number) {
  return hasCodeMark(state.storedMarks ?? state.doc.resolve(pos).marks())
}

/// Create an input rule for a mark.
export function markRule(
  regexp: RegExp,
  markType: MarkType,
  options: Options = {}
): InputRule {
  return new InputRule(regexp, (state, match, start, end) => {
    const { tr } = state
    const matchLength = match.length

    let group = match[matchLength - 1]
    let fullMatch = match[0]
    let initialStoredMarks: readonly Mark[] = []

    let markEnd: number

    const captured: Captured = {
      group,
      fullMatch,
      start,
      end,
    }

    const result = options.updateCaptured?.(captured)
    Object.assign(captured, result)
    ;({ group, fullMatch, start, end } = captured)

    if (fullMatch === null) return null

    if (group?.trim() === '') return null

    if (group) {
      const startSpaces = fullMatch.search(/\S/)
      const textStart = start + fullMatch.indexOf(group)
      const textEnd = textStart + group.length

      // A delimiter inside inline code is literal. An inline code mark
      // still counts as valid content inside an outer mark such as
      // *`code`*. A delimiter already in the document is rejected on its
      // marks alone, wherever it sits inside the span.
      const openingDelimiterHasCodeMark = rangeHasCodeMark(
        state,
        start + startSpaces,
        textStart
      )
      const closingDelimiterHasCodeMark =
        textEnd < end && rangeHasCodeMark(state, textEnd, end)
      if (
        openingDelimiterHasCodeMark ||
        closingDelimiterHasCodeMark ||
        typedCharInCodeSpan(state, end)
      )
        return null

      initialStoredMarks = tr.storedMarks ?? []

      if (textEnd < end) tr.delete(textEnd, end)

      if (textStart > start) tr.delete(start + startSpaces, textStart)

      markEnd = start + startSpaces + group.length

      const attrs = options.getAttr?.(match)

      tr.addMark(start, markEnd, markType.create(attrs))
      tr.setStoredMarks(initialStoredMarks)

      options.beforeDispatch?.({ match, start, end, tr })
    }

    return tr
  })
}
