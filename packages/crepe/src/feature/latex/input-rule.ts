import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'
import { nodeRule } from '@milkdown/kit/prose'
import { textblockTypeInputRule } from '@milkdown/kit/prose/inputrules'
import { $inputRule } from '@milkdown/kit/utils'

import { withMeta } from '../../utils'
import { mathInlineSchema } from './inline-latex'

/// Match for inline math typed in the editor.
/// Like pandoc, the content must not start or end with whitespace,
/// so prices such as "$5 and $10" stay plain text.
/// An inline leaf node, such as existing inline math, is read as U+FFFC.
/// The content must not include one, or the rule would replace that node.
export const mathInlineRegex = /\$([^\s$\uFFFC](?:[^$\uFFFC]*[^\s$\uFFFC])?)\$$/

/// Input rule for inline math.
/// When you type $E=MC^2$, it will create an inline math node.
export const mathInlineInputRule = $inputRule((ctx) =>
  nodeRule(mathInlineRegex, mathInlineSchema.type(ctx), {
    getAttr: (match) => {
      return {
        value: match[1] ?? '',
      }
    },
  })
)

/// A input rule for creating block math.
/// For example, `$$ ` will create a code block with language javascript.
export const mathBlockInputRule = $inputRule((ctx) =>
  textblockTypeInputRule(/^\$\$[\s\n]$/, codeBlockSchema.type(ctx), () => ({
    language: 'LaTeX',
  }))
)

withMeta(mathInlineInputRule, {
  displayName: 'InputRule<mathInlineInputRule>',
  group: 'Latex',
})

withMeta(mathBlockInputRule, {
  displayName: 'InputRule<mathBlockInputRule>',
  group: 'Latex',
})
