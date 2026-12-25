import type { Node } from '@milkdown/prose/model'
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

/// The name of the property of the plugin spec that holds the function
/// that gives a new ref. See `getRefAllocator`.
const allocateProp = 'allocateBlockRef'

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
    [allocateProp]: allocate,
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

/// Get the function that gives a new ref from the counter of the block
/// reference plugin of `state`. The working document of a session in
/// the review mode uses it, so that an editor never gives the same ref
/// to two blocks. Returns `undefined` when `state` does not have the
/// plugin.
export function getRefAllocator(
  state: EditorState
): (() => string) | undefined {
  return blockRefKey.get(state)?.spec[allocateProp] as
    | (() => string)
    | undefined
}

/// The options of `createWorkingRefPlugin`.
export interface WorkingRefOptions {
  /// The entries of the blocks of the first document.
  readonly entries: readonly BlockRefEntry[]
  /// Gives a new ref. Use the counter of the editor.
  readonly allocate: () => string
  /// The signature of a block. See `AlignBlockRefsOptions.signature`.
  readonly signature: (node: Node) => string
  /// Gives a new rev for a block that a transaction changed. It must
  /// never give a rev that a block of the editor can have.
  readonly pendingRev: () => number
}

/// Make the plugin that keeps the block references of a working
/// document of a session. It uses the same key as the plugin of the
/// editor, so `getBlockRefs` reads it. It starts with `entries`. After a
/// change of the document, it aligns the refs as the plugin of the
/// editor does. Each block that does not keep its entry gets a rev from
/// `pendingRev`, so that a read record of the agent for a pending block
/// never matches a block of the editor.
export function createWorkingRefPlugin(
  options: WorkingRefOptions
): Plugin<BlockRefState> {
  const { entries, allocate, signature, pendingRev } = options
  return new Plugin<BlockRefState>({
    key: blockRefKey,
    state: {
      init: () => entries,
      apply: (tr, value, oldState, newState) => {
        if (!tr.docChanged) return value
        const old = new Set(value)
        return alignBlockRefs(
          oldState.doc.children,
          value,
          newState.doc.children,
          { allocate, signature }
        ).map((entry) =>
          old.has(entry) ? entry : { ref: entry.ref, rev: pendingRev() }
        )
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
