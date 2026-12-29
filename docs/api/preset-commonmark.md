# @milkdown/preset-commonmark

Commonmark preset for [milkdown](https://milkdown.dev/).

```typescript
import { Editor } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'

Editor.make().use(commonmark).create()
```

@commonmark

# Parts

The preset is a list of plugins, and each of these lists is a part of it.
Use them to take only some parts of the preset.
For example, a server that only reads and writes markdown needs no input rule, no command and no keymap:

```typescript
import { Editor } from '@milkdown/kit/core'
import { remarkPlugins, schema } from '@milkdown/kit/preset/commonmark'

Editor.make().enableView(false).use(schema).use(remarkPlugins).create()
```

@schema
@remarkPlugins
@prosePlugins
@plugins
@inputRules
@markInputRules
@commands
@keymap

# Leaving a Node Out

Every plugin of one node or mark has the same `meta.group`, so `withoutGroups` takes a node out of the preset with its input rules, commands and keymap.
Markdown can still have the syntax of that node, so add `remarkUnsupportedPlugin` to keep it as text.

```typescript
import { Editor } from '@milkdown/kit/core'
import {
  commonmark,
  remarkUnsupportedPlugin,
} from '@milkdown/kit/preset/commonmark'
import { withoutGroups } from '@milkdown/kit/utils'

Editor.make()
  .use(withoutGroups(commonmark, 'Image', 'Hr'))
  .use(remarkUnsupportedPlugin)
  .create()
```

These groups can be left out: `Heading`, `Hardbreak`, `Blockquote`, `CodeBlock`, `Hr`, `Image`, `Html`, `Emphasis`, `Strong`, `InlineCode` and `Link`.
The document, the paragraph, the text and the lists cannot.

# Attr

The context with the name `attr` is used to set the attributes of the node and mark.
You can set the attributes by setting the `attr` in `editor.config`.

For example, you can set the `data-test-id` and `class` of all the `paragraph` nodes.

```typescript
import { commonmark, paragraphAttr } from '@milkdown/kit/preset/commonmark'

Editor.make()
  .config((ctx) => {
    ctx.set(paragraphAttr.key, {
      'data-test-id': uuid(),
      class: 'paragraph',
    })
  })
  .use(commonmark)
  .create()
```

---

# Nodes

## Doc

@docSchema

## Text

@textSchema

## Paragraph

@paragraphAttr
@paragraphSchema
@turnIntoTextCommand
@paragraphKeymap

## Heading

@headingAttr
@headingSchema
@headingIdGenerator
@wrapInHeadingInputRule
@wrapInHeadingCommand
@downgradeHeadingCommand
@headingKeymap

## Image

@imageAttr
@imageSchema
@insertImageCommand
@updateImageCommand
@insertImageInputRule

## Blockquote

@blockquoteAttr
@blockquoteSchema
@wrapInBlockquoteInputRule
@wrapInBlockquoteCommand
@toggleBlockquoteCommand
@blockquoteKeymap

## Ordered List

@orderedListAttr
@orderedListSchema
@wrapInOrderedListInputRule
@wrapInOrderedListCommand
@toggleOrderedListCommand
@orderedListKeymap

## Bullet List

@bulletListAttr
@bulletListSchema
@wrapInBulletListInputRule
@wrapInBulletListCommand
@toggleBulletListCommand
@bulletListKeymap

## List Item

@listItemAttr
@listItemSchema
@sinkListItemCommand
@liftListItemCommand
@splitListItemCommand
@liftFirstListItemCommand
@listItemKeymap
@toggleList
@ListKind

## Code Block

@codeBlockAttr
@codeBlockSchema
@createCodeBlockInputRule
@createCodeBlockCommand
@updateCodeBlockLanguageCommand
@codeBlockKeymap

## Hard Break

@hardbreakAttr
@hardbreakSchema
@insertHardbreakCommand
@hardbreakKeymap
@trimTrailingBreaks

## Horizontal Rule

@hrAttr
@hrSchema
@insertHrInputRule
@insertHrCommand

## HTML

@htmlAttr
@htmlSchema

---

# Marks

## Emphasis

@emphasisAttr
@emphasisSchema
@toggleEmphasisCommand
@emphasisKeymap
@emphasisStarInputRule
@emphasisUnderscoreInputRule

## Strong

@strongAttr
@strongSchema
@toggleStrongCommand
@strongKeymap
@strongInputRule

## Inline Code

@inlineCodeAttr
@inlineCodeSchema
@toggleInlineCodeCommand
@inlineCodeKeymap
@inlineCodeInputRule

## Link

@linkAttr
@linkSchema
@toggleLinkCommand
@updateLinkCommand
@setLinkCommand
@SetLinkPayload
@removeLinkCommand
@findLink
@LinkInfo
@sanitizeLinkHref

---

# Format State

A host that draws its own toolbar, link form or block menu needs two
things from the editor: the format at the selection, and commands that
change it. Both work without any UI of milkdown.

```typescript
import { listenerCtx } from '@milkdown/kit/plugin/listener'
import {
  getCommonmarkFormat,
  setLinkCommand,
  toggleBulletListCommand,
  toggleStrongCommand,
} from '@milkdown/kit/preset/commonmark'
import { callCommand } from '@milkdown/kit/utils'

// Refresh the toolbar after every change of the editor state.
editor.action((ctx) => {
  ctx.get(listenerCtx).stateUpdated((ctx, state) => {
    const format = getCommonmarkFormat(ctx, state)
    boldButton.classList.toggle('active', format.strong)
    bulletListButton.classList.toggle('active', format.list === 'bullet')
    linkInput.value = format.link?.href ?? ''
  })
})

boldButton.onclick = () => editor.action(callCommand(toggleStrongCommand.key))
bulletListButton.onclick = () =>
  editor.action(callCommand(toggleBulletListCommand.key))
linkForm.onsubmit = () =>
  editor.action(callCommand(setLinkCommand.key, { href: linkInput.value }))
```

With the GFM preset, read the format with
[getGfmFormat](/preset-gfm#getgfmformat) instead. It adds the strikethrough
mark and task lists.

@getCommonmarkFormat
@CommonmarkFormat

## Reference

The format and the commands, by what a toolbar shows. The id is the name
of the node or mark in the prosemirror schema. Get the type from the
schema plugin, for example `strongSchema.type(ctx)`, and not by the id:
the plugin is checked by the compiler.

| Format       | Id             | Schema plugin       | State                    | Command                                           |
| ------------ | -------------- | ------------------- | ------------------------ | ------------------------------------------------- |
| Bold         | `strong`       | `strongSchema`      | `strong`                 | `toggleStrongCommand`                             |
| Italic       | `emphasis`     | `emphasisSchema`    | `emphasis`               | `toggleEmphasisCommand`                           |
| Inline code  | `inlineCode`   | `inlineCodeSchema`  | `inlineCode`             | `toggleInlineCodeCommand`                         |
| Link         | `link`         | `linkSchema`        | `link`                   | `setLinkCommand`, `removeLinkCommand`             |
| Paragraph    | `paragraph`    | `paragraphSchema`   | `block === 'paragraph'`  | `turnIntoTextCommand`                             |
| Heading      | `heading`      | `headingSchema`     | `headingLevel`           | `wrapInHeadingCommand`, with the level as payload |
| Code block   | `code_block`   | `codeBlockSchema`   | `block === 'code_block'` | `createCodeBlockCommand`                          |
| Blockquote   | `blockquote`   | `blockquoteSchema`  | `blockquote`             | `toggleBlockquoteCommand`                         |
| Bullet list  | `bullet_list`  | `bulletListSchema`  | `list === 'bullet'`      | `toggleBulletListCommand`                         |
| Ordered list | `ordered_list` | `orderedListSchema` | `list === 'ordered'`     | `toggleOrderedListCommand`                        |
| List item    | `list_item`    | `listItemSchema`    |                          | `sinkListItemCommand`, `liftListItemCommand`      |
| Divider      | `hr`           | `hrSchema`          | `block === 'hr'`         | `insertHrCommand`                                 |
| Image        | `image`        | `imageSchema`       | `block === 'image'`      | `insertImageCommand`, `updateImageCommand`        |
| Hard break   | `hardbreak`    | `hardbreakSchema`   |                          | `insertHardbreakCommand`                          |
| HTML         | `html`         | `htmlSchema`        |                          |                                                   |

---

# Utility Commands

@isMarkSelectedCommand
@isNodeSelectedCommand
@clearTextInCurrentBlockCommand
@setBlockTypeCommand
@wrapInBlockTypeCommand
@addBlockTypeCommand
@selectTextNearPosCommand

---

# Prosemirror Plugins

@inlineNodesCursorPlugin

@hardbreakFilterPlugin
@hardbreakFilterNodes

@syncHeadingIdPlugin
@getHeadingIds

@syncListOrderPlugin
@getListItemLabels
@getListItemLabel

@hardbreakClearMarkPlugin

@codeLineEndPlugin

@headingBreakPlugin

---

# Remark Plugins

@remarkInlineLinkPlugin
@remarkLineBreak
@remarkMarker
@RemarkMarkerOptions
@remarkCjkFriendlyPlugin
@remarkPreserveEmptyLinePlugin
@remarkUnsupportedPlugin
@blockContainerTypes
