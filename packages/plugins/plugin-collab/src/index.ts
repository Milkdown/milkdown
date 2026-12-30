import type { KeymapItem } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  editorHistoryCtx,
  EditorViewReady,
  KeymapReady,
  keymapCtx,
} from '@milkdown/core'
import { createSlice, createTimer } from '@milkdown/ctx'
import { yUndoPluginKey } from 'y-prosemirror'

import { CollabService } from './collab-service'

/// A slice that contains the collab service.
export const collabServiceCtx = createSlice(
  new CollabService(),
  'collabServiceCtx'
)

/// The timer that indicates the collab plugin is ready.
export const CollabReady = createTimer('CollabReady')

// Fall back to the active history after host shortcuts, for example undoInputRule.
function historyShortcut(key: string, name: 'undo' | 'redo'): KeymapItem {
  return {
    key,
    priority: 0,
    onRun: (ctx) => (state, dispatch, view) =>
      yUndoPluginKey.getState(state)
        ? (ctx.get(editorHistoryCtx)?.[name](state, dispatch, view) ?? false)
        : false,
  }
}

/// The collab plugin.
export const collab: MilkdownPlugin = (ctx) => {
  const collabService = new CollabService()
  ctx.inject(collabServiceCtx, collabService).record(CollabReady)
  return async () => {
    await ctx.wait(KeymapReady)
    const removeKeymap = ctx.get(keymapCtx).addObjectKeymap({
      UndoCollab: historyShortcut('Mod-z', 'undo'),
      RedoCollab: historyShortcut('Mod-y', 'redo'),
      RedoCollabShift: historyShortcut('Mod-Shift-z', 'redo'),
    })
    await ctx.wait(EditorViewReady)
    collabService.bindCtx(ctx)
    ctx.done(CollabReady)
    return () => {
      removeKeymap()
      ctx.remove(collabServiceCtx).clearTimer(CollabReady)
    }
  }
}
collab.meta = {
  ...collab.meta,
  package: '@milkdown/plugin-collab',
  displayName: 'Collab',
}

export { readPeerPosition } from './awareness-guard'
export * from './collab-service'
export { docToMarkdown, markdownToFragment } from './shared-doc'
