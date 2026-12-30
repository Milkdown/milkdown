import {
  emoji as emojiPlugin,
  insertEmojiInputRule,
  searchEmoji,
  type EmojiSuggestion,
} from '@milkdown/kit/plugin/emoji'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import { CrepeFeature } from '../index'
import { configureEmojiMenu, emojiMenu } from './menu'

export type { EmojiSuggestion }

/// The options of the emoji feature.
export interface EmojiFeatureConfig {
  /// Replace the shortcodes in the markdown that the editor reads, also in
  /// plain text that is pasted. The default is `true`. When it is `false`,
  /// only a shortcode that the user types is replaced.
  parse?: boolean

  /// Show a list of suggestions after a `:` and two more characters. The
  /// default is `true`.
  suggestion?: boolean

  /// Find the emoji for the text typed after the `:`. The list shows the
  /// first 8. The default is `searchEmoji` of
  /// `@milkdown/kit/plugin/emoji`, which knows only English.
  search?: (keyword: string) => EmojiSuggestion[]
}

/// Emoji shortcodes: `:smile:` becomes an emoji character, and a list of
/// suggestions opens after a `:`. It uses the plugin of
/// `@milkdown/kit/plugin/emoji`.
export const emoji: DefineFeature<EmojiFeatureConfig> = (
  editor,
  config = {}
) => {
  const { parse = true, suggestion = true, search = searchEmoji } = config
  editor
    .config(crepeFeatureConfig(CrepeFeature.Emoji))
    .use(parse ? emojiPlugin : insertEmojiInputRule)
  if (!suggestion) return
  editor.config((ctx) => configureEmojiMenu(ctx, search)).use(emojiMenu)
}
