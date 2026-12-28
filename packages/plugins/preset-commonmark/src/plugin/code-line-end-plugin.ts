import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { isSyncedChain } from '@milkdown/core'
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
} from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { changedRanges, withMeta } from '../__internal__'

const lineEnd = /\r\n?/g

// See `normalize`.
const MAX_STEPS = 64

interface LineEnd {
  // The position of the `\r`.
  pos: number
  // Whether a `\n` follows the `\r`. Then the `\r` goes.
  crlf: boolean
}

// Call `found` for each code block in the range that holds a `\r`.
function eachCodeBlock(
  doc: Node,
  from: number,
  to: number,
  found: (pos: number, node: Node) => void
) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    // By the name, so that a schema without a code block keeps this plugin.
    if (node.type.name === 'code_block' && node.textContent.includes('\r'))
      found(pos, node)
    return false
  })
}

const hasLineEnd = (doc: Node, from: number, to: number) => {
  let found = false
  eachCodeBlock(doc, from, to, () => {
    found = true
  })
  return found
}

// The line ends of a code block. Each run of texts is one string, so that a
// `\r\n` across two texts with different marks is one line end. Another
// inline node ends a run.
function lineEndsOf(pos: number, node: Node): LineEnd[] {
  const ends: LineEnd[] = []
  let run = ''
  let runStart = 0
  const flush = () => {
    for (const match of run.matchAll(lineEnd))
      ends.push({
        pos: pos + 1 + runStart + match.index!,
        crlf: match[0].length === 2,
      })
    run = ''
  }
  node.forEach((child, offset) => {
    if (!child.isText) {
      flush()
      return
    }
    if (!run) runStart = offset
    run += child.text
  })
  flush()
  return ends
}

// The ranges, sorted, with each overlap merged.
function merge(ranges: readonly (readonly [number, number])[]) {
  const merged: [number, number][] = []
  ;[...ranges]
    .sort((a, b) => a[0] - b[0])
    .forEach(([from, to]) => {
      const last = merged.at(-1)
      if (last && from <= last[1]) last[1] = Math.max(last[1], to)
      else merged.push([from, to])
    })
  return merged
}

// The index of the merged range that holds the character at `pos`, or -1.
function rangeOf(merged: readonly [number, number][], pos: number) {
  let low = 0
  let high = merged.length
  while (low < high) {
    const mid = (low + high) >> 1
    const [from, to] = merged[mid]!
    if (pos >= to) low = mid + 1
    else if (pos < from) high = mid
    else return mid
  }
  return -1
}

// The number of the sorted positions that are before `pos`.
function countBefore(sorted: readonly number[], pos: number) {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (sorted[mid]! < pos) low = mid + 1
    else high = mid
  }
  return low
}

// Replace the span from the first line end of the group to its last in one
// step. Each text in the span keeps its marks, and another inline node stays
// as it is.
function replaceGroup(state: EditorState, tr: Transaction, group: LineEnd[]) {
  const from = group[0]!.pos
  const to = group.at(-1)!.pos + 1
  const drop = new Set(group.filter((end) => end.crlf).map((end) => end.pos))
  const content: Node[] = []
  let at = from
  state.doc.slice(from, to).content.forEach((node) => {
    if (!node.isText) {
      content.push(node)
      at += node.nodeSize
      return
    }
    let text = ''
    // By UTF-16 unit, as the positions of the document count.
    const source = node.text!
    for (let i = 0; i < source.length; i++, at++) {
      const char = source[i]!
      if (char !== '\r') text += char
      else if (!drop.has(at)) text += '\n'
    }
    if (text) content.push(state.schema.text(text, node.marks))
  })
  tr.replaceWith(from, to, content)
}

