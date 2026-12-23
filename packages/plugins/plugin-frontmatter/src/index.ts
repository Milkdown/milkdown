import type { MilkdownPlugin } from '@milkdown/ctx'

import { frontmatterBoundaryPlugin } from './boundary'
import {
  insertFrontmatterCommand,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from './command'
import { frontmatterInputRule } from './input-rule'
import { frontmatterKeymap } from './keymap'
import { frontmatterPastePlugin } from './paste'
import { remarkFrontmatterFirstPlugin, remarkFrontmatterPlugin } from './remark'
import { frontmatterDoc, frontmatterSchema } from './schema'
import { frontmatterSelectionPlugin } from './selection'
import { frontmatterTypeGuardPlugin } from './type-guard'

export * from './boundary'
export * from './command'
export * from './input-rule'
export * from './issues'
export * from './keymap'
export * from './macro'
export * from './paste'
export * from './remark'
export * from './schema'
export * from './selection'
export * from './type-guard'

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
  frontmatterInputRule,
  frontmatterKeymap,
  frontmatterPastePlugin,
  frontmatterBoundaryPlugin,
  frontmatterSelectionPlugin,
  frontmatterTypeGuardPlugin,
].flat()
