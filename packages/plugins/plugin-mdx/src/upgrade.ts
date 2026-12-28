import type { Fragment, Node, NodeType } from '@milkdown/prose/model'
import type { EditorState, Selection, Transaction } from '@milkdown/prose/state'
import type { Mappable } from '@milkdown/prose/transform'
import type { EditorView } from '@milkdown/prose/view'
import type { Parser, Serializer } from '@milkdown/transformer'

import {
  isSyncedChain,
  parserCtx,
  remarkCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { isHistoryTransaction } from '@milkdown/prose/history'
import {
  Plugin,
  PluginKey,
  Selection as PMSelection,
} from '@milkdown/prose/state'
import { Transform } from '@milkdown/prose/transform'
import { ParserState } from '@milkdown/transformer'
import { $prose } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { upgradesWhileTyping } from './config'
import { mdxInvalidSchema } from './schema'

interface Tools {
  type: NodeType
  parser: Parser
  serializer: Serializer
  /// Whether all of a text is in the nodes it parses into. A link
  /// definition is not: the parser takes it out of the document.
  keepsAll: (markdown: string) => boolean
}

interface Range {
  from: number
  to: number
}

interface MarkdownTree {
  type: string
  children?: MarkdownTree[]
}

// The plugin never reads a text that is longer than this. A text with
// errors is read once more for each error, so reading a long one again
// can block the editor for seconds. Such a text is read again when the
// document is loaded again from its markdown.
const MAX_REPARSE_LENGTH = 10000

const isTooLong = (text: string) => text.length > MAX_REPARSE_LENGTH

// Whether a markdown tree has a link definition, at any depth. The
// parser takes every one out of the tree, and it tells only about the
// ones at the top level.
function hasDefinition(tree: MarkdownTree): boolean {
  if (tree.type === 'definition') return true
  return tree.children?.some(hasDefinition) ?? false
}

// The `mdx_invalid` node that the selection starts in.
function invalidAround(state: EditorState, type: NodeType) {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    if (node.type === type) return { pos: $from.before(depth), node }
  }
  return null
}

// The node that was edited, or the one that the selection starts in.
function targetOf(state: EditorState, edited: number | null, type: NodeType) {
  if (edited == null) return invalidAround(state, type)
  const node = state.doc.nodeAt(edited)
  return node?.type === type ? { pos: edited, node } : null
}

// Where a node is after the changes, or null when a change removed
// it. The node that comes after a removed node is then at the position
// the removed node had, and it is not the node that was edited.
function mapNode(pos: number, mappings: readonly Mappable[]) {
  let mapped = pos
  for (const mapping of mappings) {
    const result = mapping.mapResult(mapped, 1)
    if (result.deletedAfter) return null
    mapped = result.pos
  }
  return mapped
}

function isInside(selection: Selection, pos: number, node: Node) {
  const end = pos + node.nodeSize
  const { from, to } = selection
  return (from > pos && from < end) || (to > pos && to < end)
}

function hasInvalid(content: Fragment, type: NodeType) {
  let found = false
  content.descendants((node) => {
    if (node.type === type) found = true
    return !found
  })
  return found
}

// The message of a node whose text parses into `content`: what the
// parser says about the first part that is not valid, and nothing when
// all of it is valid.
function messageOf(content: Fragment, type: NodeType): string {
  let message = ''
  let found = false
  content.descendants((node) => {
    if (found) return false
    if (node.type !== type) return true
    found = true
    message = String(node.attrs.message ?? '')
    return false
  })
  return message
}

function parse(markdown: string, { parser }: Tools): Fragment | null {
  try {
    return parser(markdown).content
  } catch {
    return null
  }
}

// Put `content` in place of the blocks in the range, when the parent
// takes it there.
function replace(tr: Transaction, { from, to }: Range, content: Fragment) {
  const $from = tr.doc.resolve(from)
  const end = tr.doc.resolve(to).index()
  if (!$from.parent.canReplace($from.index(), end, content)) return null
  tr.replaceWith(from, to, content)
  return { from, to: from + content.size }
}

