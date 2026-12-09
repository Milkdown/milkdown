import { $ctx } from '@milkdown/utils'

import type { MdxComponentSpec, MdxComponentsConfig } from './types'

import { withMeta } from './__internal__/with-meta'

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
export const mdxComponentsConfig = $ctx<
  MdxComponentsConfig,
  'mdxComponentsConfig'
>({ components: {} }, 'mdxComponentsConfig')

withMeta(mdxComponentsConfig, {
  displayName: 'Ctx<mdxComponentsConfig>',
  group: 'Mdx',
})

/// @internal
/// The spec of a component. A name such as `constructor` is not one.
export function componentSpecOf(
  config: MdxComponentsConfig,
  name: string | null
): MdxComponentSpec | undefined {
  if (name == null || !Object.hasOwn(config.components, name)) return undefined
  return config.components[name]
}
