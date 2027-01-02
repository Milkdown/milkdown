import type { Node } from '@milkdown/kit/prose/model'
import type { EditorProps, EditorView } from '@milkdown/kit/prose/view'

import { NodeSelection } from '@milkdown/kit/prose/state'

import type { InlineEditTooltip } from './view'

/// The props of the editor that an `InlineEditTooltip` needs: Escape in
/// the editor closes the tooltip, and a click on the selected node opens
/// it again.
///
/// `getTooltip` gives the tooltip of the editor, or `null` when it is not
/// there.
export function inlineEditTooltipProps(
  nodeType: string,
  getTooltip: () => InlineEditTooltip | null
): EditorProps {
  const isSelected = (view: EditorView, nodePos: number) => {
    const { selection } = view.state
    return selection instanceof NodeSelection && selection.from === nodePos
  }
  // The selection does not change on a click on the node that is
  // selected, so the tooltip is opened here after it was closed.
  const reopen = (
    view: EditorView,
    _pos: number,
    node: Node,
    nodePos: number
  ) => {
    const tooltip = getTooltip()
    if (node.type.name !== nodeType || !tooltip || tooltip.isOpen) return false
    return isSelected(view, nodePos) && tooltip.reopen(view)
  }
  // A click right after another one is a double or a triple click. The
  // editor has put the cursor next to the node by then. The node is
  // selected again, so the tooltip stays or opens.
  const select = (
    view: EditorView,
    _pos: number,
    node: Node,
    nodePos: number
  ) => {
    const tooltip = getTooltip()
    if (node.type.name !== nodeType || !tooltip) return false
    if (!isSelected(view, nodePos)) {
      const { tr, doc } = view.state
      view.dispatch(tr.setSelection(NodeSelection.create(doc, nodePos)))
    }
    if (!tooltip.isOpen) tooltip.reopen(view)
    return true
  }

  return {
    handleKeyDown: (view, event) => {
      const tooltip = getTooltip()
      if (event.key !== 'Escape' || !tooltip?.isOpen) return false
      tooltip.close(view)
      return true
    },
    handleClickOn: reopen,
    handleDoubleClickOn: select,
    handleTripleClickOn: select,
  }
}
