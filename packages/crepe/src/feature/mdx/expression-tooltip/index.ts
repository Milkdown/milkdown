import type { MilkdownPlugin } from '@milkdown/kit/ctx'

import { tooltipFactory } from '@milkdown/kit/plugin/tooltip'
import { NodeSelection } from '@milkdown/kit/prose/state'

import { InlineEditTooltip } from '../../../components/inline-edit-tooltip/view'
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
/// - Escape closes the tooltip without writing. The node stays selected,
///   and a click on it opens the tooltip again.
export function mdxExpressionTooltip(
  config: MdxExpressionTooltipConfig
): MilkdownPlugin[] {
  const tooltip = tooltipFactory('CREPE_MDX_EXPRESSION')

  const setup: MilkdownPlugin = (ctx) => () => {
    // The tooltip of this editor, for the props of the plugin to reach.
    let current: InlineEditTooltip | null = null
    ctx.set(tooltip.key, {
      view: (view) => {
        const created = new InlineEditTooltip(view, {
          nodeType: NODE_TYPE,
          className: 'milkdown-mdx-expression-edit',
          confirmIcon: config.confirmIcon,
          confirmLabel: config.confirmLabel,
          invalidText: config.invalidText,
          validate: (value) => isValidMdxExpression(ctx, value, 'text'),
          skipUnchanged: true,
          closeOnEscape: true,
        })
        current = created
        return {
          update: created.update,
          destroy: () => {
            created.destroy()
            if (current === created) current = null
          },
        }
      },
      props: {
        handleKeyDown: (view, event) => {
          if (event.key !== 'Escape' || !current?.isOpen) return false
          current.close(view)
          return true
        },
        // The selection does not change on a click on the node that is
        // selected, so the tooltip is opened here after Escape.
        handleClickOn: (view, _pos, node, nodePos) => {
          if (node.type.name !== NODE_TYPE || !current || current.isOpen)
            return false
          const { selection } = view.state
          if (
            !(selection instanceof NodeSelection) ||
            selection.from !== nodePos
          )
            return false
          return current.reopen(view)
        },
      },
    })
  }

  withMeta(setup, {
    displayName: 'Config<mdxExpressionTooltip>',
    group: 'Mdx',
  })
  withMeta(tooltip[0], {
    displayName: 'Ctx<mdxExpressionTooltipSpec>',
    group: 'Mdx',
  })
  withMeta(tooltip[1], {
    displayName: 'Prose<mdxExpressionTooltip>',
    group: 'Mdx',
  })

  return [setup, tooltip[0], tooltip[1]]
}
