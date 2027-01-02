import type { Mark } from '../../model'
import type { EditorState } from '../../state'

// `MarkSpec.code` declares that the content of a span is literal.
// `prosemirror-inputrules` keys its own `inCodeMark` barrier off the same flag.
export function hasCodeMark(marks: readonly Mark[]) {
  return marks.some((mark) => mark.type.spec.code)
}

export function rangeHasCodeMark(state: EditorState, from: number, to: number) {
  // `nodesBetween` on an empty range still visits the node containing the
  // position, which would report a code mark that the range does not cover.
  if (from >= to) return false

  let found = false
  state.doc.nodesBetween(from, to, (node) => {
    if (node.isInline && hasCodeMark(node.marks)) found = true
    return !found
  })
  return found
}

// The text being typed carries no marks of its own yet, so they have to be
// inferred, exactly like the editor does when it inserts the text: from the
// stored marks, or else from the insertion point, or from the replaced range
// when the text replaces a selection. A non-inclusive code mark is already
// dropped at the end of a span, so a position only reports one while the caret
// is inside the span.
export function typedCharInCodeSpan(
  state: EditorState,
  from: number,
  to = from
) {
  if (state.storedMarks) return hasCodeMark(state.storedMarks)

  const $from = state.doc.resolve(from)
  if (from === to) return hasCodeMark($from.marks())
  return hasCodeMark($from.marksAcross(state.doc.resolve(to)) ?? [])
}
