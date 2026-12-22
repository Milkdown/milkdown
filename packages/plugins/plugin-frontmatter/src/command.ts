import type { Ctx } from '@milkdown/ctx'
import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { TextSelection } from '@milkdown/prose/state'
import { $command } from '@milkdown/utils'

import { mattersOf, roundTrips } from './__internal__/matter-types'
import { withMeta } from './__internal__/with-meta'
import { remarkFrontmatterPlugin } from './remark'
import { frontmatterSchema } from './schema'

// The frontmatter of `doc`. Only the first child can be one.
function frontmatterIn(doc: Node, type: NodeType): Node | null {
  const node = doc.firstChild
  return node && node.type === type ? node : null
}

// The matters of the editor, and the format of a new frontmatter: the
// type of the first matter in the options. Each command reads them once,
// when the editor is created, like `remarkFrontmatterPlugin`.
function mattersIn(ctx: Ctx) {
  const matters = mattersOf(ctx.get(remarkFrontmatterPlugin.options.key))
  return { matters, defaultFormat: matters[0]?.type }
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

// Replace the text `prev` at `start` with `next`. Only the part between
// the common start and the common end changes. A position in the common
// start or in the common end keeps its place in the text.
function replaceText(
  tr: Transaction,
  start: number,
  prev: string,
  next: string
) {
  const max = Math.min(prev.length, next.length)
  let head = 0
  while (head < max && prev.charCodeAt(head) === next.charCodeAt(head)) head++
  // Do not cut a surrogate pair. The common start must not end with the
  // first half of a pair.
  if (head > 0 && isHighSurrogate(prev.charCodeAt(head - 1))) head--
  let tail = 0
  while (
    tail < max - head &&
    prev.charCodeAt(prev.length - 1 - tail) ===
      next.charCodeAt(next.length - 1 - tail)
  )
    tail++
  // The common end must not start with the second half of a pair.
  if (tail > 0 && isLowSurrogate(prev.charCodeAt(prev.length - tail))) tail--

  const from = start + head
  const to = start + prev.length - tail
  const text = next.slice(head, next.length - tail)
  if (text) tr.replaceWith(from, to, tr.doc.type.schema.text(text))
  else if (from < to) tr.delete(from, to)
}

/// The payload of `setFrontmatterCommand`.
export interface SetFrontmatterPayload {
  /// The text between the fences.
  value: string
  /// The type of the matter, such as `yaml` or `toml`. Without it, a
  /// frontmatter keeps its format. A new frontmatter gets the type of the
  /// first matter in the options of `remarkFrontmatterPlugin`.
  format?: string
}

/// Set the text of the frontmatter. When the document has no
/// frontmatter, the command adds one at the start of the document.
///
/// ```typescript
/// editor.action(
///   callCommand(setFrontmatterCommand.key, { value: 'title: Hello' })
/// )
/// ```
///
/// The command changes only the part of the text that is different. So
/// a write from a panel outside the editor keeps the positions in the
/// rest of the text, such as the cursor of a peer in collaboration. The
/// selection stays where it is. The change is one transaction. The
/// command does not cut a character of two UTF-16 units in half.
///
/// The command does nothing and returns `false` when:
///
/// - The payload has no `value`.
/// - The format is not a type of the matters in the options of
///   `remarkFrontmatterPlugin`. The serializer cannot write such a node
///   as a frontmatter.
/// - The options do not give back the format: the parser cannot read a
///   fence of the matter, or a matter before it in the options has the
///   same opening fence. See `FrontmatterOptions`.
/// - The text does not come back the same after the document is written
///   and read again. The syntax has no escape. The command checks these
///   cases:
///   - A line of the text is the closing fence, such as `---` for YAML,
///     with only spaces or tabs after it. It closes the frontmatter
///     early.
///   - The text ends with a CR, or has a U+0000.
///
///   `findFrontmatterIssues` finds these parts of a text.
///
/// When the frontmatter has the same text and format already, the
/// command dispatches nothing and returns `true`. The document is then
/// as the payload asks. This is also true for a text that the checks
/// above do not take, such as a text that a file gave with a CR at the
/// end. So the value of `getFrontmatter` can always go back to the
/// command.
///
/// Like the other commands of Milkdown, it also runs when the editor is
/// not editable. It is for code, not for the user.
export const setFrontmatterCommand = $command('SetFrontmatter', (ctx) => {
  const { matters, defaultFormat } = mattersIn(ctx)
  return (payload?: SetFrontmatterPayload) => (state, dispatch) => {
    if (typeof payload?.value !== 'string') return false

    const type = frontmatterSchema.type(ctx)
    const node = frontmatterIn(state.doc, type)
    const { value } = payload
    const format: string | undefined =
      payload.format ?? node?.attrs.format ?? defaultFormat
    if (format == null) return false
    // The document has this frontmatter already.
    if (node && node.attrs.format === format && node.textContent === value)
      return true
    if (!roundTrips(matters, format, value)) return false
    if (!dispatch) return true

    const tr = state.tr
    if (!node) {
      const text = value ? state.schema.text(value) : undefined
      tr.insert(0, type.create({ format }, text))
    } else {
      if (node.attrs.format !== format)
        tr.setNodeMarkup(0, undefined, { ...node.attrs, format })
      replaceText(tr, 1, node.textContent, value)
    }
    dispatch(tr)
    return true
  }
})

withMeta(setFrontmatterCommand, {
  displayName: 'Command<setFrontmatterCommand>',
  group: 'Frontmatter',
})

/// Remove the frontmatter of the document. The command returns `false`
/// when there is no frontmatter.
///
/// ```typescript
/// editor.action(callCommand(removeFrontmatterCommand.key))
/// ```
///
/// A selection in the frontmatter goes to the start of the body. The
/// change is one transaction. Like the other commands of
/// Milkdown, it also runs when the editor is not editable.
export const removeFrontmatterCommand = $command(
  'RemoveFrontmatter',
  (ctx) => () => (state, dispatch) => {
    const node = frontmatterIn(state.doc, frontmatterSchema.type(ctx))
    if (!node) return false

    dispatch?.(state.tr.delete(0, node.nodeSize))
    return true
  }
)

withMeta(removeFrontmatterCommand, {
  displayName: 'Command<removeFrontmatterCommand>',
  group: 'Frontmatter',
})

/// The payload of `insertFrontmatterCommand`.
export interface InsertFrontmatterPayload {
  /// The type of the matter, such as `yaml` or `toml`. Without it, the
  /// new frontmatter gets the type of the first matter in the options of
  /// `remarkFrontmatterPlugin`.
  format?: string
}

/// Add an empty frontmatter at the start of the document and put the
/// cursor in it. When the document has a frontmatter, the command only
/// puts the cursor at the end of its text. The frontmatter then keeps its
/// format. In both cases the view scrolls to the cursor.
///
/// ```typescript
/// editor.action(callCommand(insertFrontmatterCommand.key))
/// editor.action(callCommand(insertFrontmatterCommand.key, { format: 'toml' }))
/// ```
///
/// The command does nothing and returns `false` when the format is not a
/// type of the matters in the options of `remarkFrontmatterPlugin`, or
/// when the options do not give back the format. See
/// `setFrontmatterCommand`.
///
/// The new frontmatter and the cursor are one transaction. A move of the
/// cursor only does not change the document, so the history does not
/// keep it. Like the other commands of Milkdown, it also
/// runs when the editor is not editable.
export const insertFrontmatterCommand = $command('InsertFrontmatter', (ctx) => {
  const { matters, defaultFormat } = mattersIn(ctx)
  return (payload?: InsertFrontmatterPayload) => (state, dispatch) => {
    const format = payload?.format ?? defaultFormat
    if (format == null || !roundTrips(matters, format, '')) return false
    if (!dispatch) return true

    const type = frontmatterSchema.type(ctx)
    const node = frontmatterIn(state.doc, type)
    const tr = state.tr
    if (!node) tr.insert(0, type.create({ format }))
    const end = 1 + (node?.content.size ?? 0)
    tr.setSelection(TextSelection.create(tr.doc, end))
    dispatch(tr.scrollIntoView())
    return true
  }
})

withMeta(insertFrontmatterCommand, {
  displayName: 'Command<insertFrontmatterCommand>',
  group: 'Frontmatter',
})
