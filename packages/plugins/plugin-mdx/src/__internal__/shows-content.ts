import type { EditorView } from '@milkdown/prose/view'

/// Whether the view of the node at `pos` shows the content of the node.
/// A view with no `contentDOM` does not: the place in it is not on the
/// screen, and the editor takes the node as one thing.
export const showsContent = (view: EditorView, pos: number): boolean =>
  // The editor answers with `atom` for a place in such a view.
  !('atom' in view.domAtPos(pos + 1))
