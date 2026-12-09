import type { Fragment, Node, NodeType } from '@milkdown/prose/model'
import type { EditorState, Selection, Transaction } from '@milkdown/prose/state'
import type { Parser, Serializer } from '@milkdown/transformer'

import { parserCtx, serializerCtx } from '@milkdown/core'
import { isHistoryTransaction } from '@milkdown/prose/history'
import {
  Plugin,
  PluginKey,
  Selection as PMSelection,
} from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { mdxInvalidSchema } from './schema'

interface Tools {
  type: NodeType
  parser: Parser
  serializer: Serializer
}

interface Range {
  from: number
  to: number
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
  const content = parse(markdown, tools)
  if (!content || hasInvalid(content, tools.type)) return null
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

  const start = tr.steps.length
  try {
    tr.delete(to - close.nodeSize, to).delete(from, from + open.nodeSize)
    const $from = tr.doc.resolve(from)
    const $to = tr.doc.resolve(from + inner.size)
    const blockRange = $from.blockRange($to, (node) => node === $from.parent)
    if (!blockRange) throw new RangeError('No range to wrap')
    tr.wrap(blockRange, [{ type: element.type, attrs: element.attrs }])
  } catch {
    // Take the steps back and let the caller replace the range.
    while (tr.steps.length > start) {
      const index = tr.steps.length - 1
      tr.step(tr.steps[index]!.invert(tr.docs[index]!))
    }
    return null
  }
  return { from, to: from + element.nodeSize }
}

// Put the cursor where it was in the text. The text after the cursor in
// the node is the end of the text of what the node became, as far as
// both are the same.
function restoreCursor(tr: Transaction, range: Range, tail: string) {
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
  const selection =
    at < places.length
      ? PMSelection.near(tr.doc.resolve(places[at]!), 1)
      : PMSelection.near(tr.doc.resolve(range.to), -1)
  tr.setSelection(selection)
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
  const content = parse(text, tools)
  if (!content || hasInvalid(content, tools.type)) return

  const range = replace(tr, { from: pos, to: pos + node.nodeSize }, content)
  if (!range) return
  restoreCursor(tr, range, text.slice(cursor - pos - 1))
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
  const content = parse(node.textContent, tools)
  if (!content) return

  const own = { from: pos, to: pos + node.nodeSize }
  const first = content.firstChild
  const same = content.childCount === 1 && first?.type === tools.type

  if (!same) {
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

const key = new PluginKey<boolean>('MILKDOWN_MDX_INVALID_UPGRADE')

// A node that is longer than this is not read on every edit.
const MAX_LIVE_LENGTH = 10000

/// An `mdx_invalid` node holds text that is not valid MDX, and the text
/// can be edited. This plugin reads the text again after every edit in
/// the node. Once all of it is valid, the node is replaced by the nodes
/// the text parses into, and the cursor stays where it is in the text.
/// The edit and the replacement are one step of the history, so an undo
/// gives the node back with the text it had before the edit.
///
/// When the selection leaves a node that was edited, or the editor loses
/// focus, the plugin also takes a part of the text that is valid, and
/// gives the node the new message of the parser.
///
/// A tag of a component is not valid without its partner. When a node
/// is valid again, the plugin also reads it together with the invalid
/// nodes around it, so the tags that an error split off join again.
export const mdxInvalidUpgradePlugin = $prose((ctx) => {
  const tools = (): Tools => ({
    type: mdxInvalidSchema.type(ctx),
    parser: ctx.get(parserCtx),
    serializer: ctx.get(serializerCtx),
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

  return new Plugin<boolean>({
    key,
    // Whether the node that the selection is in was edited since the
    // selection got there.
    state: {
      init: () => false,
      apply: (tr, edited, oldState, newState) => {
        const type = mdxInvalidSchema.type(ctx)
        const before = invalidAround(oldState, type)
        if (!before) return false
        const pos = tr.mapping.map(before.pos, 1)
        const node = newState.doc.nodeAt(pos)
        if (node?.type !== type || !isInside(newState.selection, pos, node))
          return false
        return edited || tr.docChanged
      },
    },
    appendTransaction: (transactions, oldState, newState) => {
      const changed = transactions.some((tr) => tr.docChanged)
      if (!changed && !key.getState(oldState)) return null

      const type = mdxInvalidSchema.type(ctx)
      const before = invalidAround(oldState, type)
      if (!before) return null
      const pos = transactions.reduce(
        (mapped, tr) => tr.mapping.map(mapped, 1),
        before.pos
      )
      const node = newState.doc.nodeAt(pos)
      if (node?.type !== type) return null
      if (!isInside(newState.selection, pos, node)) return run(newState, pos)

      // The selection is still in the node. Leave an undo alone, and
      // text that an input method is still composing.
      const { selection } = newState
      if (!changed || !selection.empty) return null
      if (node.content.size > MAX_LIVE_LENGTH) return null
      if (
        transactions.some(
          (tr) => isHistoryTransaction(tr) || tr.getMeta('composition') != null
        )
      )
        return null
      return runAtCursor(newState, pos)
    },
    props: {
      handleDOMEvents: {
        blur: (view) => {
          const { state } = view
          if (!key.getState(state)) return false
          const found = invalidAround(state, mdxInvalidSchema.type(ctx))
          const tr = found && run(state, found.pos)
          if (tr) view.dispatch(tr)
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
