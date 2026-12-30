import type { MilkdownPlugin } from '@milkdown/ctx'

import { withMeta } from '../__internal__'
import { pasteRulesCtx } from '../registry'
import { PasteRulesReady, pasteRulesTimerCtx, SchemaReady } from './timers'

/// The paste rule plugin.
/// This plugin will collect the paste rules to the editor view.
///
/// This plugin waits for the schema plugin.
export const pasteRule: MilkdownPlugin = (ctx) => {
  ctx
    .inject(pasteRulesCtx, [])
    .inject(pasteRulesTimerCtx, [SchemaReady])
    .record(PasteRulesReady)

  return async () => {
    await ctx.waitTimers(pasteRulesTimerCtx)

    ctx.done(PasteRulesReady)

    return () => {
      ctx
        .remove(pasteRulesCtx)
        .remove(pasteRulesTimerCtx)
        .clearTimer(PasteRulesReady)
    }
  }
}

withMeta(pasteRule, {
  displayName: 'PasteRule',
})
