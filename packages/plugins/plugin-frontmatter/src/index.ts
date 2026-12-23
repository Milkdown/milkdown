import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  insertFrontmatterCommand,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from './command'
import { remarkFrontmatterFirstPlugin, remarkFrontmatterPlugin } from './remark'
import { frontmatterDoc, frontmatterSchema } from './schema'

export * from './command'
export * from './macro'
export * from './remark'
export * from './schema'

/// All plugins exported by this package. Use it after the commonmark
/// preset, because it changes the doc node of the preset:
///
/// ```typescript
/// Editor.make().use(commonmark).use(frontmatter).create()
/// ```
///
/// Before the preset, the creation of the editor fails.
export const frontmatter: MilkdownPlugin[] = [
  remarkFrontmatterPlugin,
  remarkFrontmatterFirstPlugin,
  frontmatterSchema,
  frontmatterDoc,
  setFrontmatterCommand,
  removeFrontmatterCommand,
  insertFrontmatterCommand,
].flat()
