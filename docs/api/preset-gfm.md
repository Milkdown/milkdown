# @milkdown/preset-gfm

Github flavored markdown preset for [milkdown](https://milkdown.dev/).

> Notice: The GFM preset needs to be used with the [commonmark preset](https://milkdown.dev/api/preset-commonmark).

```typescript
import { Editor } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'

Editor.make().use(commonmark).use(gfm).create()
```

@gfm

# Parts

The preset is a list of plugins, and each of these lists is a part of it.
They work the same way as [the parts of the commonmark preset](https://milkdown.dev/api/preset-commonmark#parts).

@schema
@remarkPlugins
@prosePlugins
@plugins
@inputRules
@markInputRules
@pasteRules
@commands
@keymap

# Leaving a Node Out

These groups can be left out with `withoutGroups`: `Table`, `Footnote` and `Strikethrough`.
See [the commonmark preset](https://milkdown.dev/api/preset-commonmark#leaving-a-node-out) for how.

---

# Table

@tableSchema
@tableRowSchema
@tableHeaderSchema
@tableHeaderRowSchema
@tableCellSchema

@insertTableInputRule
@tablePasteRule
@tableKeymap

## Commands

@goToPrevTableCellCommand
@goToNextTableCellCommand
@exitTable
@insertTableCommand
@moveRowCommand
@moveColCommand
@selectRowCommand
@selectColCommand
@selectTableCommand
@deleteSelectedCellsCommand
@addColBeforeCommand
@addColAfterCommand
@addRowBeforeCommand
@addRowAfterCommand
@setAlignCommand

## Table Utils

@getCellsInCol
@getCellsInRow
@getAllCellsInTable
@selectCol
@selectRow
@selectTable

## Prosemirror Plugins

@autoInsertSpanPlugin
@columnResizingPlugin
@tableEditingPlugin
@keepTableAlignPlugin

---

# Task List

@extendListItemSchemaForTask
@wrapInTaskListInputRule
@toggleTaskListCommand
@toggleTaskCheckedCommand
@taskCheckboxPlugin

---

# Strike Through

@strikethroughAttr
@strikethroughSchema
@toggleStrikethroughCommand
@strikethroughKeymap
@strikethroughInputRule

---

# Format State

The format at the selection, for a host that draws its own toolbar. See
[the format state of the commonmark preset](/preset-commonmark#format-state)
for how to use it.

@getGfmFormat
@GfmFormat

The ids and commands that GFM adds to
[the reference of the commonmark preset](/preset-commonmark#reference):

| Format        | Id                   | Schema plugin             | State             | Command                                             |
| ------------- | -------------------- | ------------------------- | ----------------- | --------------------------------------------------- |
| Strikethrough | `strike_through`     | `strikethroughSchema`     | `strikethrough`   | `toggleStrikethroughCommand`                        |
| Task list     | `list_item`          | `listItemSchema`          | `list === 'task'` | `toggleTaskListCommand`, `toggleTaskCheckedCommand` |
| Table         | `table`              | `tableSchema`             |                   | `insertTableCommand`                                |
| Footnote      | `footnote_reference` | `footnoteReferenceSchema` |                   | `insertFootnoteCommand`                             |

A task is a list item with the `checked` attribute set to `true` or
`false`. It is `null` for the other list items.

---

# Footnote

@footnoteDefinitionSchema
@footnoteReferenceSchema

@footnoteReferenceInputRule
@footnoteDefinitionInputRule
@footnoteKeymap
@footnotePasteRule

## Commands

@insertFootnoteCommand
@goToFootnoteDefinitionCommand
@goToFootnoteReferenceCommand
@addFootnoteDefinitionCommand
@removeUnreferencedFootnotesCommand
@renumberFootnotesCommand

## Prosemirror Plugins

@footnotePlugin
@getFootnoteState
@FootnoteState
@footnoteKey

A reference without a definition is not a footnote in markdown. It is
written as `[^label]`, and that is text when the markdown is read again.

---

# Others

@remarkGFMPlugin
@markInputRules
