import type { MarkType } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { getMarkRange } from '@milkdown/prose'
import { $command } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { linkSchema } from '../mark/link'
import { sanitizeLinkHref } from '../mark/sanitize-href'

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

// Whether a link can be at the selection: at a caret, or in a part of a
// selected range.
function allowsLink(state: EditorState, type: MarkType) {
  const { empty, $from, ranges } = state.selection
  if (empty) return $from.parent.type.allowsMarkType(type)
  return ranges.some((range) => {
    let allowed = false
    state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node) => {
      if (allowed) return false
      allowed = node.inlineContent && node.type.allowsMarkType(type)
      return undefined
    })
    return allowed
  })
}

/// The payload of [setLinkCommand](#setlinkcommand).
export interface SetLinkPayload {
  /// The target of the link. A target with an unsafe scheme, for example
  /// `javascript:`, is rejected: the command does nothing and returns
  /// `false`.
  href: string
  /// The title of the link. `null` removes the title. Leave it out to
  /// keep the title that the link at the selection has.
  title?: string | null
  /// The text to insert for a new link at a caret. Default: `href`.
  text?: string
}

/// A command that sets a link at the selection. It needs no UI: the host
/// asks for the target, with its own form, and passes it in.
///
/// - With a range selected, the range becomes one link. A selection with
///   more than one range gets one link for each range.
/// - With a caret in a link, that link gets the new target.
/// - With a caret outside a link, the command inserts `text`, or `href`
///   without it, as a new link.
export const setLinkCommand = $command(
  'SetLink',
  (ctx) => (payload?: SetLinkPayload) => (state, dispatch) => {
    const href = sanitizeLinkHref(payload?.href)
    if (!href) return false

    const type = linkSchema.type(ctx)
    const { from, empty, ranges } = state.selection
    if (!allowsLink(state, type)) return false
    if (!dispatch) return true

    const current = findLink(state, type)
    const title =
      payload?.title === undefined ? (current?.title ?? null) : payload.title
    const mark = type.create({ href, title })
    const tr = state.tr

    if (!empty) {
      for (const { $from, $to } of ranges)
        tr.removeMark($from.pos, $to.pos, type).addMark(
          $from.pos,
          $to.pos,
          mark
        )
    } else if (current) {
      tr.removeMark(current.from, current.to, type).addMark(
        current.from,
        current.to,
        mark
      )
    } else {
      const text = payload?.text || href
      tr.insertText(text, from).addMark(from, from + text.length, mark)
    }

    dispatch(tr.scrollIntoView())
    return true
  }
)

withMeta(setLinkCommand, {
  displayName: 'Command<setLinkCommand>',
  group: 'Link',
})

/// A command that removes the link at the selection and keeps its text.
/// With a caret, the whole link around the caret is removed. With a range
/// selected, only the selected part is, in every range of the selection.
export const removeLinkCommand = $command(
  'RemoveLink',
  (ctx) => () => (state, dispatch) => {
    const type = linkSchema.type(ctx)
    const current = findLink(state, type)
    if (!current) return false

    if (!dispatch) return true

    const { empty, ranges } = state.selection
    const tr = state.tr
    if (empty) tr.removeMark(current.from, current.to, type)
    else
      for (const { $from, $to } of ranges)
        tr.removeMark($from.pos, $to.pos, type)
    dispatch(tr)
    return true
  }
)

withMeta(removeLinkCommand, {
  displayName: 'Command<removeLinkCommand>',
  group: 'Link',
})