// Read the blocks in the range again as one text. The range is replaced
// only when all of it is valid then.
function reparse(tr: Transaction, range: Range, tools: Tools) {
  const { schema } = tr.doc.type
  const blocks = tr.doc.slice(range.from, range.to).content
  let markdown: string
  try {
    markdown = tools.serializer(schema.topNodeType.create(null, blocks))
  } catch {
    return null
  }
  // The limit is on the text that is read, which takes in all the blocks
  // of the range.
  if (isTooLong(markdown)) return null
  const content = parse(markdown, tools)
  if (!content || hasInvalid(content, tools.type)) return null
  if (!tools.keepsAll(markdown)) return null
  return wrap(tr, range, blocks, content, tools) ?? replace(tr, range, content)
}

// Two tags with blocks between them parse into one element that holds
// those blocks. Take the tags away and put the element around the blocks
// then, so the blocks stay the nodes they are and a selection in them
// stays where it is.
function wrap(
  tr: Transaction,
  { from, to }: Range,
  blocks: Fragment,
  content: Fragment,
  { type }: Tools
) {
  const element = content.firstChild
  const open = blocks.firstChild
  const close = blocks.lastChild
  if (content.childCount !== 1 || !element || blocks.childCount < 3) return null
  if (open?.type !== type || close?.type !== type) return null
  const inner = blocks.cut(open.nodeSize, blocks.size - close.nodeSize)
  if (!element.content.eq(inner)) return null

  // Try the steps on a transform of its own. A parent that does not take
  // the element leaves `tr` as it is then, and the caller replaces the
  // range.
  const attempt = new Transform(tr.doc)
  try {
    attempt.delete(to - close.nodeSize, to).delete(from, from + open.nodeSize)
    const $from = attempt.doc.resolve(from)
    const $to = attempt.doc.resolve(from + inner.size)
    const blockRange = $from.blockRange($to, (node) => node === $from.parent)
    if (!blockRange) return null
    attempt.wrap(blockRange, [{ type: element.type, attrs: element.attrs }])
  } catch {
    return null
  }
  // A step can fill a parent with nodes it needs. Take the steps only
  // when they give the element in place of the range and nothing else.
  const size = tr.doc.content.size - (to - from) + element.nodeSize
  if (attempt.doc.content.size !== size) return null
  if (!attempt.doc.nodeAt(from)?.eq(element)) return null
  attempt.steps.forEach((step) => tr.step(step))
  return { from, to: from + element.nodeSize }
}

// A character that no text has, to find a place of the text again in
// what the text parses into.
const MARKER = '\uE000'
// How far after the cursor the marker is tried. A cursor in the syntax
// of a tag has its place after the tag.
const MARKER_REACH = 2

// Where the place `offset` of `text` is in `content`, which is what
// `text` parses into: the offset in `content`. The text is read again
// with a marker at the place. The place is known when that gives
// `content` with the marker in it and nothing else.
function placeOf(
  text: string,
  offset: number,
  content: Fragment,
  tools: Tools
): number | null {
  if (text.includes(MARKER)) return null
  const marked = parse(
    text.slice(0, offset) + MARKER + text.slice(offset),
    tools
  )
  if (!marked) return null

  const places: number[] = []
  marked.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    let at = node.text.indexOf(MARKER)
    while (at >= 0) {
      places.push(pos + at)
      at = node.text.indexOf(MARKER, at + 1)
    }
  })
  if (places.length !== 1) return null

  const place = places[0]!
  try {
    const doc = tools.type.schema.topNodeType.create(null, marked)
    const rest = new Transform(doc).delete(place, place + 1).doc.content
    return rest.eq(content) ? place : null
  } catch {
    return null
  }
}

