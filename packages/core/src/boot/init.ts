import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  createRemark,
  createRemarkStringifyOptions,
} from '@milkdown/transformer'

import type { Editor } from '../editor'

import { withMeta } from '../__internal__'
import { remarkStringifyOptionsCtx } from '../config'
import {
  inputRulesCtx,
  markViewCtx,
  nodeViewCtx,
  prosePluginsCtx,
  remarkPluginsCtx,
} from '../registry'
import { editorCtx, remarkCtx } from '../service'
import { ConfigReady, InitReady, initTimerCtx } from './timers'

/// The init plugin. This plugin prepare slices that needed by other plugins.
/// And create a remark instance.
///
/// This plugin waits for the config plugin.
export function init(editor: Editor): MilkdownPlugin {
  const plugin: MilkdownPlugin = (ctx) => {
    ctx
      .inject(editorCtx, editor)
      .inject(prosePluginsCtx, [])
      .inject(remarkPluginsCtx, [])
      .inject(inputRulesCtx, [])
      .inject(nodeViewCtx, [])
      .inject(markViewCtx, [])
      .inject(remarkStringifyOptionsCtx, createRemarkStringifyOptions())
      .inject(remarkCtx, createRemark())
      .inject(initTimerCtx, [ConfigReady])
      .record(InitReady)

    return async () => {
      await ctx.waitTimers(initTimerCtx)
      const options = ctx.get(remarkStringifyOptionsCtx)
      // The remark plugins of the presets go in after this, in the schema
      // plugin.
      ctx.set(remarkCtx, createRemark(options))

      ctx.done(InitReady)

      return () => {
        ctx
          .remove(editorCtx)
          .remove(prosePluginsCtx)
          .remove(remarkPluginsCtx)
          .remove(inputRulesCtx)
          .remove(nodeViewCtx)
          .remove(markViewCtx)
          .remove(remarkStringifyOptionsCtx)
          .remove(remarkCtx)
          .remove(initTimerCtx)
          .clearTimer(InitReady)
      }
    }
  }
  withMeta(plugin, {
    displayName: 'Init',
  })

  return plugin
}
