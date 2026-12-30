import type { MilkdownPlugin } from '@milkdown/ctx'

import { withMeta } from '../__internal__'
import { CommandManager, commandsCtx } from '../service'
import { CommandsReady, commandsTimerCtx, SchemaReady } from './timers'

/// The commands plugin.
/// This plugin will create a command manager.
///
/// This plugin waits for the schema plugin.
export const commands: MilkdownPlugin = (ctx) => {
  const cmd = new CommandManager()
  cmd.setCtx(ctx)
  ctx
    .inject(commandsCtx, cmd)
    .inject(commandsTimerCtx, [SchemaReady])
    .record(CommandsReady)
  return async () => {
    await ctx.waitTimers(commandsTimerCtx)

    ctx.done(CommandsReady)

    return () => {
      ctx.remove(commandsCtx).remove(commandsTimerCtx).clearTimer(CommandsReady)
    }
  }
}

withMeta(commands, {
  displayName: 'Commands',
})
