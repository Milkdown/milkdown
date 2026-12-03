import { wrapIn } from '@milkdown/prose/commands'
import { liftTarget } from '@milkdown/prose/transform'
import { $command } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { blockquoteSchema } from '../node/blockquote'

/// A command that toggles a blockquote on the selected blocks. Blocks in
/// a blockquote are lifted out of it. Other blocks are wrapped in one.
export const toggleBlockquoteCommand = $command(
  'ToggleBlockquote',
  (ctx) => () => (state, dispatch) => {
    const type = blockquoteSchema.type(ctx)
    const { $from, $to } = state.selection
    const range = $from.blockRange($to, (node) => node.type === type)
    if (!range) return wrapIn(type)(state, dispatch)

    const target = liftTarget(range)
    if (target == null) return false
    dispatch?.(state.tr.lift(range, target).scrollIntoView())
    return true
  }
)

withMeta(toggleBlockquoteCommand, {
  displayName: 'Command<toggleBlockquoteCommand>',
  group: 'Blockquote',
})
