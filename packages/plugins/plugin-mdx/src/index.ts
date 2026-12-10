import type { MilkdownPlugin } from '@milkdown/ctx'

import { remarkMdxPlugin } from './remark'
import {
  mdxEsmSchema,
  mdxFlowExpressionSchema,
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
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxTextExpressionSchema,
  mdxJsxFlowSchema,
  mdxJsxTextSchema,
].flat()
