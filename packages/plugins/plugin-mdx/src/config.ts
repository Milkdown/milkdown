import type { Ctx } from '@milkdown/ctx'
import type { $Ctx } from '@milkdown/utils'

import { createSlice } from '@milkdown/ctx'

import type {
  MdxComponentSpec,
  MdxComponentsConfig,
  MdxInvalidConfig,
  MdxInvalidError,
} from './types'

import { withMeta } from './__internal__/with-meta'

const slice = createSlice<MdxComponentsConfig, 'mdxComponentsConfig'>(
  { components: {} },
  'mdxComponentsConfig'
)

/// The components that the editor knows, by name. Each editor has its own.
///
/// The editor looks a component up by the name of its tag. It does not
/// read the `import` statements of the document: a component that the
/// document imports and that is not here gets the fallback view, and a
/// component that is here needs no `import` to be shown.
///
/// ```typescript
/// const Callout: MdxComponentSpec = {
///   content: 'block',
///   props: { type: { type: 'string' } },
/// }
///
/// editor.config((ctx) => {
///   ctx.update(mdxComponentsConfig.key, (prev) => ({
///     ...prev,
///     components: { ...prev.components, Callout },
///   }))
/// })
/// ```
export const mdxComponentsConfig: $Ctx<
  MdxComponentsConfig,
  'mdxComponentsConfig'
> = Object.assign(
  (ctx: Ctx) => {
    // A value of its own for each editor, so a change to the value of
    // one editor does not reach another.
    ctx.inject(slice, { components: {} })
    return () => () => {
      ctx.remove(slice)
    }
  },
  { key: slice }
)

withMeta(mdxComponentsConfig, {
  displayName: 'Ctx<mdxComponentsConfig>',
  kind: 'Ctx',
  target: 'mdxComponentsConfig',
  group: 'Mdx',
})

const defaultFormatMessage = ({ reason }: MdxInvalidError) => reason

const defaultInvalidConfig = (): MdxInvalidConfig => ({
  formatMessage: defaultFormatMessage,
  upgradeWhileTyping: true,
})

const invalidSlice = createSlice<MdxInvalidConfig, 'mdxInvalidConfig'>(
  defaultInvalidConfig(),
  'mdxInvalidConfig'
)

/// The options for the `mdx_invalid` node. Each editor has its own.
///
/// The parser of MDX gives its messages in English. With `formatMessage`
/// the message of a node can be in another language, or say less. It
/// gets the message of the parser as `reason`, and `ruleId` and `source`
/// to tell errors apart when the parser gives them.
///
/// ```typescript
/// const messages: Record<string, string> = {
///   'unexpected-eof': 'The tag or the expression is not closed.',
/// }
///
/// editor.config((ctx) => {
///   ctx.update(mdxInvalidConfig.key, (prev) => ({
///     ...prev,
///     formatMessage: ({ reason, ruleId }) =>
///       (ruleId && messages[ruleId]) || reason,
///   }))
/// })
/// ```
///
/// The message is made when the text is parsed. A node keeps the message
/// it has when the option changes later. When `formatMessage` throws, the
/// node gets the message of the parser.
///
/// `formatMessage` runs while the document is parsed. It must not call
/// the parser of the same editor.
///
/// `upgradeWhileTyping` tells `mdxInvalidUpgradePlugin` whether to
/// replace a node while it is typed in. Turn it off when the replacement
/// would get in the way of the editing, for example when a node view
/// edits the text in an editor of its own:
///
/// ```typescript
/// editor.config((ctx) => {
///   ctx.update(mdxInvalidConfig.key, (prev) => ({
///     ...prev,
///     upgradeWhileTyping: false,
///   }))
/// })
/// ```
export const mdxInvalidConfig: $Ctx<MdxInvalidConfig, 'mdxInvalidConfig'> =
  Object.assign(
    (ctx: Ctx) => {
      ctx.inject(invalidSlice, defaultInvalidConfig())
      return () => () => {
        ctx.remove(invalidSlice)
      }
    },
    { key: invalidSlice }
  )

withMeta(mdxInvalidConfig, {
  displayName: 'Ctx<mdxInvalidConfig>',
  kind: 'Ctx',
  target: 'mdxInvalidConfig',
  group: 'Mdx',
})

/// @internal
/// Whether `mdxInvalidUpgradePlugin` replaces a node while it is typed
/// in. The plugin can be used without the config.
export function upgradesWhileTyping(ctx: Ctx): boolean {
  if (!ctx.isInjected(invalidSlice)) return true
  return ctx.get(invalidSlice).upgradeWhileTyping !== false
}

/// @internal
/// The message of an `mdx_invalid` node, from what the parser said.
export function invalidMessageOf(ctx: Ctx, error: MdxInvalidError): string {
  // The schema can be used without the config.
  if (!ctx.isInjected(invalidSlice)) return error.reason
  try {
    const message = ctx.get(invalidSlice).formatMessage(error)
    return typeof message === 'string' ? message : error.reason
  } catch (cause) {
    // The message is made while the document is parsed. An error here
    // would stop the parser in the middle of the document.
    console.error('[Milkdown]: `formatMessage` failed.', cause)
    return error.reason
  }
}

/// @internal
/// The spec of a component. A name such as `constructor` is not one.
export function componentSpecOf(
  config: MdxComponentsConfig,
  name: string | null
): MdxComponentSpec | undefined {
  if (name == null || !Object.hasOwn(config.components, name)) return undefined
  return config.components[name]
}
