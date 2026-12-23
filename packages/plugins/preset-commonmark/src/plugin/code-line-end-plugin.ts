import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'

const lineEnd = /\r\n?/g

// Replace each `\r\n` and `\r` in the code blocks of the range with `\n`.
function normalize(
  state: EditorState,
  ranges: readonly (readonly [number, number])[]
): Transaction | undefined {
  // The text nodes to change, by their position.
  const texts = new Map<number, Node>()
  ranges.forEach(([from, to]) => {
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true
      // By the name, so that a schema without a code block keeps this plugin.
      if (node.type.name !== 'code_block') return false

      node.forEach((child, offset) => {
        if (child.isText && child.text!.includes('\r'))
          texts.set(pos + 1 + offset, child)
      })
      return false
    })
  })
  if (!texts.size) return

  const { tr } = state
  // From the end, so that a replace does not move the next positions.
  ;[...texts]
    .sort(([a], [b]) => b - a)
    .forEach(([pos, text]) => {
      tr.replaceWith(
        pos,
        pos + text.nodeSize,
        state.schema.text(text.text!.replace(lineEnd, '\n'), text.marks)
      )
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
    appendTransaction: (trs, _oldState, newState) => {
      if (!trs.some((tr) => tr.docChanged)) return

      // The ranges that the transactions changed, in newState.doc.
      let ranges: [number, number][] = []
      trs.forEach((tr) => {
        tr.mapping.maps.forEach((map) => {
          ranges = ranges.map(([from, to]) => [
            map.map(from, -1),
            map.map(to, 1),
          ])
          map.forEach((_oldFrom, _oldTo, from, to) => {
            ranges.push([from, to])
          })
        })
      })
      return normalize(newState, ranges)
    },
  })
})

withMeta(codeLineEndPlugin, {
  displayName: 'Prose<codeLineEndPlugin>',
  group: 'CodeBlock',
})
