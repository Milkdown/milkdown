import type { MilkdownPlugin } from '@milkdown/ctx'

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

export {
  attributesToProps,
  mergeProps,
  parseMdxLiteral,
  propsToAttributes,
} from './attributes'
export * from './remark'
export * from './schema'
export * from './types'

/// All plugins exported by this package. Use it after the commonmark
/// preset:
///
/// ```typescript
/// Editor.make().use(commonmark).use(mdx).create()
/// ```
export const mdx: MilkdownPlugin[] = [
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
].flat()
