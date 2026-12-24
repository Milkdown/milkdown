import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { changedRanges, withMeta } from '../__internal__'

const lineEnd = /\r\n?/g

// Call `found` for each text with a `\r` in the code blocks of the range.
function eachText(
  doc: Node,
  from: number,
  to: number,
  found: (pos: number, text: Node) => void
) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    // By the name, so that a schema without a code block keeps this plugin.
    if (node.type.name !== 'code_block') return false

    node.forEach((child, offset) => {
      if (child.isText && child.text!.includes('\r'))
        found(pos + 1 + offset, child)
    })
    return false
  })
}

const hasLineEnd = (doc: Node, from: number, to: number) => {
  let found = false
  eachText(doc, from, to, () => {
    found = true
  })
  return found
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

// Replace each `\r\n` and `\r` in the code blocks of the ranges with `\n`.
function normalize(
  state: EditorState,
  ranges: readonly (readonly [number, number])[]
): Transaction | undefined {
  const texts = new Map<number, Node>()
  ranges.forEach(([from, to]) =>
    eachText(state.doc, from, to, (pos, text) => texts.set(pos, text))
  )
  if (!texts.size) return

  const { tr, schema, selection } = state
  // One step for each text, because each step keeps a copy of the document.
  // The `\r` of each `\r\n` goes, and a `\r` alone becomes `\n`. Thus only
  // the removed `\r` move the positions after them back.
  const removed: number[] = []
  // From the end, so that a replace does not move the next positions.
  ;[...texts]
    .sort(([a], [b]) => b - a)
    .forEach(([pos, text]) => {
      for (const match of text.text!.matchAll(/\r\n/g))
        removed.push(pos + match.index!)
      tr.replaceWith(
        pos,
        pos + text.nodeSize,
        schema.text(text.text!.replace(lineEnd, '\n'), text.marks)
      )
    })

  // A replace of a whole text moves a cursor in it to its end. Put the
  // cursor where it was in the text.
  if (selection instanceof TextSelection) {
    removed.sort((a, b) => a - b)
    const map = (pos: number) => pos - countBefore(removed, pos)
    tr.setSelection(
      TextSelection.create(tr.doc, map(selection.anchor), map(selection.head))
    )
  }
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
/// their line ends.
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
      normalize(newState, changedRanges(trs, hasLineEnd)),
  })
})

withMeta(codeLineEndPlugin, {
  displayName: 'Prose<codeLineEndPlugin>',
  group: 'CodeBlock',
})
