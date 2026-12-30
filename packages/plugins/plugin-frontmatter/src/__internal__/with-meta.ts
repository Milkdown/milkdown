import type { Meta, MilkdownPlugin } from '@milkdown/ctx'

import { withMeta as addMeta } from '@milkdown/utils'

export function withMeta<T extends MilkdownPlugin>(
  plugin: T,
  meta: Partial<Meta>
): T {
  return addMeta(plugin, { package: '@milkdown/plugin-frontmatter', ...meta })
}
