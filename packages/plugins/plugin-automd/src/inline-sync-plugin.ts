import type { Ctx } from '@milkdown/ctx'

import { editorViewCtx } from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { withMeta } from './__internal__'
import { inlineSyncConfig } from './config'
import { getContextByState } from './context'
import { runReplacer } from './replacer'

/// This plugin syncs the inline mark. It creates and removes a mark from
/// the user input.
///
/// On each keystroke the serializer transforms the current line into a
/// markdown AST, which costs less than a full document pass. The parser
/// then renders that AST to the DOM, so the typed text displays
/// correctly.
export const inlineSyncPlugin = $prose((ctx: Ctx) => {
  let requestId: number | null = null
  const inlineSyncPluginKey = new PluginKey('MILKDOWN_INLINE_SYNC')

  return new Plugin<null>({
    key: inlineSyncPluginKey,
    state: {
      init: () => {
        return null
      },
      apply: (tr, _value, _oldState, newState) => {
        // A plugin view can dispatch while the view is made. The view is
        // not in the ctx then, and nobody types at that time.
        const viewSlice = ctx.use(editorViewCtx)
        if (!viewSlice.hasValue) return null
        const view = viewSlice.get()
        if (!view.hasFocus() || !view.editable) return null

        if (!tr.docChanged) return null

        const meta = tr.getMeta(inlineSyncPluginKey)
        if (meta) return null

        // This change supersedes the sync that an earlier one asked for.
        if (requestId) {
          cancelAnimationFrame(requestId)
          requestId = null
        }

        const context = getContextByState(ctx, newState)
        if (!context) return null

        const { prevNode, nextNode, text } = context

        const { shouldSyncNode } = ctx.get(inlineSyncConfig.key)

        if (!shouldSyncNode({ prevNode, nextNode, ctx, tr, text })) return null

        requestId = requestAnimationFrame(() => {
          requestId = null

          const { dispatch, state } = ctx.get(editorViewCtx)

          runReplacer(ctx, inlineSyncPluginKey, state, dispatch, prevNode.attrs)
        })

        return null
      },
    },
  })
})

withMeta(inlineSyncPlugin, {
  displayName: 'Prose<inlineSyncPlugin>',
  group: 'Prose',
})
