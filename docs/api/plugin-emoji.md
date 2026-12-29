# @milkdown/plugin-emoji

Add support for emoji through [shortcuts](https://www.webfx.com/tools/emoji-cheat-sheet/).

The plugin replaces a shortcut such as `:smile:` with the emoji character. An emoji is usual text in the document, and the fonts of the page draw it.

## Usage

```typescript
import { Editor } from '@milkdown/core'
import { emoji } from '@milkdown/plugin-emoji'

Editor.make().use(emoji).create()
```

@emoji

## Plugins

@insertEmojiInputRule

@remarkEmojiPlugin

## Migrate from version 7

Version 8 has no `emoji` node. `emojiSchema`, `emojiAttr` and `remarkTwemojiPlugin` are gone.

- **Markdown**: no change is necessary.
- **Appearance**: to show the same emoji on all platforms, use an emoji font in the `font-family` of the editor.
- **Stored ProseMirror JSON or Yjs documents**: these can contain `emoji` nodes, which the version 8 schema does not know. Before you upgrade, use version 7 to convert each document to markdown. Then make the document again from that markdown with version 8. Version 7 drops symbols that it stores without an image, such as `™` and `©`, when it makes the markdown. If your documents have these symbols, replace each `emoji` node in the stored data with a text node. The `html` attribute of the node contains the symbol, or an image with the emoji in its `alt` attribute.
