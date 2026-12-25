import type { EditorState } from '@milkdown/prose/state'

import { createNodeSignature } from '@milkdown/prose'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import type { AgentConfig, BlockRefEntry, ResolvedBlockRef } from './types'

import { withMeta } from './__internal__/with-meta'
import { agentConfig } from './agent-config'
import { alignBlockRefs } from './align'

/// One entry for each top-level block, in document order.
type BlockRefState = readonly BlockRefEntry[]

const blockRefKey = new PluginKey<BlockRefState>('MILKDOWN_AGENT_BLOCK_REFS')

/// Make the ProseMirror plugin that keeps the block references.
///
/// The counter of refs is in the closure of this call, not in the plugin
/// state. Thus a new editor state with the same plugin, such as one from
/// `EditorState.create` or `replaceAll(markdown, true)`, gets new refs
/// and never uses an old ref again. Call this function once for each
/// editor. A new call starts at `b1` again: an editor that is destroyed
/// and created again does not continue the old counter.
export function createBlockRefPlugin(
  config: AgentConfig = {}
): Plugin<BlockRefState> {
  let next = 1
  const allocate = () => `b${next++}`
  const signature = createNodeSignature(config.ignoreAttrs)

  return new Plugin<BlockRefState>({
    key: blockRefKey,
    state: {
      init: (_, { doc }) =>
        doc.children.map(() => ({ ref: allocate(), rev: 0 })),
      apply: (tr, value, oldState, newState) => {
        if (!tr.docChanged) return value

        const entries = alignBlockRefs(
          oldState.doc.children,
          value,
          newState.doc.children,
          { allocate, signature }
        )
        const same =
          entries.length === value.length &&
          entries.every((entry, i) => entry === value[i])
        return same ? value : entries
      },
    },
  })
}

/// The plugin that gives a reference to each top-level block of the
/// document. The plugin keeps the references in its state. It does not
/// change the schema, the attrs of a node, or the document. It reads
/// `ignoreAttrs` from `agentConfig` when the editor starts.
export const blockRefPlugin = $prose((ctx) =>
  createBlockRefPlugin(ctx.get(agentConfig.key))
)

withMeta(blockRefPlugin, {
  displayName: 'Prose<blockRef>',
  group: 'Agent',
})

/// Get the block references of `state`, one entry for each top-level
/// block in document order. Returns an empty list when the state does
/// not have the block reference plugin.
export function getBlockRefs(state: EditorState): readonly BlockRefEntry[] {
  return blockRefKey.getState(state) ?? []
}

/// Get the block reference of the top-level block at `index`. Returns
/// `undefined` when no block is at `index`.
export function getBlockRefAt(
  state: EditorState,
  index: number
): BlockRefEntry | undefined {
  return getBlockRefs(state)[index]
}

/// Find the top-level block with the reference `ref`. Returns
/// `undefined` when no block of `state` has this reference, for example
/// when the block is deleted.
export function resolveBlockRef(
  state: EditorState,
  ref: string
): ResolvedBlockRef | undefined {
  const entries = getBlockRefs(state)
  const index = entries.findIndex((entry) => entry.ref === ref)
  if (index < 0) return undefined

  const { doc } = state
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize

  return { index, pos, node: doc.child(index), rev: entries[index]!.rev }
}
