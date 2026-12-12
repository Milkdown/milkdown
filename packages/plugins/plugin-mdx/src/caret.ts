import type { NodeType, ResolvedPos } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { mdxJsxTextSchema } from './schema'

/// The caret of the editor, when it is one place and not a range.
const caretOf = (state: EditorState): ResolvedPos | null => {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return null
  return selection.$head
}

/// Where the caret needs a guard, if it does: `-1` for a guard before
/// the caret, `1` for one after it.
///
/// At an edge of an inline element the browser has one caret for two
/// places of the document, one in the element and one out of it. It
/// takes the caret as the end of the text before it, or as the start of
/// the text after it when there is nothing before. So it has the wrong
/// place right after an element, at the start of an element, and at the
/// start of a line that starts with an element.
const guardSideOf = ($pos: ResolvedPos, type: NodeType): -1 | 1 | null => {
  const { nodeBefore, nodeAfter, parent } = $pos
  if (nodeBefore) return nodeBefore.type === type ? -1 : null
  if (parent.type === type) return -1
  return nodeAfter?.type === type ? 1 : null
}

const guard = () => {
  const dom = document.createElement('img')
  dom.className = 'ProseMirror-separator'
  dom.alt = ''
  return dom
}

const isOneCharacter = (text: string): boolean => {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text).length === 1
  const segments = new Intl.Segmenter().segment(text)[Symbol.iterator]()
  return !segments.next().done && !!segments.next().done
}

/// Whether the view of the node at `pos` shows the content of the node.
/// A view with no `contentDOM` does not: the place in it is not on the
/// screen, and the editor takes the node as one thing.
const showsContent = (view: EditorView, pos: number): boolean =>
  // The editor answers with `atom` for a place in such a view.
  !('atom' in view.domAtPos(pos + 1))

/// Where a press of an arrow key puts the caret when the browser would
/// put it on the wrong side of an edge of an inline element. `null` when
/// the browser has it right, and when the element shows no content: the
/// editor selects that one as a node.
const stepOf = (
  $pos: ResolvedPos,
  type: NodeType,
  forward: boolean,
  shows: (pos: number) => boolean
): number | null => {
  const { parent, parentOffset, nodeBefore } = $pos
  const step = forward ? 1 : -1

  // At an edge, go one place on: the caret is in the element after one
  // press, and out of it after one more.
  const next = forward ? $pos.nodeAfter : nodeBefore
  if (next?.type === type) {
    const start = forward ? $pos.pos : $pos.pos - next.nodeSize
    return shows(start) ? $pos.pos + step : null
  }
  const atEdge = forward ? parentOffset === parent.content.size : !parentOffset
  if (parent.type === type && atEdge) return $pos.pos + step

  // One character after an edge, going back: the browser puts the caret
  // on the other side of the edge.
  if (forward || !nodeBefore?.isText || !isOneCharacter(nodeBefore.text!))
    return null
  const start = $pos.pos - nodeBefore.nodeSize
  return guardSideOf($pos.doc.resolve(start), type) === -1 ? start : null
}

const isRtl = (view: EditorView, pos: number): boolean => {
  const { node } = view.domAtPos(pos)
  const element = node instanceof Element ? node : node.parentElement
  return !!element && getComputedStyle(element).direction === 'rtl'
}

const key = new PluginKey('MILKDOWN_MDX_CARET')

/// Keeps the caret at the edges of an inline JSX element, such as
/// `<Kbd>Ctrl</Kbd>`, where it is in the document.
///
/// - Text that is typed right after an element, or at its start, goes
///   where the caret of the editor is. Some browsers put it on the other
///   side of the edge otherwise.
/// - The left and right arrow keys stop on both sides of an edge. The
///   browser stops on one side only, so some places can not be reached
///   with the keys: the end of a line after an element, for example.
export const mdxCaretPlugin = $prose((ctx) => {
  const type = mdxJsxTextSchema.type(ctx)

  return new Plugin({
    key,
    props: {
      // An element with no size next to the caret. The browser takes
      // the caret as the place next to that element, and not as a place
      // in the text on the other side of the edge.
      decorations: (state) => {
        const $pos = caretOf(state)
        const side = $pos && guardSideOf($pos, type)
        if (!$pos || !side) return null
        return DecorationSet.create(state.doc, [
          Decoration.widget($pos.pos, guard, {
            side,
            key: 'mdx-caret',
            ignoreSelection: true,
          }),
        ])
      },
      handleKeyDown: (view, event) => {
        const { key, shiftKey, altKey, ctrlKey, metaKey } = event
        if (shiftKey || altKey || ctrlKey || metaKey) return false
        if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false

        const $pos = caretOf(view.state)
        if (!$pos) return false

        const forward = (key === 'ArrowRight') !== isRtl(view, $pos.pos)
        const target = stepOf($pos, type, forward, (pos) =>
          showsContent(view, pos)
        )
        if (target == null) return false

        view.dispatch(
          view.state.tr
            .setSelection(TextSelection.create(view.state.doc, target))
            .scrollIntoView()
        )
        return true
      },
    },
  })
})

withMeta(mdxCaretPlugin, {
  displayName: 'Prose<mdxCaret>',
  group: 'Mdx',
})
