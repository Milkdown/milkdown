import type { Options } from 'remark-frontmatter'

import { toMatters } from 'micromark-extension-frontmatter'

/// The mdast types of the matters that `options` give, such as `yaml`
/// and `toml`. `remark-frontmatter` reads its options with the same
/// function.
export function matterTypesOf(options: Options): Set<string> {
  return new Set(toMatters(options).map((matter) => matter.type))
}
