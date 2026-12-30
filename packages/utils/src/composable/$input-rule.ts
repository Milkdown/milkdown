import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { InputRule } from '@milkdown/prose/inputrules'

import { SchemaReady, editorStateTimerCtx, inputRulesCtx } from '@milkdown/core'

import { PluginKind, setKind } from './kind'
import { addTimer } from './utils'

/// @internal
export type $InputRule = MilkdownPlugin

/// Create an input rule plugin. It takes a factory function which returns a
/// [prosemirror input rule](https://prosemirror.net/docs/ref/#inputrules.InputRule).
export function $inputRule(inputRule: (ctx: Ctx) => InputRule): $InputRule {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(SchemaReady)
    const ir = inputRule(ctx)
    ctx.update(inputRulesCtx, (irs) => [...irs, ir])

    return () => {
      ctx.update(inputRulesCtx, (irs) => irs.filter((x) => x !== ir))
    }
  }

  return setKind(plugin, PluginKind.InputRule)
}

/// The async version for `$inputRule`. You can use `await` in the factory when
/// creating the input rule.
///
/// Additional property:
/// - `timer`: The timer which will be resolved when the input rule is ready.
export function $inputRuleAsync(
  inputRule: (ctx: Ctx) => Promise<InputRule>,
  timerName?: string
) {
  const plugin = addTimer<$InputRule>(
    async (ctx) => {
      await ctx.wait(SchemaReady)
      const ir = await inputRule(ctx)
      ctx.update(inputRulesCtx, (irs) => [...irs, ir])
      return () => {
        ctx.update(inputRulesCtx, (irs) => irs.filter((x) => x !== ir))
      }
    },
    editorStateTimerCtx,
    timerName
  )

  return setKind(plugin, PluginKind.InputRule)
}
