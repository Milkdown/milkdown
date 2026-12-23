# @milkdown/plugin-frontmatter

Frontmatter support for [milkdown](https://milkdown.dev/). A frontmatter is a block of metadata at the start of a markdown file, such as YAML between two `---` lines. The plugin keeps it as a node of the document, and writes it back as it was.

```markdown
---
title: Hello
tags: [a, b]
---

# Hello
```

The editor does not parse the text of the frontmatter. It keeps the text between the fences as it is. Parse it with a YAML or TOML library when you need the data.

## Usage

```typescript
import { Editor } from '@milkdown/kit/core'
import { frontmatter } from '@milkdown/kit/plugin/frontmatter'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make().use(commonmark).use(frontmatter).create()
```

@frontmatter

## Formats

The plugin reads YAML by default. Set the options of `remarkFrontmatterPlugin` to read other formats. The options are the options of [remark-frontmatter](https://github.com/remarkjs/remark-frontmatter).

```typescript
import { Editor } from '@milkdown/kit/core'
import {
  frontmatter,
  remarkFrontmatterPlugin,
} from '@milkdown/kit/plugin/frontmatter'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make()
  .config((ctx) => {
    ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml'])
  })
  .use(commonmark)
  .use(frontmatter)
  .create()
```

| Option          | Fences                                                                                 |
| --------------- | -------------------------------------------------------------------------------------- |
| `'yaml'`        | `---` and `---`                                                                        |
| `'toml'`        | `+++` and `+++`                                                                        |
| A custom matter | The fence or the marker that you give, such as `{ type: 'json', fence: '~~~json~~~' }` |

The `format` attribute of the node is the type of the matter, such as `yaml`, `toml` or `json`. A new frontmatter gets the type of the first matter in the options.

The editor reads the options once, when it is created. Set them in `config`, before `create()`. A change after `create()` has no effect.

## What To Know

- **A frontmatter is valid only at the first byte of the document.** With a blank line before the fence, the editor reads the text as normal markdown: the first `---` is a thematic break, and the closing `---` makes the text above it a heading. A matter in another place, such as a custom matter with `anywhere: true`, becomes a code block. The language of the code block is the format, and the text stays.
- **Some values cannot be kept.** The syntax has no escape. When a line of the value is the closing fence, such as `---` for YAML, the frontmatter closes at that line on the next load. The rest of the value goes into the body. `setFrontmatterCommand` does not write a value that cannot be kept: a value with a line that is the closing fence, a value that ends with a lone CR, or a value with U+0000. Text that the user types in the node is not checked. Use `findFrontmatterIssues` to find these parts and tell the user. See [Values That Cannot Be Kept](#values-that-cannot-be-kept).
- **Existing documents can read differently.** With the plugin on, a document that starts with a `---` thematic break and has a later `---` line reads as a frontmatter. By default, Milkdown writes a thematic break as `***`. With `rule: '-'` in `remarkStringifyOptionsCtx`, or with `preserveSourceCtx` on, a document from Milkdown can have this problem too. This is one reason why the plugin is not on by default.
- **Typing `---` at the start of the document makes a frontmatter.** Type it in the first paragraph, with no other text. In all other places, `---` stays a thematic break. Backspace right after the rule gives the typed text back.
- **The cursor starts in the body.** After the editor is created, and after `replaceAll` with `flush`, the cursor is at the start of the body, not in the frontmatter.
- **The body stays out of the frontmatter.** Backspace at the start of the body does not join the body into the frontmatter. The Backspace behaviours of a heading and of a list item run first. Backspace in an empty frontmatter removes it. A delete across the end of the frontmatter keeps the two sides apart.
- **The frontmatter keeps its type.** A change that turns it into another block, such as `Mod-Alt-1` for a heading or `setBlockType` from a toolbar, does not apply. `frontmatterTypeGuardPlugin` refuses it. The whole change does not apply, also for the body blocks in the same selection.
- **A pasted frontmatter becomes a code block**, with the format as the language. The frontmatter stays only when the paste replaces the whole document, or when the document is empty. A dropped frontmatter always becomes a code block.

## Read And Write The Frontmatter

`getFrontmatter` gives the format and the text of the frontmatter, or `null`. The three commands change it.

```typescript
import {
  getFrontmatter,
  insertFrontmatterCommand,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from '@milkdown/kit/plugin/frontmatter'
import { callCommand } from '@milkdown/kit/utils'

const matter = editor.action(getFrontmatter())

editor.action(callCommand(setFrontmatterCommand.key, { value: 'title: Hi' }))
editor.action(callCommand(removeFrontmatterCommand.key))
editor.action(callCommand(insertFrontmatterCommand.key))
```

There is no special listener. A change of the frontmatter is a change of the document, so `markdownUpdated` of the listener plugin tells you about it.

A panel outside the editor can show the frontmatter as a form. It reads the text with `getFrontmatter` and writes it with `setFrontmatterCommand`. The command changes only the part of the text that is different, so the cursor of a peer in collaboration stays where it is.

```typescript
import { Editor } from '@milkdown/kit/core'
import {
  frontmatter,
  getFrontmatter,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from '@milkdown/kit/plugin/frontmatter'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { callCommand } from '@milkdown/kit/utils'

const textarea = document.querySelector('textarea')!

// Show the frontmatter of the document. Do not change the text while the
// user types in the panel, so a value that the command rejects stays.
const show = (value: string) => {
  if (document.activeElement !== textarea) textarea.value = value
}

const editor = await Editor.make()
  .config((ctx) => {
    ctx.get(listenerCtx).markdownUpdated((ctx) => {
      show(getFrontmatter()(ctx)?.value ?? '')
    })
  })
  .use(commonmark)
  .use(listener)
  .use(frontmatter)
  .create()

show(editor.action(getFrontmatter())?.value ?? '')

textarea.addEventListener('input', () => {
  const { value } = textarea
  // An empty panel removes the frontmatter.
  if (!value) {
    editor.action(callCommand(removeFrontmatterCommand.key))
    textarea.classList.remove('invalid')
    return
  }
  const done = editor.action(callCommand(setFrontmatterCommand.key, { value }))
  // `false` when the value cannot be kept, such as a value with a `---` line.
  textarea.classList.toggle('invalid', !done)
})
```

@getFrontmatter
@Frontmatter
@setFrontmatterCommand
@SetFrontmatterPayload
@removeFrontmatterCommand
@insertFrontmatterCommand
@InsertFrontmatterPayload

## Values That Cannot Be Kept

`findFrontmatterIssues` gives the parts of a value that do not come back the same after the document is written and read again. It uses the same check as `setFrontmatterCommand`. Each issue has a `kind`, and a range of offsets in the value: `fence` for a line that ends the frontmatter early (with the index of the line), `cr` for a lone CR at the end, and `nul` for a U+0000. Use it to warn the user about the text that they type in the node. Do not use it to change the text: the syntax has no escape, and only the user knows what the text must be.

```typescript
import type { Ctx } from '@milkdown/kit/ctx'

import {
  findFrontmatterIssues,
  getFrontmatter,
  remarkFrontmatterPlugin,
} from '@milkdown/kit/plugin/frontmatter'

const warn = (ctx: Ctx) => {
  const matter = getFrontmatter()(ctx)
  if (!matter) return []
  const options = ctx.get(remarkFrontmatterPlugin.options.key)
  // `null` when the format is not in the options.
  return findFrontmatterIssues(options, matter.format, matter.value) ?? []
}
```

The Frontmatter feature of Crepe uses it to mark such a line in its source view.

@findFrontmatterIssues
@FrontmatterIssue

## Remark Plugins

@remarkFrontmatterPlugin
@FrontmatterOptions
@remarkFrontmatterFirstPlugin

## Schema

@frontmatterSchema
@frontmatterDoc

## Input Rule And Keymap

@frontmatterInputRule
@frontmatterKeymap

## Paste, Selection And Type

@frontmatterPastePlugin
@frontmatterBoundaryPlugin
@frontmatterSelectionPlugin
@frontmatterBodyStart
@frontmatterBodySelection
@frontmatterTypeGuardPlugin
