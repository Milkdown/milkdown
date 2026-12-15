import type { NodeType } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { codeBlockSchema } from '@milkdown/preset-commonmark'
import {
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
} from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../../__internal__/meta'

// The arrow keys, with the side of the text that each one leaves by.
const arrows: Record<
  string,
  { dir: 'up' | 'down' | 'left' | 'right'; side: -1 | 1 }
> = {
  ArrowUp: { dir: 'up', side: -1 },
  ArrowLeft: { dir: 'left', side: -1 },
  ArrowDown: { dir: 'down', side: 1 },
  ArrowRight: { dir: 'right', side: 1 },
}

/// Move the caret into the code next to it, for an arrow key at the edge
/// of a line of text. The caret goes to the start of the code that comes
/// after the text, and to the end of the code that comes before it.
/// Without this the browser moves the caret, and not every browser moves
/// it into the code, or to that place in it.
///
/// It is for the `handleKeyDown` of a plugin whose nodes are shown by a
/// `CodeMirrorNodeView`. `isCode` tells whether a node is one of them.
/// It returns whether it moved the caret.
export function moveIntoCodeWithArrowKey(
  view: EditorView,
  event: KeyboardEvent,
  isCode: (type: NodeType) => boolean
): boolean {
  const arrow = arrows[event.key]
  if (!arrow) return false
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
    return false
  const { selection, doc } = view.state
  const { $head } = selection
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  // CodeMirror has the keys of the caret that is in code.
  if ($head.depth === 0 || isCode($head.parent.type)) return false
  if (!view.endOfTextblock(arrow.dir)) return false

  const edge = arrow.side > 0 ? $head.after() : $head.before()
  const next = Selection.near(doc.resolve(edge), arrow.side)
  if (!(next instanceof TextSelection)) return false
  if (!isCode(next.$head.parent.type)) return false
  view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
  return true
}

/// The arrow keys that move the caret from a line of text into the code
/// block next to it.
export const codeBlockArrowKeys = $prose((ctx) => {
  const type = codeBlockSchema.type(ctx)
  return new Plugin({
    key: new PluginKey('MILKDOWN_CODE_BLOCK_ARROW_KEYS'),
    props: {
      handleKeyDown: (view, event) =>
        moveIntoCodeWithArrowKey(view, event, (node) => node === type),
    },
  })
})

withMeta(codeBlockArrowKeys, {
  displayName: 'Prose<codeBlockArrowKeys>',
  group: 'CodeBlock',
})
