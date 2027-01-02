import type { Mark, MarkType } from '../../model'
import type { EditorState } from '../../state'
import type { Captured, Options } from './common'

import { InputRule } from '../../inputrules'
import { rangeHasCodeMark, typedCharInCodeSpan } from './code-mark'

/// Create an input rule for a mark.
export function markRule(
  regexp: RegExp,
  markType: MarkType,
  options: Options = {}
): InputRule {
  const handler = (
    state: EditorState,
    match: RegExpMatchArray,
    start: number,
    end: number,
    typed: string
  ) => {
    const { tr } = state
    // The typed text replaces the range from here to `end`.
    const typedStart = start + match[0].length - typed.length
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

      // The rule marks text that is in the document. Content that is part of
      // the typed text is not there yet.
      if (textEnd > typedStart) return null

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
  }

  const { transformText } = options
  if (!transformText) return new InputRule(regexp, handler)

  // Match all the text before the caret, then run the regexp on the changed
  // text.
  return new InputRule(/[\s\S]+$/, (state, match, start, end, typed) => {
    const text = transformText({ state, text: match[0], start, end })
    const found = regexp.exec(text)
    // The plugin checks the length of its own match only. A match inside the
    // typed text has no range in the document.
    if (!found || found[0].length < typed.length) return null
    return handler(state, found, start + found.index, end, typed)
  })
}
