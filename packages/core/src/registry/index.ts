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

/// A slice which stores the prosemirror plugins that the plugins of the
/// editor give. The plugins of the editor itself are not in it: the state
/// manager adds them when it builds the state. See `editorStateManagerCtx`.
export const prosePluginsCtx = createSlice([] as Plugin[], 'prosePlugins')

/// A slice which stores the prosemirror plugins that go before the ones
/// in `prosePluginsCtx` in the state. Use it for a plugin that must come
/// first, for example because the views of the other plugins need what
/// its view makes. The view plugin of the editor puts the plugin that
/// makes the container of the editor here.
export const leadingProsePluginsCtx = createSlice(
  [] as Plugin[],
  'leadingProsePlugins'
)

/// A slice which contains the plugins in `prosePluginsCtx` that are not
/// in the state for now. A plugin that takes the place of other plugins
/// for some time puts them here, and takes them out again later. The
/// plugins keep their position in `prosePluginsCtx`.
///
/// Call `reconfigure` of the state manager after a change.
export const suppressedProsePluginsCtx = createSlice(
  [] as Plugin[],
  'suppressedProsePlugins'
)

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
