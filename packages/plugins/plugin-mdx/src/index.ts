import type { MilkdownPlugin } from '@milkdown/ctx'

import { insertMdxJsxCommand, updateMdxJsxAttributesCommand } from './command'
import { mdxComponentsConfig } from './config'
import {
  mdxBlockContainer,
  remarkMdxEmptyLinePlugin,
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
import { mdxJsxFlowView, mdxJsxTextView } from './view'

export {
  attributesToProps,
  mergeProps,
  parseMdxLiteral,
  propsToAttributes,
} from './attributes'
export * from './command'
export { mdxComponentsConfig } from './config'
export * from './remark'
export * from './schema'
export * from './types'
export * from './view'

/// All plugins exported by this package. Use it after the commonmark
/// preset:
///
/// ```typescript
/// Editor.make().use(commonmark).use(mdx).create()
/// ```
export const mdx: MilkdownPlugin[] = [
  mdxComponentsConfig,
  remarkMdxPlugin,
  remarkMdxRecoverPlugin,
  remarkMdxEmptyLinePlugin,
  mdxBlockContainer,
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxTextExpressionSchema,
  mdxJsxFlowSchema,
  mdxJsxTextSchema,
  mdxInvalidSchema,
  mdxJsxFlowView,
  mdxJsxTextView,
  insertMdxJsxCommand,
  updateMdxJsxAttributesCommand,
].flat()
