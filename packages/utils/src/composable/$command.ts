import type { Cmd, CmdKey } from '@milkdown/core'
import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'

import {
  CommandsReady,
  SchemaReady,
  commandsCtx,
  commandsTimerCtx,
  createCmdKey,
} from '@milkdown/core'
import { callCommandBeforeEditorView } from '@milkdown/exception'

import { addTimer } from './utils'

/// @internal
export type $Command<T> = MilkdownPlugin & {
  /// @deprecated Use `callCommand(command.key, payload)` from
  /// `@milkdown/utils`. `run` cannot select an editor when more than one
  /// editor uses this plugin. It will be removed in the next major version.
  /// See https://github.com/Milkdown/milkdown/issues/2694.
  run: (payload?: T) => boolean
  key: CmdKey<T>
}

/// Create a command plugin. The command will be registered in the `commandsCtx`
/// and can be called by other parts of the editor. It takes a key and a factory
/// function. The factory function will be called when the plugin is created.
/// The factory should return a function that will be called when the command is
/// executed. The function should receive at **most one parameter**, which is
/// the payload of the command. And the payload should always be **optional**.
///
/// ```ts
/// import { setBlockType } from '@milkdown/prose/commands'
///
/// const commandPlugin = $command('SetAsHeading', (ctx) => {
///   return (level = 1) => setBlockType(headingSchema.type(), { level });
/// });
/// ```
///
/// Additional property:
/// - `key`: The key of the command.
/// - `run`: Deprecated. The function to run the command. If more than one
///   editor uses this plugin, it runs the command in the editor that loaded
///   last. Use `callCommand` to run the command in a specified editor.
///
/// You can use `callCommand` in `editor.action` to call the command.
///
/// ```ts
/// import { callCommand } from '@milkdown/utils';
/// const editor = Editor.make()
///   .use(/* some plugins */)
///   .use(commandPlugin)
///   .create()
///
/// editor.action(callCommand(commandPlugin.key, 3));
/// ```
export function $command<T, K extends string>(
  key: K,
  cmd: (ctx: Ctx) => Cmd<T>
): $Command<T> {
  const cmdKey = createCmdKey<T>(key)
  const ctxs = new Set<Ctx>()

  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(CommandsReady)
    const command = cmd(ctx)
    ctx.get(commandsCtx).create(cmdKey, command)
    addLast(ctxs, ctx)

    return () => {
      ctxs.delete(ctx)
      ctx.get(commandsCtx).remove(cmdKey)
    }
  }

  return Object.assign(plugin, {
    key: cmdKey,
    run: createRun(key, ctxs),
  })
}

/// The async version for `$command`. You can use `await` in the factory when
/// creating the command.
/// ```ts
/// const commandPlugin = $commandASync('LoadRemoteDoc', (ctx) => {
///   return async (url = 'my-remote-api') => {
///     const doc = await LoadRemoteDoc(url);
///     return addDoc(doc);
///   }
/// });
/// ```
///
/// Additional property:
/// - `key`: The key of the command.
/// - `run`: The function to run the command. It has the same behavior as
///   `run` of `$command`.
/// - `timer`: The timer which will be resolved when the command is ready.
export function $commandAsync<T, K extends string>(
  key: K,
  cmd: (ctx: Ctx) => Promise<Cmd<T>>,
  timerName?: string
) {
  const cmdKey = createCmdKey<T>(key)
  const ctxs = new Set<Ctx>()
  const plugin = addTimer<$Command<T>>(
    async (ctx) => {
      // The timer of this plugin is in `commandsTimerCtx`, so `CommandsReady`
      // waits for it. Wait for the schema like the commands plugin does.
      await ctx.wait(SchemaReady)
      const command = await cmd(ctx)
      ctx.get(commandsCtx).create(cmdKey, command)
      addLast(ctxs, ctx)
      return () => {
        ctxs.delete(ctx)
        ctx.get(commandsCtx).remove(cmdKey)
      }
    },
    commandsTimerCtx,
    timerName
  )
  plugin.key = cmdKey
  plugin.run = createRun(key, ctxs)
  return plugin
}

/// @internal
/// Put the ctx at the end of the set, also when the set already contains it.
/// The last ctx in the set is the ctx of the editor that loaded last.
function addLast(ctxs: Set<Ctx>, ctx: Ctx) {
  removeDestroyed(ctxs)
  ctxs.delete(ctx)
  ctxs.add(ctx)
}

/// @internal
/// Remove each ctx of a destroyed editor. The cleanup of the plugin removes
/// its ctx, but an editor can lose that cleanup. A destroyed editor does not
/// have the commands slice.
function removeDestroyed(ctxs: Set<Ctx>) {
  ctxs.forEach((ctx) => {
    if (!ctx.isInjected(commandsCtx)) ctxs.delete(ctx)
  })
}

/// @internal
/// The plugin object is shared by all editors that use it, so `run` cannot
/// keep the ctx of one editor. It runs the command in the live editor that
/// loaded last.
function createRun<T>(key: string, ctxs: Set<Ctx>) {
  return (payload?: T): boolean => {
    removeDestroyed(ctxs)
    const ctx = [...ctxs].at(-1)
    if (!ctx) throw callCommandBeforeEditorView()
    return ctx.get(commandsCtx).call(key, payload)
  }
}
