import type { MilkdownPlugin } from '@milkdown/ctx'
import type { RemarkPluginRaw } from '@milkdown/transformer'
import type { RemarkEmojiOptions } from 'remark-emoji'

import { InputRule } from '@milkdown/prose/inputrules'
import { $inputRule, $remark } from '@milkdown/utils'
import { get } from 'node-emoji'
import remarkEmoji from 'remark-emoji'

import { withMeta } from './__internal__/with-meta'

/// This plugin wraps [remark-emoji](https://github.com/rhysd/remark-emoji).
/// It replaces a shortcode in the markdown source with the emoji character.
export const remarkEmojiPlugin = $remark(
  'remarkEmoji',
  () => remarkEmoji as RemarkPluginRaw<RemarkEmojiOptions>
)

withMeta(remarkEmojiPlugin.plugin, {
  displayName: 'Remark<remarkEmojiPlugin>',
})

withMeta(remarkEmojiPlugin.options, {
  displayName: 'RemarkConfig<remarkEmojiPlugin>',
})

/// Input rule for inserting emoji.
/// For example, `:smile:` will be replaced with `😄`.
export const insertEmojiInputRule = $inputRule(
  () =>
    new InputRule(
      /:[^:\s]+:$/,
      (state, match, start, end) => {
        const emoji = get(match[0])
        if (!emoji) return null

        // `insertText` uses the stored marks. If there are none, it uses the
        // marks at the start of the shortcode.
        return state.tr.insertText(emoji, start, end).scrollIntoView()
      },
      // The parser does not replace a shortcode in inline code either.
      { inCodeMark: false }
    )
)

withMeta(insertEmojiInputRule, {
  displayName: 'InputRule<insertEmojiInputRule>',
})

/// All plugins exported by this package.
export const emoji: MilkdownPlugin[] = [
  remarkEmojiPlugin,
  insertEmojiInputRule,
].flat()
