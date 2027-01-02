import type { EditorState } from '@milkdown/prose/state'

// An input rule gets the text of inline code as plain text. A backslash in the
// code is literal, so it is replaced with the object replacement character,
// which has the same length and is not an escape or a delimiter. The end of
// `text` can be typed text that is not in the document yet, so each character
// is checked before it is replaced.
export function maskCodeBackslash({
  state,
  text,
  start,
  end,
}: {
  state: EditorState
  text: string
  start: number
  end: number
}) {
  if (start >= end || !text.includes('\\')) return text

  const chars = text.split('')
  state.doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isText || !node.marks.some((mark) => mark.type.spec.code)) return
    const to = Math.min(pos + node.nodeSize, end)
    for (let i = Math.max(pos, start); i < to; i++)
      if (chars[i - start] === '\\') chars[i - start] = '\uFFFC'
  })
  return chars.join('')
}
