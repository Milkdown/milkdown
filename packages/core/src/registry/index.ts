import type { InputRule } from '@milkdown/prose/inputrules'
import type { Slice } from '@milkdown/prose/model'
import type { Plugin } from '@milkdown/prose/state'
import type {
  EditorView,
  MarkViewConstructor,
  NodeViewConstructor,
} from '@milkdown/prose/view'
import type {
  MarkSchema,
  NodeSchema,
  RemarkPlugin,
} from '@milkdown/transformer'

import { createSlice } from '@milkdown/ctx'

/// A slice which stores the nodes spec.
export const nodesCtx = createSlice([] as Array<[string, NodeSchema]>, 'nodes')

/// A slice which stores the marks spec.
export const marksCtx = createSlice([] as Array<[string, MarkSchema]>, 'marks')

/// A slice which stores the remark plugins.
export const remarkPluginsCtx = createSlice(
  [] as RemarkPlugin[],
  'remarkPlugins'
)

/// A slice which stores the prosemirror plugins.
export const prosePluginsCtx = createSlice([] as Plugin[], 'prosePlugins')

/// A slice which stores the input rules.
export const inputRulesCtx = createSlice([] as InputRule[], 'inputRules')

type NodeView = [nodeId: string, view: NodeViewConstructor]

/// A slice which stores the prosemirror node views.
export const nodeViewCtx = createSlice([] as NodeView[], 'nodeView')

type MarkView = [nodeId: string, view: MarkViewConstructor]

/// A slice which stores the prosemirror mark views.
export const markViewCtx = createSlice([] as MarkView[], 'markView')

/// A paste rule function which takes a slice and returns a new slice.
export type PasteRule = {
  /// The function to run the paste rule.
  run: (slice: Slice, view: EditorView, isPlainText: boolean) => Slice
  /// The priority of the paste rule. Higher priority rules will be run first.
  /// Default is 50.
  priority?: number
}

/// A slice which contains the paste rules.
export const pasteRulesCtx = createSlice([] as PasteRule[], 'pasteRule')
