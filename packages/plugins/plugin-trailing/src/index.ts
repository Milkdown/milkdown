import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { isSyncedChain } from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'

/// Options for trailing config.
export interface TrailingConfigOptions {
  /// A function that returns a boolean value. On `true` the plugin
  /// appends a node at the end of the document. It returns `false` by
  /// default when the last node is a heading or a paragraph.
  shouldAppend: (lastNode: Node | null, state: EditorState) => boolean
  /// A function that returns a node.
  /// By default, it returns a paragraph node.
  getNode: (state: EditorState) => Node
}

/// A slice that holds the trailing config. Use
/// [TrailingConfigOptions](#TrailingConfigOptions) to customize the
/// plugin.
export const trailingConfig = $ctx<TrailingConfigOptions, 'trailingConfig'>(
  {
    shouldAppend: (lastNode) => {
      if (!lastNode) return false

      if (['heading', 'paragraph'].includes(lastNode.type.name)) return false

      return true
    },
    getNode: (state) => state.schema.nodes.paragraph!.create(),
  },
  'trailingConfig'
)

trailingConfig.meta = {
  ...trailingConfig.meta,
  package: '@milkdown/plugin-trailing',
  displayName: 'Ctx<trailingConfig>',
}

interface TrailingState {
  /// Whether the document needs a node at its end.
  append: boolean
  /// Whether the last change of the document came from a shared document.
  synced: boolean
}

/// The prosemirror plugin for trailing.
///
/// It does not act on a remote change, or on an undo of a collaboration
/// binding: else each peer adds a node. When the document needs a node
/// after such a change, the next local change of the document adds it. This
/// is also so for the content that a connect puts in the editor, such as a
/// template. Two peers that change such a document at the same time can
/// both add a node.
export const trailingPlugin = $prose((ctx) => {
  const trailingPluginKey = new PluginKey<TrailingState>('MILKDOWN_TRAILING')
  const { shouldAppend, getNode } = ctx.get(trailingConfig.key)
  const plugin = new Plugin<TrailingState>({
    key: trailingPluginKey,
    state: {
      init: (_, state) => {
        const lastNode = state.tr.doc.lastChild

        return { append: shouldAppend(lastNode, state), synced: false }
      },
      apply: (tr, value, _, state) => {
        if (!tr.docChanged) return value

        const lastNode = tr.doc.lastChild

        return {
          append: shouldAppend(lastNode, state),
          synced: isSyncedChain(tr),
        }
      },
    },
    appendTransaction: (_, __, state) => {
      const { doc, tr } = state
      const nodeType = getNode?.(state)
      const { append, synced } = plugin.getState(state)!
      const endPosition = doc.content.size

      if (!append || synced || !nodeType) return

      return tr.insert(endPosition, nodeType)
    },
  })

  return plugin
})

trailingPlugin.meta = {
  ...trailingPlugin.meta,
  package: '@milkdown/plugin-trailing',
  displayName: 'Prose<trailing>',
  target: 'trailing',
}

/// All plugins exported by this package.
export const trailing: MilkdownPlugin[] = [trailingConfig, trailingPlugin]
