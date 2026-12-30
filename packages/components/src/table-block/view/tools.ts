import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { EditorView } from '@milkdown/prose/view'

import { createSlice } from '@milkdown/ctx'

import type { TableBlockTools } from './types'

import { withMeta } from '../../__internal__/meta'

type ToolsOfView = WeakMap<Node, TableBlockTools>

// The tools of each table view of one editor, by the DOM node of the
// view. A node view has no other way to be found from a position in the
// document. The slice has no default value: each editor gets its own map.
const toolsOfViewCtx = createSlice(
  undefined as ToolsOfView | undefined,
  'tableBlockToolsCtx'
)

/// @internal
export const tableBlockTools: MilkdownPlugin = (ctx) => {
  ctx.inject(toolsOfViewCtx, new WeakMap())
  return () => {
    return () => {
      ctx.remove(toolsOfViewCtx)
    }
  }
}

withMeta(tableBlockTools, {
  displayName: 'Ctx<tableBlockToolsCtx>',
  kind: 'Ctx',
  // The name of the slice that the plugin injects.
  target: 'tableBlockToolsCtx',
  group: 'TableBlock',
})

// A host can use the table view without the `tableBlock` list. The view
// then has no keyboard entry.
function toolsOf(ctx: Ctx) {
  return ctx.isInjected(toolsOfViewCtx) ? ctx.get(toolsOfViewCtx) : undefined
}

export function registerTableBlockTools(
  ctx: Ctx,
  dom: Node,
  tools: TableBlockTools
) {
  toolsOf(ctx)?.set(dom, tools)
}

/// The keyboard entry to the buttons of the table view at `pos`.
export function findTableBlockTools(ctx: Ctx, view: EditorView, pos: number) {
  const dom = view.nodeDOM(pos)
  return dom ? toolsOf(ctx)?.get(dom) : undefined
}
