import type { KatexOptions } from 'katex'

import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import katex from 'katex'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'

import { inlineEditTooltipProps } from '../../components/inline-edit-tooltip/props'
import { InlineEditTooltip } from '../../components/inline-edit-tooltip/view'
import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepeFeatures,
  useCrepeLocale,
} from '../../core/slice'
import { CrepeFeature } from '../../feature'
import { confirmIcon } from '../../icons'
import { blockLatexSchema } from './block-latex'
import { toggleLatexCommand } from './command'
import { mathInlineId, mathInlineSchema } from './inline-latex'
import { inlineLatexTooltip } from './inline-tooltip/tooltip'
import { mathBlockInputRule, mathInlineInputRule } from './input-rule'
import {
  inlineMathStringifyConfig,
  remarkInlineMathGuardPlugin,
  remarkInlineMathInTablePlugin,
  remarkMathBlockPlugin,
  remarkMathPlugin,
} from './remark'

export interface LatexConfig {
  katexOptions: KatexOptions
  inlineEditConfirm: string
  /// The name of the confirm button of inline math. A screen reader reads
  /// it, and it is the title of the button.
  inlineEditConfirmLabel: string
}

export type LatexFeatureConfig = Partial<LatexConfig>

export const latex: DefineFeature<LatexFeatureConfig> = (editor, config) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Latex))
    .config(inlineMathStringifyConfig)
    .config((ctx) => {
      const flags = useCrepeFeatures(ctx).get()
      const isCodeMirrorEnabled = flags.includes(CrepeFeature.CodeMirror)
      if (!isCodeMirrorEnabled) {
        throw new Error('You need to enable CodeMirror to use LaTeX feature')
      }

      ctx.update(codeBlockConfig.key, (prev) => ({
        ...prev,
        renderPreview: (language, content, applyPreview) => {
          if (language.toLowerCase() === 'latex' && content.length > 0) {
            return renderLatex(content, config?.katexOptions)
          }
          const renderPreview = prev.renderPreview
          return renderPreview(language, content, applyPreview)
        },
      }))

      // The tooltip of this editor, for the props of the plugin to reach.
      let current: InlineEditTooltip | null = null
      ctx.set(inlineLatexTooltip.key, {
        view: (view) => {
          const confirmLabel = (locale: CrepeLocale) =>
            config?.inlineEditConfirmLabel ?? locale['common.confirm']
          const tooltip = new InlineEditTooltip(view, {
            nodeType: mathInlineId,
            className: 'milkdown-latex-inline-edit',
            confirmIcon: config?.inlineEditConfirm ?? confirmIcon,
            confirmLabel: confirmLabel(useCrepeLocale(ctx)),
          })
          current = tooltip
          const offLocale = onCrepeLocale(ctx, (locale) => {
            tooltip.setTexts({ confirmLabel: confirmLabel(locale) })
          })
          return {
            update: tooltip.update,
            destroy: () => {
              offLocale()
              tooltip.destroy()
              if (current === tooltip) current = null
            },
          }
        },
        props: inlineEditTooltipProps(mathInlineId, () => current),
      })
    })
    .use(remarkMathPlugin)
    .use(remarkMathBlockPlugin)
    .use(remarkInlineMathGuardPlugin)
    .use(remarkInlineMathInTablePlugin)
    .use(mathInlineSchema)
    .use(inlineLatexTooltip)
    .use(mathInlineInputRule)
    .use(mathBlockInputRule)
    .use(blockLatexSchema)
    .use(toggleLatexCommand)
}

// Block math is a code block, and it is drawn by CodeMirror.
latex.requires = ['CodeBlock']

function renderLatex(content: string, options?: KatexOptions) {
  const html = katex.renderToString(content, {
    ...options,
    throwOnError: false,
    displayMode: true,
  })
  return html
}
