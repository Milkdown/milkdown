import {
  emoji as emojiPlugin,
  insertEmojiInputRule,
} from '@milkdown/kit/plugin/emoji'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import { CrepeFeature } from '../index'

/// The options of the emoji feature.
export interface EmojiFeatureConfig {
  /// Replace the shortcodes in the markdown that the editor reads, also in
  /// plain text that is pasted. The default is `true`. When it is `false`, only
  /// a shortcode that the user types is replaced.
  parse?: boolean
}

/// Emoji shortcodes: `:smile:` becomes an emoji character. It uses the
/// plugin of `@milkdown/kit/plugin/emoji`.
export const emoji: DefineFeature<EmojiFeatureConfig> = (
  editor,
  config = {}
) => {
  const { parse = true } = config
  editor
    .config(crepeFeatureConfig(CrepeFeature.Emoji))
    .use(parse ? emojiPlugin : insertEmojiInputRule)
}