// Put the cursor where it was in the text. `text` is the text of the
// node, `offset` is where the cursor was in it, and `content` is what
// the node became.
function restoreCursor(
  tr: Transaction,
  range: Range,
  text: string,
  offset: number,
  content: Fragment,
  tools: Tools
) {
  const tail = text.slice(offset)
  const places: number[] = []
  const chars: string[] = []
  tr.doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (!node.isText || !node.text) return
    for (let index = 0; index < node.text.length; index++) {
      places.push(pos + index)
      chars.push(node.text[index]!)
    }
  })

  let at = chars.length
  let rest = tail.length
  while (at > 0 && rest > 0 && chars[at - 1] === tail[rest - 1]) {
    at--
    rest--
  }
  const byTail = () =>
    at < places.length
      ? PMSelection.near(tr.doc.resolve(places[at]!), 1)
      : PMSelection.near(tr.doc.resolve(range.to), -1)

  // The text after the cursor is the end of the text of the content, as
  // far as both are the same. With all of it the same, that is the place.
  // Markdown syntax after the cursor is not in the text of the content,
  // so the place is looked for with a marker then.
  if (rest > 0) {
    const reach = Math.min(offset + MARKER_REACH, text.length)
    for (let next = offset; next <= reach; next++) {
      const place = placeOf(text, next, content, tools)
      if (place == null) continue
      tr.setSelection(PMSelection.near(tr.doc.resolve(range.from + place), 1))
      return
    }
  }
  tr.setSelection(byTail())
}

// Replace a node whose text is valid, with the cursor in it.
function upgradeAtCursor(
  tr: Transaction,
  pos: number,
  cursor: number,
  tools: Tools
) {
  const node = tr.doc.nodeAt(pos)
  if (!node || node.type !== tools.type) return
  const text = node.textContent
  if (isTooLong(text)) return
  const content = parse(text, tools)
  if (!content || hasInvalid(content, tools.type)) return
  if (!tools.keepsAll(text)) return

  const range = replace(tr, { from: pos, to: pos + node.nodeSize }, content)
  if (!range) return
  restoreCursor(tr, range, text, cursor - pos - 1, content, tools)
  widen(tr, range, tools)
}

// The nearest `mdx_invalid` nodes before and after the range, among the
// blocks next to it.
function invalidSiblings(tr: Transaction, { from, to }: Range, type: NodeType) {
  const $from = tr.doc.resolve(from)
  const parent = $from.parent
  const first = $from.index()
  const last = tr.doc.resolve(to).index()

  const starts: number[] = []
  let offset = $from.start()
  for (let index = 0; index < parent.childCount; index++) {
    starts.push(offset)
    offset += parent.child(index).nodeSize
  }

  let before: number | null = null
  for (let index = first - 1; index >= 0 && before == null; index--)
    if (parent.child(index).type === type) before = starts[index]!

  let after: number | null = null
  for (let index = last; index < parent.childCount && after == null; index++)
    if (parent.child(index).type === type)
      after = starts[index]! + parent.child(index).nodeSize

  return { before, after }
}

// An error in a component leaves the tags of the component as nodes of
// their own, and a tag is not valid without its partner. So also read a
// range together with the invalid nodes around it.
function widen(tr: Transaction, range: Range, tools: Tools) {
  for (;;) {
    const { before, after } = invalidSiblings(tr, range, tools.type)
    if (before == null || after == null) return
    const next = reparse(tr, { from: before, to: after }, tools)
    if (!next) return
    range = next
  }
}

function upgrade(tr: Transaction, pos: number, tools: Tools) {
  const node = tr.doc.nodeAt(pos)
  if (!node || node.type !== tools.type) return
  // A node that is too long stays as it is, with the message it has.
  if (isTooLong(node.textContent)) return
  const content = parse(node.textContent, tools)
  if (!content) return

  const own = { from: pos, to: pos + node.nodeSize }
  const first = content.firstChild
  const same = content.childCount === 1 && first?.type === tools.type

  if (!same) {
    if (!tools.keepsAll(node.textContent)) {
      // The node stays, and what its message says can be gone.
      const message = messageOf(content, tools.type)
      if (message !== node.attrs.message)
        tr.setNodeAttribute(pos, 'message', message).setMeta(
          'addToHistory',
          false
        )
      return
    }
    const range = replace(tr, own, content)
    if (range && !hasInvalid(content, tools.type)) widen(tr, range, tools)
    return
  }

  // The node is not valid on its own. It can be a tag that has its
  // partner now.
  const { before, after } = invalidSiblings(tr, own, tools.type)
  const range =
    (after != null && reparse(tr, { from: own.from, to: after }, tools)) ||
    (before != null && reparse(tr, { from: before, to: own.to }, tools))
  if (range) {
    widen(tr, range, tools)
    return
  }

  if (first.attrs.message !== node.attrs.message)
    tr.setNodeAttribute(pos, 'message', first.attrs.message).setMeta(
      'addToHistory',
      false
    )
}

