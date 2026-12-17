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

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'
import type { MdxCodeEditorConfig } from './code-editor'
import type { MdxExpressionTooltipConfig } from './expression-tooltip'
import type { MdxPropsPanelConfig } from './props-panel'

import { crepeFeatureConfig, useCrepeLocale } from '../../core/slice'
import { confirmIcon, editIcon } from '../../icons'
import { CrepeFeature } from '../index'
import { mdxCodeEditor } from './code-editor'
import { mdxExpressionTooltip } from './expression-tooltip'
import { mdxPropsPanel } from './props-panel'

export type {
  MdxComponentRender,
  MdxComponentRenderContext,
  MdxComponentRendered,
  MdxComponentSpec,
  MdxInvalidError,
  MdxPropSpec,
  MdxPropValue,
} from '@milkdown/kit/plugin/mdx'
export type { MdxCodeEditorConfig } from './code-editor'
export type { MdxExpressionTooltipConfig } from './expression-tooltip'
export type { MdxPropsPanelConfig } from './props-panel'
export { isValidMdxExpression, type MdxExpressionPlace } from './expression'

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
  /// The icon and the texts of the panel that edits the props of an
  /// element.
  propsPanel?: Partial<MdxPropsPanelConfig>
  /// The texts of the code editors of `import` and `export` statements,
  /// expressions and invalid MDX. The editors are used only when the
  /// CodeMirror feature is enabled too.
  codeEditor?: Partial<MdxCodeEditorConfig>
  /// The icon and the texts of the tooltip that edits an expression in a
  /// line of text, such as `{1 + 1}`.
  expressionTooltip?: Partial<MdxExpressionTooltipConfig>
}

/// The options that `given` sets, over `defaults`. An option that is
/// `undefined` keeps its default.
function withDefaults<T extends object>(defaults: T, given?: Partial<T>): T {
  const result = { ...defaults } as Record<string, unknown>
  Object.entries(given ?? {}).forEach(([key, value]) => {
    if (value !== undefined) result[key] = value
  })
  return result as T
}

const propsPanelConfig = (
  locale: CrepeLocale,
  given?: Partial<MdxPropsPanelConfig>
) =>
  withDefaults<MdxPropsPanelConfig>(
    {
      editIcon,
      editLabel: locale['mdx.editProps'],
      invalidText: locale['mdx.invalidExpression'],
      placeText: locale['mdx.misplacedValue'],
      requiredText: locale['mdx.requiredProp'],
      mismatchText: locale['mdx.typeMismatch'],
    },
    given
  )

const codeEditorConfig = (
  locale: CrepeLocale,
  given?: Partial<MdxCodeEditorConfig>
) =>
  withDefaults<MdxCodeEditorConfig>(
    {
      esmLabel: locale['mdx.esm'],
      expressionLabel: locale['mdx.expression'],
      invalidLabel: locale['mdx.invalid'],
    },
    given
  )

const expressionTooltipConfig = (
  locale: CrepeLocale,
  given?: Partial<MdxExpressionTooltipConfig>
) =>
  withDefaults<MdxExpressionTooltipConfig>(
    {
      confirmIcon,
      confirmLabel: locale['common.confirm'],
      invalidText: locale['mdx.invalidExpression'],
    },
    given
  )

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
    // The tooltip comes before the panel: Escape closes the tooltip
    // first when both are open.
    .use(
      mdxExpressionTooltip((ctx) =>
        expressionTooltipConfig(useCrepeLocale(ctx), config.expressionTooltip)
      )
    )
    .use(
      mdxPropsPanel((ctx) =>
        propsPanelConfig(useCrepeLocale(ctx), config.propsPanel)
      )
    )
    .use(
      mdxCodeEditor((ctx) =>
        codeEditorConfig(useCrepeLocale(ctx), config.codeEditor)
      )
    )
}
