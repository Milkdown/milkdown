import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'

import { tooltipFactory } from '@milkdown/kit/plugin/tooltip'

import { inlineEditTooltipProps } from '../../../components/inline-edit-tooltip/props'
import { InlineEditTooltip } from '../../../components/inline-edit-tooltip/view'
import { onCrepeLocale } from '../../../core/slice'
import { withMeta } from '../../../utils'
import { isValidMdxExpression } from '../expression'

/// The icon and the texts of the tooltip that edits an expression in a
/// line of text, such as `{1 + 1}`.
export interface MdxExpressionTooltipConfig {
  /// The icon of the button that writes the expression.
  confirmIcon: string
  /// The name of the button that writes the expression. A screen reader
  /// reads it, and it is the title of the button.
  confirmLabel: string
  /// The message of an expression that is not valid. It is not written.
  invalidText: string
}

const NODE_TYPE = 'mdx_text_expression'

/// The tooltip that edits an `mdx_text_expression`. It shows when the
/// node is selected as a node, with an editor that holds the expression
/// without its braces.
///
/// - Enter or the confirm button writes the expression, as one step of
///   the history. An expression that is not valid is not written: it
///   stays in the tooltip, with `invalidText`.
/// - A click outside the tooltip writes a valid expression too, and
///   closes the tooltip. One that is empty or not valid is dropped.
/// - Escape closes the tooltip without writing. The node stays selected,
///   and a click on it opens the tooltip again. When the form of the
///   props panel is open too, Escape closes the tooltip first.
///
/// `getConfig` gives the config, with the ctx of the editor to read the
/// locale from.
export function mdxExpressionTooltip(
  getConfig: (ctx: Ctx) => MdxExpressionTooltipConfig
): MilkdownPlugin[] {
  const tooltip = tooltipFactory('CREPE_MDX_EXPRESSION')

  const setup: MilkdownPlugin = (ctx) => () => {
    // The tooltip of this editor, for the props of the plugin to reach.
    let current: InlineEditTooltip | null = null
    ctx.set(tooltip.key, {
      view: (view) => {
        const config = getConfig(ctx)
        const created = new InlineEditTooltip(view, {
          nodeType: NODE_TYPE,
          className: 'milkdown-mdx-expression-edit',
          confirmIcon: config.confirmIcon,
          confirmLabel: config.confirmLabel,
          invalidText: config.invalidText,
          validate: (value) => isValidMdxExpression(ctx, value, 'text'),
        })
        current = created
        const offLocale = onCrepeLocale(ctx, () => {
          const { confirmLabel, invalidText } = getConfig(ctx)
          created.setTexts({ confirmLabel, invalidText })
        })
        return {
          update: created.update,
          destroy: () => {
            offLocale()
            created.destroy()
            if (current === created) current = null
          },
        }
      },
      props: inlineEditTooltipProps(NODE_TYPE, () => current),
    })
  }

  withMeta(setup, {
    displayName: 'Config<mdxExpressionTooltip>',
    kind: 'Config',
    target: 'mdxExpressionTooltip',
    group: 'Mdx',
  })
  withMeta(tooltip[0], {
    displayName: 'Ctx<mdxExpressionTooltipSpec>',
    group: 'Mdx',
  })
  withMeta(tooltip[1], {
    target: 'mdxExpressionTooltip',
    group: 'Mdx',
  })

  return [setup, tooltip[0], tooltip[1]]
}
