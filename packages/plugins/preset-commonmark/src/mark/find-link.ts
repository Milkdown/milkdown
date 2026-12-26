import type { MarkType } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { getMarkRange } from '@milkdown/prose'

/// A link in the document.
export interface LinkInfo {
  /// The target of the link, as the document has it. It is not
  /// sanitized: a document can hold a target with an unsafe scheme, for
  /// example `javascript:`. Pass it through `sanitizeLinkHref` before you
  /// make it clickable.
  href: string
  /// The title of the link, `null` when it has none.
  title: string | null
  /// The position where the link starts.
  from: number
  /// The position where the link ends.
  to: number
}

/// Find the link at the selection of a state. `type` is the link mark.
///
/// With a caret, that is the link around the caret. A caret right before
/// or right after a link counts as in it. With a range selected, it is
/// the first link that the range touches. A selection with more than one
/// range, such as a selection of table cells, counts with all of its
/// ranges. `from` and `to` cover the whole link, also when only a part of
/// it is selected.
export function findLink(
  state: EditorState,
  type: MarkType
): LinkInfo | undefined {
  const { doc, selection } = state
  let range: ReturnType<typeof getMarkRange>
  if (selection.empty) range = getMarkRange(selection.$from, type)
  else
    for (const { $from, $to } of selection.ranges)
      doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
        // The ranges are in no order. Keep the link that starts first.
        if (range && pos >= range.from) return false
        if (node.isInline && type.isInSet(node.marks))
          range = getMarkRange(doc.resolve(pos), type)
        return undefined
      })
  if (!range) return undefined

  return {
    href: String(range.mark.attrs.href ?? ''),
    title: range.mark.attrs.title ?? null,
    from: range.from,
    to: range.to,
  }
}
