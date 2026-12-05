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

// The character being typed carries no marks of its own yet, so they have to be
// inferred from the insertion point, exactly like the editor does when it
// inserts the text. A non-inclusive code mark is already dropped by `marks()`
// at the end of a span, so the position only reports one while the caret is
// inside the span.
export function typedCharInCodeSpan(state: EditorState, pos: number) {
  return hasCodeMark(state.storedMarks ?? state.doc.resolve(pos).marks())
}
