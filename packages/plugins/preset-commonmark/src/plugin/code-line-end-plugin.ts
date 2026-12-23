import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { changedRanges, withMeta } from '../__internal__'

const lineEnd = /\r\n?/g

// Call `found` for each `\r\n` and `\r` in the code blocks of the range,
// with its position and its text.
function eachLineEnd(
  doc: Node,
  from: number,
  to: number,
  found: (pos: number, text: string) => void
) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    // By the name, so that a schema without a code block keeps this plugin.
    if (node.type.name !== 'code_block') return false

    node.forEach((child, offset) => {
      if (!child.isText) return
      for (const match of child.text!.matchAll(lineEnd))
        found(pos + 1 + offset + match.index, match[0])
    })
    return false
  })
}

const hasLineEnd = (doc: Node, from: number, to: number) => {
  let found = false
  eachLineEnd(doc, from, to, () => {
    found = true
  })
  return found
}

// Replace each `\r\n` and `\r` in the code blocks of the ranges with `\n`.
function normalize(
  state: EditorState,
  ranges: readonly (readonly [number, number])[]
): Transaction | undefined {
  const lineEnds = new Map<number, string>()
  ranges.forEach(([from, to]) =>
    eachLineEnd(state.doc, from, to, (pos, text) => lineEnds.set(pos, text))
  )
  if (!lineEnds.size) return

  const { tr } = state
  // From the end, so that a change does not move the next positions. Only
  // the `\r` changes, so that the selection stays where it is in the text.
  ;[...lineEnds]
    .sort(([a], [b]) => b - a)
    .forEach(([pos, text]) => {
      if (text === '\r\n') tr.delete(pos, pos + 1)
      else tr.insertText('\n', pos, pos + 1)
    })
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
