import type { EditorView } from '@milkdown/prose/view'

import type { TableBlockTools } from './types'

// The tools of each table view, by the DOM node of the view. A node view
// has no other way to be found from a position in the document. The keys
// are the nodes of one editor, so no state crosses editors.
const toolsOfView = new WeakMap<Node, TableBlockTools>()

export function registerTableBlockTools(dom: Node, tools: TableBlockTools) {
  toolsOfView.set(dom, tools)
}

/// The keyboard entry to the buttons of the table view at `pos`.
export function findTableBlockTools(view: EditorView, pos: number) {
  const dom = view.nodeDOM(pos)
  return dom ? toolsOfView.get(dom) : undefined
}
