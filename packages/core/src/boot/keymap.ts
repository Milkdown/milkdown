import type { MilkdownPlugin } from '@milkdown/ctx'

import { withMeta } from '../__internal__'
import { KeymapManager, keymapCtx } from '../service'
import { KeymapReady, keymapTimerCtx, SchemaReady } from './timers'

/// The keymap plugin.
/// This plugin will create a keymap manager.
///
/// This plugin waits for the schema plugin.
export const keymap: MilkdownPlugin = (ctx) => {
  const km = new KeymapManager()
  km.setCtx(ctx)
  ctx
    .inject(keymapCtx, km)
    .inject(keymapTimerCtx, [SchemaReady])
    .record(KeymapReady)

  return async () => {
    await ctx.waitTimers(keymapTimerCtx)

    ctx.done(KeymapReady)

    return () => {
      ctx.remove(keymapCtx).remove(keymapTimerCtx).clearTimer(KeymapReady)
    }
  }
}

withMeta(keymap, {
  displayName: 'Keymap',
})