// An undo or a redo gives a node the text it had, with the message of
// the text it has now. Give the nodes it changed the message of their
// text. The history keeps this with the undo or the redo it follows.
function refreshMessages(
  oldState: EditorState,
  state: EditorState,
  tools: Tools
) {
  // The part of the document that is not the same as before.
  const start = oldState.doc.content.findDiffStart(state.doc.content)
  const end = oldState.doc.content.findDiffEnd(state.doc.content)
  if (start == null || !end) return null

  // A node that was not changed is the very same node as before.
  const invalidIn = (doc: Node, to: number) => {
    const nodes = new Map<Node, number>()
    const from = Math.min(start, to)
    doc.nodesBetween(from, Math.max(start, to), (node, pos) => {
      if (node.type === tools.type) nodes.set(node, pos)
    })
    return nodes
  }
  const before = invalidIn(oldState.doc, end.a)
  const found = invalidIn(state.doc, end.b)
  before.forEach((_pos, node) => found.delete(node))

  const tr = state.tr
  found.forEach((pos, node) => {
    // A node that is too long keeps the message it has.
    if (isTooLong(node.textContent)) return
    const content = parse(node.textContent, tools)
    if (!content) return
    const message = messageOf(content, tools.type)
    if (message !== node.attrs.message)
      tr.setNodeAttribute(pos, 'message', message)
  })
  return tr.steps.length > 0 ? tr : null
}

// The state is where the node is that was edited since the selection
// got in it, if any.
const key = new PluginKey<number | null>('MILKDOWN_MDX_INVALID_UPGRADE')

