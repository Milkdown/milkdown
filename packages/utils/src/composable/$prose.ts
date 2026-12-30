import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type { Plugin } from '@milkdown/prose/state'

import {
  SchemaReady,
  editorStateTimerCtx,
  prosePluginsCtx,
} from '@milkdown/core'

import { PluginKind, setKind } from './kind'
import { addTimer } from './utils'

/// @internal
export type $Prose = MilkdownPlugin

/// Create a milkdown wrapper for
/// [prosemirror plugin](https://prosemirror.net/docs/ref/#state.Plugin). It
/// takes a factory function which returns a
/// [prosemirror plugin](https://prosemirror.net/docs/ref/#state.Plugin).
///
/// To read the state of the plugin, create a `PluginKey` in your module and
/// give it to the plugin.
///
/// ```ts
/// const key = new PluginKey('MY_PLUGIN')
/// const myPlugin = $prose(() => new Plugin({ key /* , ... */ }))
///
/// key.getState(view.state)
/// ```
export function $prose(prose: (ctx: Ctx) => Plugin): $Prose {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(SchemaReady)
    const prosePlugin = prose(ctx)
    ctx.update(prosePluginsCtx, (ps) => [...ps, prosePlugin])

    return () => {
      ctx.update(prosePluginsCtx, (ps) => ps.filter((x) => x !== prosePlugin))
    }
  }

  return setKind(plugin, PluginKind.Prose)
}

/// The async version for `$prose`. You can use `await` in the factory when
/// creating the plugin.
///
/// Additional property:
/// - `timer`: The timer which will be resolved when the plugin is ready.
export function $proseAsync(
  prose: (ctx: Ctx) => Promise<Plugin>,
  timerName?: string
) {
  const plugin = addTimer<$Prose>(
    async (ctx) => {
      await ctx.wait(SchemaReady)
      const prosePlugin = await prose(ctx)
      ctx.update(prosePluginsCtx, (ps) => [...ps, prosePlugin])

      return () => {
        ctx.update(prosePluginsCtx, (ps) => ps.filter((x) => x !== prosePlugin))
      }
    },
    editorStateTimerCtx,
    timerName
  )

  return setKind(plugin, PluginKind.Prose)
}
