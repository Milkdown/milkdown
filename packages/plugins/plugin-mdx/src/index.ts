import type { MilkdownPlugin } from '@milkdown/ctx'

import { mdxCaretPlugin } from './caret'
import { insertMdxJsxCommand, updateMdxJsxAttributesCommand } from './command'
import { mdxComponentsConfig, mdxInvalidConfig } from './config'
import { insertMdxJsxInputRule } from './input-rule'
import {
  mdxBlockContainer,
  remarkMdxEmptyLinePlugin,
  remarkMdxExpressionIndentPlugin,
  remarkMdxPlugin,
  remarkMdxRecoverPlugin,
} from './remark'
import {
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxInvalidSchema,
  mdxJsxFlowSchema,
  mdxJsxTextSchema,
  mdxTextExpressionSchema,
} from './schema'
import { mdxSelectPlugin } from './select'
import { mdxInvalidUpgradePlugin } from './upgrade'
import { mdxJsxFlowView, mdxJsxTextView } from './view'

export {
  attributesToProps,
  mergeProps,
  parseMdxLiteral,
  propsToAttributes,
} from './attributes'
export * from './caret'
export * from './command'
export { mdxComponentsConfig, mdxInvalidConfig } from './config'
export * from './input-rule'
export * from './remark'
export * from './schema'
export * from './select'
export * from './types'
export * from './upgrade'
export * from './view'

/// All plugins exported by this package. Use it after the commonmark
/// preset:
///
/// ```typescript
/// Editor.make().use(commonmark).use(mdx).create()
/// ```
export const mdx: MilkdownPlugin[] = [
  mdxComponentsConfig,
  mdxInvalidConfig,
  remarkMdxPlugin,
  remarkMdxRecoverPlugin,
  remarkMdxEmptyLinePlugin,
  remarkMdxExpressionIndentPlugin,
  mdxBlockContainer,
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxTextExpressionSchema,
  mdxJsxFlowSchema,
  mdxJsxTextSchema,
  mdxInvalidSchema,
  mdxInvalidUpgradePlugin,
  mdxJsxFlowView,
  mdxJsxTextView,
  mdxCaretPlugin,
  mdxSelectPlugin,
  insertMdxJsxCommand,
  updateMdxJsxAttributesCommand,
  insertMdxJsxInputRule,
].flat()