/// An `mdx_invalid` node holds text that is not valid MDX, and the text
/// can be edited. This plugin reads the text again after every edit in
/// the node. Once all of it is valid, the node is replaced by the nodes
/// the text parses into, and the cursor stays where it is in the text.
/// The edit and the replacement are one step of the history, so an undo
/// gives the node back with the text it had before the edit. A
/// replacement that comes later, when the selection leaves or the editor
/// loses focus, can be a step of its own: an undo then gives the node
/// back with the text it had after the edit.
///
/// When the selection leaves a node that was edited, or the editor loses
/// focus, the plugin also takes a part of the text that is valid, and
/// gives the node the new message of the parser. The editor loses focus
/// when the focus goes to an element that is not in it, from the editor
/// or from an element in it. A view of a node that has such an element
/// lets the `focusout` event through `stopEvent`.
///
/// With `upgradeWhileTyping` of `mdxInvalidConfig` turned off, a node is
/// not replaced while the selection is in it. It is read again only when
/// the selection leaves it or the editor loses focus.
///
/// A tag of a component is not valid without its partner. When a node
/// is valid again, the plugin also reads it together with the invalid
/// nodes around it, so the tags that an error split off join again.
///
/// An undo or a redo replaces no node. A node also stays when its text
/// has a link definition, which has no node in the document. Such a node
/// has no message once its text is valid.
///
/// The plugin does not act on a remote change, or on
/// an undo of a collaboration binding.
///
/// The plugin replaces no node while the editor is not editable. A node
/// that was edited before stays as it is then, also when the selection
/// leaves it or the editor loses focus. It is read again after the next
/// edit in it.
///
/// The plugin does not read a text that is longer than 10000 characters.
/// A node with a longer text stays an `mdx_invalid` node with the message
/// it has, also when the text is valid. Nothing of the text is lost, and
/// it is read again when the document is loaded again from its markdown.
/// A document that is loaded from JSON or from HTML keeps the node as it
/// is. When nodes are read together, the limit is on the markdown of all
/// of them.
export const mdxInvalidUpgradePlugin = $prose((ctx) => {
  const tools = (): Tools => ({
    type: mdxInvalidSchema.type(ctx),
    parser: ctx.get(parserCtx),
    serializer: ctx.get(serializerCtx),
    keepsAll: (markdown) => {
      try {
        const remark = ctx.get(remarkCtx)
        if (hasDefinition(remark.parse(markdown) as MarkdownTree)) return false
        const state = new ParserState(ctx.get(schemaCtx))
        return state.run(remark, markdown).toResult().detached.length === 0
      } catch {
        return false
      }
    },
  })

  const run = (state: EditorState, pos: number) => {
    const tr = state.tr
    upgrade(tr, pos, tools())
    return tr.steps.length > 0 ? tr : null
  }

  const runAtCursor = (state: EditorState, pos: number) => {
    const tr = state.tr
    upgradeAtCursor(tr, pos, state.selection.head, tools())
    return tr.steps.length > 0 ? tr : null
  }

  // The view of the editor, to know whether the editor is editable.
  let editor: EditorView | null = null
  const isEditable = () => editor?.editable ?? true

  const live = (
    transactions: readonly Transaction[],
    oldState: EditorState,
    newState: EditorState
  ) => {
    if (!isEditable()) return null
    const type = mdxInvalidSchema.type(ctx)
    const edited = key.getState(oldState) ?? null
    const before = targetOf(oldState, edited, type)
    if (!before) return null
    const pos = mapNode(
      before.pos,
      transactions.map((tr) => tr.mapping)
    )
    if (pos == null) return null
    const node = newState.doc.nodeAt(pos)
    if (node?.type !== type) return null
    // A change in another part of the document is not an edit of the node.
    const changed = !node.content.eq(before.node.content)
    if (!changed && edited == null) return null
    if (!isInside(newState.selection, pos, node)) return run(newState, pos)

    // The selection is still in the node. Leave an undo alone, and
    // text that an input method is still composing.
    const { selection } = newState
    if (!changed || !selection.empty) return null
    if (!upgradesWhileTyping(ctx)) return null
    if (
      transactions.some(
        (tr) => isHistoryTransaction(tr) || tr.getMeta('composition') != null
      )
    )
      return null
    return runAtCursor(newState, pos)
  }

  // Read the node that was edited again when the focus leaves the
  // editor. A move of the focus to another element in the editor is not
  // a leave.
  const leave = (view: EditorView, event: FocusEvent) => {
    const to = event.relatedTarget
    if (to instanceof globalThis.Node && view.dom.contains(to)) return
    if (!view.editable) return
    const { state } = view
    const edited = key.getState(state)
    const tr = edited == null ? null : run(state, edited)
    if (tr) view.dispatch(tr)
  }

  return new Plugin<number | null>({
    key,
    state: {
      init: () => null,
      apply: (tr, edited, oldState, newState) => {
        // An undo or a redo is not an edit, and what it gives back is
        // not read again when the selection leaves.
        if (tr.docChanged && isHistoryTransaction(tr)) return null

        const type = mdxInvalidSchema.type(ctx)
        const before = targetOf(oldState, edited, type)
        if (!before) return null
        const pos = mapNode(before.pos, [tr.mapping])
        if (pos == null) return null
        const node = newState.doc.nodeAt(pos)
        if (node?.type !== type || !isInside(newState.selection, pos, node))
          return null
        // A change of a peer is not an edit of this editor. The peer reads
        // the node again itself.
        const changed =
          !isSyncedChain(tr) && !node.content.eq(before.node.content)
        return edited != null || changed ? pos : null
      },
    },
    view: (view) => {
      editor = view
      return {
        destroy: () => {
          editor = null
        },
      }
    },
    appendTransaction: (transactions, oldState, newState) => {
      if (transactions.some(isSyncedChain)) return null
      // An undo or a redo only gets the messages of its nodes again. It
      // does not replace a node.
      const restored = transactions.some(
        (tr) => tr.docChanged && isHistoryTransaction(tr)
      )
      return restored
        ? refreshMessages(oldState, newState, tools())
        : live(transactions, oldState, newState)
    },
    props: {
      handleDOMEvents: {
        blur: (view, event) => {
          leave(view, event)
          return false
        },
        // The focus can also be in an element in the editor, such as an
        // input in a node view. Such an element does not blur the editor.
        focusout: (view, event) => {
          if (event.target !== view.dom) leave(view, event)
          return false
        },
      },
    },
  })
})

withMeta(mdxInvalidUpgradePlugin, {
  displayName: 'Prose<mdxInvalidUpgrade>',
  group: 'Mdx',
})
