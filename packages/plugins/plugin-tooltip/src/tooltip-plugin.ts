import type { SliceType } from '@milkdown/ctx'
import type { PluginSpec } from '@milkdown/prose/state'
import type { $Ctx, $Prose } from '@milkdown/utils'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'

/// @internal
export type TooltipSpecId<Id extends string> = `${Id}_TOOLTIP_SPEC`

/// @internal
export type TooltipPlugin<Id extends string, State = any> = [
  $Ctx<PluginSpec<State>, TooltipSpecId<Id>>,
  $Prose,
] & {
  key: SliceType<PluginSpec<State>, TooltipSpecId<Id>>
  /// Get the key of the prosemirror plugin. All editors share this key.
  /// It is not in effect if the spec sets its own `key`.
  pluginKey: () => PluginKey
}

/// Create a tooltip plugin with a unique id.
export function tooltipFactory<Id extends string, State = any>(id: Id) {
  const tooltipSpec = $ctx<PluginSpec<State>, TooltipSpecId<Id>>(
    {},
    `${id}_TOOLTIP_SPEC`
  )
  const pluginKey = new PluginKey(`${id}_TOOLTIP`)
  const tooltipPlugin = $prose((ctx) => {
    const spec = ctx.get(tooltipSpec.key)
    return new Plugin({
      key: pluginKey,
      ...spec,
    })
  })
  const result = [tooltipSpec, tooltipPlugin] as TooltipPlugin<Id>
  result.key = tooltipSpec.key
  result.pluginKey = () => pluginKey
  tooltipSpec.meta = {
    ...tooltipSpec.meta,
    package: '@milkdown/plugin-tooltip',
    displayName: `Ctx<tooltipSpec>|${id}`,
    label: id,
  }
  tooltipPlugin.meta = {
    ...tooltipPlugin.meta,
    package: '@milkdown/plugin-tooltip',
    displayName: `Prose<tooltip>|${id}`,
    target: 'tooltip',
    label: id,
  }

  return result
}
