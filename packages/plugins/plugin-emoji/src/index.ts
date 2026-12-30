import type { MilkdownPlugin } from '@milkdown/ctx'

import { InputRule } from '@milkdown/prose/inputrules'
import { $inputRule, $remark } from '@milkdown/utils'
import { nameToEmoji } from 'gemoji'
import remarkGemoji from 'remark-gemoji'

import { withMeta } from './__internal__/with-meta'

export { searchEmoji, type EmojiSuggestion } from './search'

/// This plugin wraps [remark-gemoji](https://github.com/remarkjs/remark-gemoji).
/// It replaces a shortcode in the markdown source with the emoji character.
/// The names of the shortcodes are the names that GitHub uses.
export const remarkEmojiPlugin = $remark('remarkEmoji', () => remarkGemoji)

withMeta(remarkEmojiPlugin.plugin, {})

withMeta(remarkEmojiPlugin.options, {})

/// Input rule for inserting emoji.
/// For example, `:smile:` will be replaced with `😄`.
export const insertEmojiInputRule = $inputRule(
  () =>
    new InputRule(
      /:(\+1|[-\w]+):$/,
      (state, match, start, end) => {
        const name = match[1]
        if (!name || !Object.hasOwn(nameToEmoji, name)) return null
        const emoji = nameToEmoji[name]!

        // `insertText` uses the stored marks. If there are none, it uses the
        // marks at the start of the shortcode.
        return state.tr.insertText(emoji, start, end).scrollIntoView()
      },
      // The parser does not replace a shortcode in inline code either.
      { inCodeMark: false }
    )
)

withMeta(insertEmojiInputRule, {
  target: 'insertEmojiInputRule',
})

/// All plugins exported by this package.
export const emoji: MilkdownPlugin[] = [
  remarkEmojiPlugin,
  insertEmojiInputRule,
].flat()
