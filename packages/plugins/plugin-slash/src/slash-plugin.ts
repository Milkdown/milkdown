import type { SliceType } from '@milkdown/ctx'
import type { PluginSpec } from '@milkdown/prose/state'
import type { $Ctx, $Prose } from '@milkdown/utils'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $ctx, $prose } from '@milkdown/utils'

/// @internal
export type SlashPluginSpecId<Id extends string> = `${Id}_SLASH_SPEC`

/// @internal
export type SlashPlugin<Id extends string, State = any> = [
  $Ctx<PluginSpec<State>, SlashPluginSpecId<Id>>,
  $Prose,
] & {
  key: SliceType<PluginSpec<State>, SlashPluginSpecId<Id>>
  /// Get the key of the prosemirror plugin. All editors share this key.
  /// It is not in effect if the spec sets its own `key`.
  pluginKey: () => PluginKey
}

/// Create a slash plugin with a unique id.
export function slashFactory<Id extends string, State = any>(id: Id) {
  const slashSpec = $ctx<PluginSpec<State>, SlashPluginSpecId<Id>>(
    {},
    `${id}_SLASH_SPEC`
  )
  const pluginKey = new PluginKey(`${id}_SLASH`)
  const slashPlugin = $prose((ctx) => {
    const spec = ctx.get(slashSpec.key)
    return new Plugin({
      key: pluginKey,
      ...spec,
    })
  })
  const result = [slashSpec, slashPlugin] as SlashPlugin<Id>
  result.key = slashSpec.key
  result.pluginKey = () => pluginKey
  slashSpec.meta = {
    ...slashSpec.meta,
    package: '@milkdown/plugin-slash',
    displayName: `Ctx<slashSpec>|${id}`,
    label: id,
  }
  slashPlugin.meta = {
    ...slashPlugin.meta,
    package: '@milkdown/plugin-slash',
    displayName: `Prose<slash>|${id}`,
    target: 'slash',
    label: id,
  }

  return result
}
