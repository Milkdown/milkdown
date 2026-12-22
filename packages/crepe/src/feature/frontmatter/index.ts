import {
  frontmatter as frontmatterPlugin,
  remarkFrontmatterPlugin,
} from '@milkdown/kit/plugin/frontmatter'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig, useCrepeLocale } from '../../core/slice'
import { CrepeFeature } from '../index'
import { frontmatterCodeEditor } from './code-editor'

export { frontmatterCodeEditor } from './code-editor'
export { FrontmatterCodeView, type FrontmatterCodeViewOptions } from './view'

/// The options of the frontmatter feature.
export interface FrontmatterFeatureConfig {
  /// The formats that the editor reads. The default is `['yaml']`. The
  /// first one is the format of a new frontmatter.
  formats?: Array<'yaml' | 'toml'>
  /// The label above the editor of the frontmatter. The default is the
  /// `block.frontmatter` text of the locale.
  label?: string
}

/// Read and write the frontmatter of a document: the YAML, or the TOML,
/// between the fences at its start. It uses the plugin of
/// `@milkdown/kit/plugin/frontmatter`. The frontmatter is edited in
/// CodeMirror when the CodeMirror feature is enabled too, and is a text
/// block when it is not.
export const frontmatter: DefineFeature<FrontmatterFeatureConfig> = (
  editor,
  config = {}
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Frontmatter))
    .config((ctx) => {
      if (config.formats)
        ctx.set(remarkFrontmatterPlugin.options.key, [...config.formats])
    })
    .use(frontmatterPlugin)
    .use(
      frontmatterCodeEditor(
        (ctx) => config.label ?? useCrepeLocale(ctx)['block.frontmatter']
      )
    )
}