// Replace each `\r\n` and `\r` in the code blocks of the ranges with `\n`.
//
// A step keeps a copy of the document, so the steps must be few. A step must
// also not span text that the change did not make, or history loses the
// changes in that text. Thus the line ends of each changed range share one
// step: the change made all the text of the range. A line end outside the
// changed ranges, such as in a block that became a code block, gets its own
// step. Above `MAX_STEPS` steps, one step spans each code block.
function normalize(
  state: EditorState,
  ranges: readonly (readonly [number, number])[]
): Transaction | undefined {
  const merged = merge(ranges)
  // By position, because two ranges can touch one code block.
  const codeBlocks = new Map<number, Node>()
  merged.forEach(([from, to]) =>
    eachCodeBlock(state.doc, from, to, (pos, node) => codeBlocks.set(pos, node))
  )
  const blocks = [...codeBlocks].map(([pos, node]) => {
    const byRange = new Map<number, LineEnd[]>()
    const outside: LineEnd[] = []
    lineEndsOf(pos, node).forEach((end) => {
      const index = rangeOf(merged, end.pos)
      if (index < 0) outside.push(end)
      else {
        const group = byRange.get(index)
        if (group) group.push(end)
        else byRange.set(index, [end])
      }
    })
    return { inRanges: [...byRange.values()], outside }
  })

  const steps = blocks.reduce(
    (sum, b) => sum + b.inRanges.length + b.outside.length,
    0
  )
  const groups = blocks.flatMap(({ inRanges, outside }) => {
    if (steps <= MAX_STEPS) return [...inRanges, ...outside.map((end) => [end])]
    const all = [...inRanges.flat(), ...outside].sort((a, b) => a.pos - b.pos)
    return all.length ? [all] : []
  })
  if (!groups.length) return

  const { tr, selection } = state
  // From the end, so that a change does not move the next positions.
  groups
    .sort((a, b) => b[0]!.pos - a[0]!.pos)
    .forEach((group) => replaceGroup(state, tr, group))

  // A replace of a span moves a cursor in it to its end, and ends the
  // selection of an inline node in it. Put the selection where it was. Only
  // a removed `\r` moves the positions after it, because a `\r` alone
  // becomes a `\n` of the same size.
  const removed = groups
    .flat()
    .filter((end) => end.crlf)
    .map((end) => end.pos)
    .sort((a, b) => a - b)
  const map = (pos: number) => pos - countBefore(removed, pos)
  if (selection instanceof TextSelection)
    tr.setSelection(
      TextSelection.create(tr.doc, map(selection.anchor), map(selection.head))
    )
  else if (selection instanceof NodeSelection)
    tr.setSelection(NodeSelection.create(tr.doc, map(selection.from)))
  return tr
}

/// This plugin replaces each `\r\n` and `\r` in a code block with `\n`.
/// ProseMirror turns each newline of a code block into a break when the
/// block becomes a paragraph or a heading. For `\r\n`, it turns the `\r` into
/// a break and keeps the `\n` as text, so the markdown gets an extra line.
///
/// The markdown parser makes code blocks with `\n` only. This plugin is for
/// the other ways in: a JSON document, and text that a command inserts. It
/// changes only `code_block`. Other code nodes, such as a frontmatter, keep
/// their line ends. It does not act on a remote change, or on
/// an undo of a collaboration binding.
export const codeLineEndPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('MILKDOWN_CODE_LINE_END'),
    view: (view) => {
      // A JSON document can have `\r` when the editor is created.
      const tr = normalize(view.state, [[0, view.state.doc.content.size]])
      if (tr) view.dispatch(tr.setMeta('addToHistory', false))
      return {}
    },
    appendTransaction: (trs, _oldState, newState) =>
      // Only a replace can bring a `\r`. The range of a mark step can span
      // older text.
      trs.some(isSyncedChain)
        ? null
        : normalize(newState, changedRanges(trs, hasLineEnd, true)),
  })
})

withMeta(codeLineEndPlugin, {
  displayName: 'Prose<codeLineEndPlugin>',
  group: 'CodeBlock',
})
