import type {
  MdxComponentRender,
  MdxComponentSpec,
  MdxInvalidConfig,
} from '@milkdown/kit/plugin/mdx'

import {
  mdxComponentsConfig,
  mdxInvalidConfig,
  mdx as mdxPlugin,
} from '@milkdown/kit/plugin/mdx'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import { CrepeFeature } from '../index'

export type {
  MdxComponentRender,
  MdxComponentRenderContext,
  MdxComponentRendered,
  MdxComponentSpec,
  MdxInvalidError,
  MdxPropSpec,
  MdxPropValue,
} from '@milkdown/kit/plugin/mdx'

/// The options of the MDX feature.
export interface MdxFeatureConfig {
  /// The components that the editor knows, by name. They are added to
  /// `mdxComponentsConfig`. The slash menu lists them in this order.
  components?: Record<string, MdxComponentSpec>
  /// The view of a component that is not in `components`.
  fallback?: MdxComponentRender
  /// The message of a piece of text that is not valid MDX. It gets what
  /// the parser said. See `mdxInvalidConfig`.
  formatMessage?: MdxInvalidConfig['formatMessage']
}

/// Read and write MDX. It is off by default, because MDX is not
/// markdown: HTML is read as JSX, and `{` and `<` are syntax.
export const mdx: DefineFeature<MdxFeatureConfig> = (editor, config = {}) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Mdx))
    .config((ctx) => {
      const { components, fallback, formatMessage } = config
      if (components || fallback) {
        ctx.update(mdxComponentsConfig.key, (prev) => ({
          ...prev,
          components: { ...prev.components, ...components },
          ...(fallback ? { fallback } : null),
        }))
      }
      if (formatMessage) {
        ctx.update(mdxInvalidConfig.key, (prev) => ({
          ...prev,
          formatMessage,
        }))
      }
    })
    .use(mdxPlugin)
}
