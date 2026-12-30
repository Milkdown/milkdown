import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'

import { withMeta } from '../__internal__'
import { ConfigReady } from './timers'

/// A config of the editor. See `Editor.config`.
export type Config = (ctx: Ctx) => void | Promise<void>

/// The config plugin.
/// This plugin will load all user configs.
export function config(configure: Config): MilkdownPlugin {
  const plugin: MilkdownPlugin = (ctx) => {
    ctx.record(ConfigReady)

    return async () => {
      await configure(ctx)
      ctx.done(ConfigReady)

      return () => {
        ctx.clearTimer(ConfigReady)
      }
    }
  }

  withMeta(plugin, {
    displayName: 'Config',
  })

  return plugin
}
