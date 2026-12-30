import type { Meta, MilkdownPlugin } from '@milkdown/kit/ctx'

import { withMeta as addMeta } from '@milkdown/kit/utils'

/// Give a plugin of crepe its metadata, so the inspector of the editor can
/// tell it.
export function withMeta<T extends MilkdownPlugin>(
  plugin: T,
  meta: Partial<Meta>
): T {
  return addMeta(plugin, { package: '@milkdown/crepe', ...meta })
}
