import type { Meta, MilkdownPlugin } from '@milkdown/kit/ctx'

/// Give a plugin of crepe its metadata, so the inspector of the editor can
/// tell it.
export function withMeta<T extends MilkdownPlugin>(
  plugin: T,
  meta: Partial<Meta> & Pick<Meta, 'displayName'>
): T {
  Object.assign(plugin, {
    // A plugin from a composable already has its kind and its target.
    meta: {
      ...plugin.meta,
      package: '@milkdown/crepe',
      ...meta,
    },
  })

  return plugin
}
