import type { MilkdownPlugin } from '@milkdown/ctx'

import { commandsCtx, editorHistoryCtx } from '@milkdown/core'
import { history as prosemirrorHistory } from '@milkdown/prose/history'
import { $command, $ctx, $prose, $useKeymap } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'
import { createProseHistory } from './prose-history'

/// Undo the last change. It uses the history in `editorHistoryCtx`. This is
/// [prosemirror-history](https://prosemirror.net/docs/ref/#history), unless
/// another plugin took its place.
export const undoCommand = $command(
  'Undo',
  (ctx) => () => (state, dispatch, view) =>
    ctx.get(editorHistoryCtx)?.undo(state, dispatch, view) ?? false
)

withMeta(undoCommand, {
  displayName: 'Command<undo>',
})

/// Redo the last undone change. It uses the history in `editorHistoryCtx`.
/// This is
/// [prosemirror-history](https://prosemirror.net/docs/ref/#history), unless
/// another plugin took its place.
export const redoCommand = $command(
  'Redo',
  (ctx) => () => (state, dispatch, view) =>
    ctx.get(editorHistoryCtx)?.redo(state, dispatch, view) ?? false
)

withMeta(redoCommand, {
  displayName: 'Command<redo>',
})

/// The
/// [config](https://prosemirror.net/docs/ref/#history.history%5Econfig)
/// of the prosemirror history plugin.
export const historyProviderConfig = $ctx<
  { depth?: number; newGroupDelay?: number },
  'historyProviderConfig'
>({}, 'historyProviderConfig')

withMeta(historyProviderConfig, {
  displayName: 'Ctx<historyProviderConfig>',
})

/// The milkdown wrapper of the
/// [history API](https://prosemirror.net/docs/ref/#history.history) in
/// [prosemirror-history](https://prosemirror.net/docs/ref/#history). It also
/// sets `editorHistoryCtx`.
export const historyProviderPlugin = $prose((ctx) => {
  const plugin = prosemirrorHistory(ctx.get(historyProviderConfig.key))
  ctx.set(editorHistoryCtx, createProseHistory(plugin))
  return plugin
})

withMeta(historyProviderPlugin, {
  displayName: 'Ctx<historyProviderPlugin>',
  target: 'historyProvider',
})

/// The keymap of the history plugin. It binds `mod-z` to undo, and
/// `mod-y` and `shift-mod-z` to redo.
export const historyKeymap = $useKeymap('historyKeymap', {
  Undo: {
    shortcuts: 'Mod-z',
    command: (ctx) => {
      const commands = ctx.get(commandsCtx)
      return () => commands.call(undoCommand.key)
    },
  },
  Redo: {
    shortcuts: ['Mod-y', 'Shift-Mod-z'],
    command: (ctx) => {
      const commands = ctx.get(commandsCtx)
      return () => commands.call(redoCommand.key)
    },
  },
})

withMeta(historyKeymap.ctx, {
  displayName: 'KeymapCtx<history>',
})
withMeta(historyKeymap.shortcuts, {
  displayName: 'Keymap<history>',
})

/// The milkdown history plugin.
export const history: MilkdownPlugin[] = [
  historyProviderConfig,
  historyProviderPlugin,
  historyKeymap,
  undoCommand,
  redoCommand,
].flat()
