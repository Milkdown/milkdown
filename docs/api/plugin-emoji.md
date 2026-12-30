# @milkdown/plugin-emoji

Add support for emoji through [shortcodes](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#using-emojis).

The plugin replaces a shortcode such as `:smile:` with the emoji character. An emoji is usual text in the document, and the fonts of the page draw it. The names of the shortcodes are the names that GitHub uses. They come from [gemoji](https://github.com/wooorm/gemoji).

A shortcode is replaced also inside a word: `a:b:c` becomes `a🅱️c`. The editor writes the emoji character to the markdown, not the shortcode. Inline code and code blocks are not changed.

## Usage

```typescript
import { Editor } from '@milkdown/core'
import { emoji } from '@milkdown/plugin-emoji'

Editor.make().use(emoji).create()
```

With `@milkdown/kit`, import the same names from `@milkdown/kit/plugin/emoji`.

@emoji

## Plugins

@insertEmojiInputRule

@remarkEmojiPlugin

## Search

`searchEmoji` finds emoji for a keyword. Use it to make a list of suggestions, for example with [@milkdown/plugin-slash](./plugin-slash.md). Crepe has such a list in its [emoji feature](./crepe.md#emoji-feature).

It uses more data than the plugins: about 30 KB with gzip. A bundler leaves that data out when nothing uses `searchEmoji`.

@searchEmoji

@EmojiSuggestion

## Migrate from version 7

Version 8 has no `emoji` node. `emojiSchema`, `emojiAttr` and `remarkTwemojiPlugin` are gone.

- **Markdown**: no change is necessary.
- **Appearance**: to show the same emoji on all platforms, use an emoji font in the `font-family` of the editor.
- **Stored ProseMirror JSON or Yjs documents**: these can contain `emoji` nodes, which the version 8 schema does not know. Before you upgrade, use version 7 to convert each document to markdown. Then make the document again from that markdown with version 8. Version 7 drops symbols that it stores without an image, such as `™` and `©`, when it makes the markdown. If your documents have these symbols, replace each `emoji` node in the stored data with a text node. The `html` attribute of the node contains the symbol, or an image with the emoji in its `alt` attribute.

The names of the shortcodes are now the names that GitHub uses:

- **Names that are gone**: 41 names that GitHub does not have are now usual text. Change them in the markdown source. For example, `:partying:` is now `:partying_face:`, `:wizard:` is `:mage:`, `:hot:` is `:hot_face:` and `:zany:` is `:zany_face:`. An emoji that is already a character in the document does not change.
- **Names that are new**: 384 names of GitHub that were usual text are now replaced, such as `:thumbsup:` and `:melting_face:`.
- **Names that changed**: 34 names now give another emoji. `:cricket:` is the insect 🦗, not the sport, which is `:cricket_game:`. `:beetle:` is 🪲 and `:email:` is 📧. The other 31 are names of people, such as `:running_man:`, which now give the emoji with the gender or the persons of the name.
- **Options**: `remarkEmojiPlugin` has no options. `emoticon`, `padSpaceAfter` and `accessible` are gone. To replace emoticons such as `:-)`, add [remark-emoji](https://github.com/rhysd/remark-emoji) to the editor with `$remark`.
