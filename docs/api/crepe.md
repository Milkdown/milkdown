# @milkdown/crepe

The crepe editor, built on top of milkdown.

## Features

Crepe provides a rich set of features that can be enabled or disabled through configuration. By default, most features are enabled, also `Frontmatter`. `TopBar`, `AI`, `Mdx`, `Mermaid`, `Emoji` and `Comment` are disabled:

```typescript
const defaultFeatures: Record<CrepeFeature, boolean> = {
  [Crepe.Feature.Cursor]: true,
  [Crepe.Feature.ListItem]: true,
  [Crepe.Feature.LinkTooltip]: true,
  [Crepe.Feature.ImageBlock]: true,
  [Crepe.Feature.BlockEdit]: true,
  [Crepe.Feature.Placeholder]: true,
  [Crepe.Feature.Toolbar]: true,
  [Crepe.Feature.CodeMirror]: true,
  [Crepe.Feature.Table]: true,
  [Crepe.Feature.Latex]: true,
  [Crepe.Feature.TopBar]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
  [Crepe.Feature.Frontmatter]: true,
  [Crepe.Feature.Mermaid]: false,
  [Crepe.Feature.Emoji]: false,
  [Crepe.Feature.Comment]: false,
}
```

You can disable specific features by setting them to `false` in the `features` configuration.

## Icon Configuration

Many features allow customizing their icons. You can provide icons as strings:

```typescript
const config: CrepeConfig = {
  featureConfigs: {
    [Crepe.Feature.Toolbar]: {
      boldIcon: '<svg>...</svg>',
      italicIcon: '<svg>...</svg>',
    },
  },
}
```

## Configuration

The Crepe editor can be configured through the `CrepeConfig` interface:

```typescript
interface CrepeConfig {
  features?: Partial<Record<CrepeFeature, boolean>> // Enable/disable specific features
  featureConfigs?: CrepeFeatureConfig // Configure individual features
  root?: Node | string | null // Root element for the editor
  defaultValue?: DefaultValue // Initial content
  preserveSource?: boolean // Keep the markdown the editor was loaded from
  ariaLabel?: string // Accessible name of the editable area
  ariaLabelledBy?: string // Id of the element that labels the editable area
  tabIndent?: boolean // Whether Tab and Shift-Tab indent (default: true)
  locale?: Partial<CrepeLocale> // Texts of the UI, for localization
  exclude?: CrepeFormat[] // Formats to make the editor without
  theme?: CrepeThemeName // Name of the theme of the editor
}
```

### Builder Configuration

The `CrepeBuilder` can be configured through the `CrepeBuilderConfig` interface:

```typescript
interface CrepeBuilderConfig {
  /// The root element for the editor.
  /// Supports both DOM nodes and CSS selectors,
  /// If not provided, the editor will be appended to the body.
  root?: Node | string | null

  /// The default value for the editor.
  defaultValue?: DefaultValue

  /// Keep the markdown that the editor was loaded from.
  /// With this option on, `getMarkdown` and the `markdownUpdated` listener
  /// give that markdown back for as long as the content is the same.
  /// After an edit, only the blocks that changed are written again, and
  /// every other block keeps the text it had.
  /// It is off by default: the serializer then writes the whole document
  /// in its normalized form.
  preserveSource?: boolean

  /// The accessible name of the editable area, set as its `aria-label`.
  ariaLabel?: string

  /// The id of the element that labels the editable area, set as its
  /// `aria-labelledby`.
  ariaLabelledBy?: string

  /// Whether Tab and Shift-Tab indent. On by default.
  tabIndent?: boolean

  /// The texts of the UI, by key, for localization.
  locale?: Partial<CrepeLocale>

  /// The formats to make the editor without.
  exclude?: CrepeFormat[]

  /// The name of the theme of the editor, set as the `data-crepe-theme`
  /// attribute of the `.milkdown` container.
  theme?: CrepeThemeName
}
```

### Accessibility

The editable area has the `textbox` role and `aria-multiline="true"`. Give it a name, so that a screen reader can announce it. When the editor replaces a form field with a visible label, point to that label:

```typescript
const crepe = new Crepe({
  root: '#bio-editor',
  ariaLabelledBy: 'bio-label', // <label id="bio-label">Bio</label>
  tabIndent: false,
})
```

By default, Tab and Shift-Tab indent, so a keyboard user cannot leave the editor with Tab. Set `tabIndent: false` when the editor sits in a form. Tab then moves the focus out of the editor, as it does in a `<textarea>`. List items still nest with `Mod-]` and lift with `Mod-[`, and Tab still moves between the cells of a table. In a code block, Tab leaves the block instead of indenting.

The buttons of the toolbar, the top bar and the tables have accessible names, which you can localize through the `locale` option, or through the `*Label` options of each feature. A focused button runs on Enter or Space. The buttons of the top bar are in the tab order. With the caret in a table, `Alt-F10` selects the column and moves the focus to its buttons, and `Alt-Shift-F10` does the same for the row. Tab and Shift-Tab then move between the buttons, and Escape moves the focus back to the editor. A button with the keyboard focus shows a ring in `--crepe-color-primary`.

The editable area shows no focus ring, since the caret shows the focus. To draw one, for example to match the other fields of a form, set `--crepe-editor-focus-outline`:

```css
.milkdown {
  --crepe-editor-focus-outline: 2px solid var(--crepe-color-primary);
}
```

### Localization

Every text of the Crepe UI has a key. Pass the texts of your language as `locale`, to `Crepe` or to `CrepeBuilder`. A key that you leave out keeps its English text, so a locale can be partial:

```typescript
import { Crepe, type CrepeLocale } from '@milkdown/crepe'

const de: Partial<CrepeLocale> = {
  'format.bold': 'Fett',
  'format.italic': 'Kursiv',
  'block.heading1': 'Überschrift 1',
  'link.placeholder': 'Link einfügen...',
}

const crepe = new Crepe({ root: '#editor', locale: de })
```

A key names what the text says, not the feature that shows it. The toolbar and the top bar both read `format.bold`, and the top bar and the slash menu both read `block.heading1`, so each text is translated once.

The options of a feature that set a text, such as `boldLabel` of the toolbar or `inputPlaceholder` of the link tooltip, still work, and win over the locale. Use them to word one feature in another way.

Set a text with the option of the feature, not on the config of its component, such as `tableBlockConfig` or `placeholderConfig`. A feature writes its texts to that config when it is configured and at each `setLocale`, and replaces a text that was set there.

A text of the locale is plain text. Characters such as `<` and `&` show as they are, also where an option of a feature takes HTML.

To change the language later, call `setLocale`. It takes what the `locale` option takes, and a key that it does not give gets its English text again:

```typescript
crepe.setLocale(ja)
```

It works at any time. On an editor that is created, the UI shows the new texts right away, with no need to create the editor again: the document, the selection and the history stay. The menus and the tooltips are made again, so one that is open closes, and so are the views of the nodes, such as the code blocks and the images. The pill of an AI run that is going on keeps its texts until the next run. An image that is uploading loses the result of the upload, because its view is made again: call `setLocale` when no upload is running.

`defaultLocale` holds the English texts, and its keys are the full list. It is frozen, so set your texts with `locale`:

```typescript
import { defaultLocale } from '@milkdown/crepe'

const defaultLocale = {
  'common.confirm': 'Confirm',

  'placeholder.text': 'Please enter...',

  // The marks, in the toolbar and the top bar.
  'format.bold': 'Bold',
  'format.italic': 'Italic',
  'format.strikethrough': 'Strikethrough',
  'format.inlineCode': 'Inline code',
  'format.inlineMath': 'Inline math',
  'format.link': 'Link',
  'format.footnote': 'Footnote',

  // The blocks, in the top bar and the slash menu.
  'block.paragraph': 'Paragraph',
  'block.heading1': 'Heading 1',
  'block.heading2': 'Heading 2',
  'block.heading3': 'Heading 3',
  'block.heading4': 'Heading 4',
  'block.heading5': 'Heading 5',
  'block.heading6': 'Heading 6',
  'block.quote': 'Quote',
  'block.divider': 'Divider',
  'block.bulletList': 'Bullet list',
  'block.orderedList': 'Ordered list',
  'block.taskList': 'Task list',
  'block.image': 'Image',
  'block.table': 'Table',
  'block.codeBlock': 'Code block',
  'block.mathBlock': 'Math block',
  'block.diagram': 'Diagram',
  'block.frontmatter': 'Frontmatter',

  // The groups of the slash menu, and the items that it words in its
  // own way.
  'slashMenu.textGroup': 'Text',
  'slashMenu.listGroup': 'List',
  'slashMenu.advancedGroup': 'Advanced',
  'slashMenu.componentGroup': 'Components',
  'slashMenu.text': 'Text',
  'slashMenu.bulletList': 'Bullet List',
  'slashMenu.orderedList': 'Ordered List',
  'slashMenu.taskList': 'Task List',
  'slashMenu.codeBlock': 'Code',
  'slashMenu.math': 'Math',

  'blockHandle.add': 'Add block',

  'link.placeholder': 'Paste link...',
  'link.copy': 'Copy link',
  'link.edit': 'Edit link',
  'link.remove': 'Remove link',

  'footnote.goToDefinition': 'Go to footnote',
  'footnote.goToReference': 'Back to text',
  'footnote.addDefinition': 'Add footnote text',
  'footnote.removeReference': 'Remove footnote',
  'footnote.removeDefinition': 'Remove unused footnote',
  'footnote.missing': 'This footnote has no text',
  'footnote.content': 'Footnote text',
  'footnote.menu': 'Footnotes',

  // The name of the list of emoji suggestions, for a screen reader.
  'emoji.menu': 'Emoji',

  // The comments. `comment.add` is the name of the toolbar button and of
  // the button that adds the first comment of a thread.
  'comment.add': 'Comment',
  'comment.placeholder': 'Add a comment…',
  'comment.replyPlaceholder': 'Reply…',
  'comment.reply': 'Reply',
  'comment.resolve': 'Resolve',
  'comment.reopen': 'Reopen',
  'comment.cancel': 'Cancel',
  // The name of the popover, for a screen reader.
  'comment.thread': 'Comment thread',

  'image.upload': 'Upload',
  'image.uploadFile': 'Upload file',
  'image.pasteLink': 'or paste link',
  'image.caption': 'Write Image Caption',

  'code.searchLanguage': 'Search language',
  'code.noResult': 'No result',
  'code.noLanguage': 'Text',
  'code.copy': 'Copy',
  'code.edit': 'Edit',
  'code.hide': 'Hide',
  'code.preview': 'Preview',
  'code.previewLoading': 'Loading...',

  'table.addRow': 'Add row',
  'table.addColumn': 'Add column',
  'table.deleteRow': 'Delete row',
  'table.deleteColumn': 'Delete column',
  'table.alignLeft': 'Align column left',
  'table.alignCenter': 'Align column center',
  'table.alignRight': 'Align column right',

  'ai.ask': 'Ask AI',
  'ai.instructionPlaceholder': 'Tell AI what to do with the selection…',
  'ai.suggestionsHeader': 'SUGGESTIONS',
  'ai.sendAsPromptHeader': 'SEND AS PROMPT',
  'ai.sendAsPrompt': 'Ask AI:',
  'ai.submit': 'Send prompt',
  'ai.listbox': 'AI suggestions',
  'ai.generating': 'Generating',
  'ai.cancelHint': 'Esc to cancel',
  'ai.accept': 'Accept',
  'ai.reject': 'Reject',
  'ai.retry': 'Retry',
  'ai.acceptAll': 'Accept all',
  'ai.rejectAll': 'Reject all',
  // The indicator of the changes that an agent session keeps until a
  // review. `{count}` is the number of changes.
  'ai.pendingChange': '1 pending change',
  'ai.pendingChanges': '{count} pending changes',
  // The name of the indicator, for a screen reader.
  'ai.pendingChangesGroup': 'Pending changes of the agent',
  'ai.review': 'Review',
  'ai.discard': 'Discard',

  // The suggestions of the AI palette. A text that ends in `ing` is
  // shown while the AI runs. The prompts are not here: they are for the
  // model, and stay in English.
  'ai.improve': 'Improve writing',
  'ai.improving': 'Improving writing',
  'ai.fixGrammar': 'Fix grammar & spelling',
  'ai.fixingGrammar': 'Fixing grammar & spelling',
  'ai.shorter': 'Make shorter',
  'ai.makingShorter': 'Making shorter',
  'ai.longer': 'Make longer',
  'ai.makingLonger': 'Expanding',
  'ai.tone': 'Change tone…',
  'ai.toneTitle': 'Change tone',
  'ai.searchTones': 'Search tones…',
  'ai.adjustingTone': 'Adjusting tone',
  'ai.tone.professional': 'Professional',
  'ai.tone.casual': 'Casual',
  'ai.tone.confident': 'Confident',
  'ai.tone.friendly': 'Friendly',
  'ai.tone.direct': 'Direct',
  'ai.tone.formal': 'Formal',
  'ai.translate': 'Translate…',
  'ai.translateTitle': 'Translate',
  'ai.searchLanguages': 'Search languages…',
  // `{language}` is the name of the language, from the keys below.
  'ai.translatingTo': 'Translating to {language}',
  'ai.language.english': 'English',
  'ai.language.chinese': 'Chinese',
  'ai.language.japanese': 'Japanese',
  'ai.language.korean': 'Korean',
  'ai.language.spanish': 'Spanish',
  'ai.language.french': 'French',
  'ai.language.german': 'German',

  'mdx.editProps': 'Edit props',
  'mdx.invalidExpression': 'This expression is not valid.',
  'mdx.misplacedValue': 'This value does not fit where the element is.',
  'mdx.requiredProp': 'This prop is required.',
  'mdx.typeMismatch':
    'This value does not fit the type. It is kept as written.',
  'mdx.esm': 'import / export',
  'mdx.expression': 'Expression',
  'mdx.invalid': 'Invalid MDX',

  // The table of the properties of a frontmatter, and its source view.
  'frontmatter.source': 'Source',
  // The text of a table with no property in a read-only editor.
  'frontmatter.empty': 'No properties',
  'frontmatter.invalidNumber': 'Enter a number.',
  'frontmatter.invalidDate': 'Enter a complete date.',
  'frontmatter.addItem': 'Add item',
  // `{item}` is the text of the item.
  'frontmatter.removeItem': 'Remove {item}',
  // `{index}` is the number of the item, from 1.
  'frontmatter.listItem': 'Item {index}',
  // A field that has text that is not written, of a value that changed
  // elsewhere to another type.
  'frontmatter.changed':
    'This value changed elsewhere. Press Enter to keep your text, or Escape to see the new value.',
  'frontmatter.addProperty': 'Add property',
  // The placeholder and the name of the field of the name of a property.
  'frontmatter.propertyName': 'Property name',
  // The name of the button of the type of a property. `{key}` is its
  // key, and `{type}` is the name of its type.
  'frontmatter.typeOf': 'Type of {key}: {type}',
  // The name of the button of the type of a new property.
  'frontmatter.newType': 'Type: {type}',
  // The names of the types, in the menu of the types.
  'frontmatter.type.text': 'Text',
  'frontmatter.type.number': 'Number',
  'frontmatter.type.checkbox': 'Checkbox',
  'frontmatter.type.date': 'Date',
  'frontmatter.type.datetime': 'Date and time',
  'frontmatter.type.list': 'List',
  // `{key}` is the key of the property.
  'frontmatter.removeProperty': 'Remove {key}',
  // The description of a key, which a click renames.
  'frontmatter.renameProperty': 'Rename {key}',
  'frontmatter.emptyName': 'Enter a name.',
  'frontmatter.duplicateName': 'A property has this name already.',
  // A name of more than 1024 characters, which YAML does not allow.
  'frontmatter.longName': 'This name is too long.',
  // A change of a property that the table cannot write exactly. The
  // table stays, and the text does not change.
  'frontmatter.writeFailed':
    'This change cannot be written exactly. Edit the source to make it.',
  // A datetime in a flow map, such as `{a: 1}`, which YAML 1.1 readers
  // cannot read.
  'frontmatter.flowDatetime':
    'A date and time cannot be in this frontmatter. Edit the source to make it.',
  // What a screen reader says after a property is added or removed.
  'frontmatter.added': 'Added {key}.',
  'frontmatter.removed': 'Removed {key}.',
  // The name of the handle that moves a property. `{key}` is its key.
  'frontmatter.moveProperty': 'Move {key}',
  // The description of the handle that moves a property.
  'frontmatter.moveHint':
    'Drag to move. Or press Alt with Up or Down. Or press Space, then Up or Down, then Space again. Escape cancels.',
  // What a screen reader says about a move. `{position}` is the place of
  // the property, from 1, and `{total}` is the count of properties.
  'frontmatter.pickedUp':
    'Picked up {key}, at position {position} of {total}. Press Up or Down to move it, Space to drop it, or Escape to cancel.',
  'frontmatter.moving': '{key}: position {position} of {total}.',
  'frontmatter.moved': 'Moved {key} to position {position} of {total}.',
  'frontmatter.moveCanceled': 'Did not move {key}.',
  // A move past the first or the last place.
  'frontmatter.moveFirst': '{key} is first.',
  'frontmatter.moveLast': '{key} is last.',
  // A move in a flow map, such as `{a: 1, b: 2}`, with comments between
  // the properties. The comments cannot move with their properties.
  'frontmatter.moveComment':
    'This property cannot move, because a comment cannot move with it. Edit the source to move it.',
  // Why the source shows instead of the table.
  'frontmatter.reason.syntax': 'The YAML has an error.',
  'frontmatter.reason.duplicate': 'A key is in the YAML more than once.',
  'frontmatter.reason.documents': 'The YAML has more than one document.',
  'frontmatter.reason.root': 'The YAML is not a map of keys and values.',
  'frontmatter.reason.key': 'A key is not plain text.',
  'frontmatter.reason.nested': 'A value has keys of its own.',
  'frontmatter.reason.sequence': 'A list has lists or maps in it.',
  'frontmatter.reason.anchor': 'The YAML has an anchor.',
  'frontmatter.reason.alias': 'The YAML has an alias.',
  'frontmatter.reason.tag': 'The YAML has a tag.',
  'frontmatter.reason.value': 'A value cannot show in the table.',
  'frontmatter.reason.write': 'A change could not be written exactly.',
  // A part of the source that the editor cannot keep when it writes the
  // document. The source marks a line that ends the frontmatter.
  'frontmatter.issue.fence':
    'A marked line ends the frontmatter. The text after it becomes part of the document.',
  'frontmatter.issue.cr':
    'The text ends with a lone carriage return. It is lost when the document is written.',
  'frontmatter.issue.nul':
    'The text has a U+0000 character. It changes to U+FFFD when the document is written.',
}
```

A plugin of your own can read the texts of the editor with `useCrepeLocale`, for example to label an item that it adds to the toolbar:

```typescript
import { useCrepeLocale } from '@milkdown/crepe'

const label = useCrepeLocale(ctx)['format.bold']
```

The built-in suggestions of the AI feature are worded by the locale too. Their prompts are for the model, and stay in English.

### Limiting the Formats

An editor for a short field, such as a comment or a bio, often allows only some of markdown. List the formats to leave out in the `exclude` option:

```typescript
const crepe = new Crepe({
  root: '#bio-editor',
  exclude: ['Heading', 'Table', 'Image', 'Footnote'],
})
```

These formats can be excluded: `Heading`, `Blockquote`, `CodeBlock`, `Hr`, `Image`, `Html`, `Hardbreak`, `Strong`, `Emphasis`, `InlineCode`, `Link`, `Strikethrough`, `Table` and `Footnote`. The paragraph and the lists are in every editor. Another name throws.

An excluded format has no node or mark in the schema, so it cannot be typed, pasted or set. Its input rules, commands and keys go with it. Its items in the toolbar, the top bar and the slash menu are left out, and so is a group that has no item left. An item that you add with `buildToolbar`, `buildTopBar` or `buildMenu` stays.

A feature that works on an excluded format is not added, also when it is turned on or added to a `CrepeBuilder`:

| Excluded    | Features that are not added         |
| ----------- | ----------------------------------- |
| `Table`     | `Table`                             |
| `Link`      | `LinkTooltip`                       |
| `Image`     | `ImageBlock`                        |
| `CodeBlock` | `CodeMirror`, `Latex` and `Mermaid` |

So one builder can serve several fields that differ only in what they exclude.

Markdown can still have the syntax of an excluded format: in the default value, in `setMarkdown` or in text that is pasted. It is kept as text, so nothing is lost. Without `Image`, `![alt](url)` is that text, and without `Heading`, `## Title` is a paragraph with the text `## Title`. With `preserveSource`, such markdown is written back as it was loaded, like any other block that did not change.

HTML that is pasted is read by the schema, as ProseMirror does it. An element of an excluded format that holds text gives its text, so a pasted heading is a paragraph. An element with no text, such as an image, is dropped.

### Footnotes

Footnotes are a part of the GFM support of Crepe. They have no feature flag. To make an editor without them, exclude the `Footnote` format.

- Type `text[^1]` to make a reference. The editor adds an empty definition when the label has none.
- Type `[^1]: ` at the start of a paragraph to make a definition.
- Use the footnote item of the toolbar or of the top bar, or `Mod-Alt-f`, to insert a footnote after the selection.
- To add one more reference to a footnote, type `[^` in the text. A menu of the footnotes opens under the cursor. More text filters them by label and by content. `Enter` or a click adds the reference.

A reference and a definition show the label of the footnote, as it is in markdown. The editor does not change a label. So the numbers in the text are not always in order, for example after a footnote is inserted before another one.

A reference has a tooltip, on hover and when it is selected. The tooltip has an editor with the text of the footnote, a button to go to the definition and a button to remove the reference. The editor has the keys for bold, italic, inline code, undo and redo. Make other formats at the definition. `Mod-Alt-ArrowDown` goes from a reference to its definition, and `Mod-Alt-ArrowUp` goes back.

The editor removes no footnote on its own:

- A reference without a definition shows `?` after its label. Its tooltip has a button to add the definition. Markdown has no such reference: it is text when the markdown is read again.
- A definition without a reference is dimmed and has a button to remove it.

Pasted footnotes do not mix with the footnotes of the document: a pasted footnote whose label is taken gets a free label.

### Feature Configurations

Each feature can be configured individually. Here are the available configurations for each feature:

#### Cursor Feature

```typescript
interface CursorFeatureConfig {
  color?: string | false // Custom cursor color
  width?: number // Cursor width in pixels
  virtual?: boolean // Enable/disable virtual cursor
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Cursor]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Cursor]: {
      color: '#ff0000',
      width: 2,
      virtual: true,
    },
  },
}
```

#### ListItem Feature

```typescript
interface ListItemFeatureConfig {
  bulletIcon?: string // Custom bullet list icon
  checkBoxCheckedIcon?: string // Custom checked checkbox icon
  checkBoxUncheckedIcon?: string // Custom unchecked checkbox icon
  // Numbering style for each level of nested ordered lists. The styles repeat
  // for deeper levels. Default: ['decimal', 'lower-alpha', 'lower-roman'],
  // which shows 1. → a. → i. Use ['decimal'] to number every level with digits.
  // Display only: the markdown output keeps decimal numbers.
  orderedListMarkers?: Array<
    'decimal' | 'lower-alpha' | 'upper-alpha' | 'lower-roman' | 'upper-roman'
  >
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.ListItem]: true,
  },
  featureConfigs: {
    [Crepe.Feature.ListItem]: {
      bulletIcon: customBulletIcon,
      checkBoxCheckedIcon: customCheckedIcon,
      checkBoxUncheckedIcon: customUncheckedIcon,
    },
  },
}
```

#### LinkTooltip Feature

```typescript
interface LinkTooltipFeatureConfig {
  linkIcon?: string // Custom link icon
  editButton?: string // Custom edit button icon
  removeButton?: string // Custom remove button icon
  confirmButton?: string // Custom confirm button icon
  inputPlaceholder?: string // Placeholder text for link input

  // Accessible names, for localization. Each defaults to its English label.
  copyLabel?: string // Default: 'Copy link'
  editLabel?: string // Default: 'Edit link'
  removeLabel?: string // Default: 'Remove link'
  confirmLabel?: string // Default: 'Confirm'
  onCopyLink?: (link: string) => void // Callback when link is copied
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.LinkTooltip]: true,
  },
  featureConfigs: {
    [Crepe.Feature.LinkTooltip]: {
      inputPlaceholder: 'Enter URL...',
      onCopyLink: () => console.log('Link copied'),
    },
  },
}
```

#### ImageBlock Feature

```typescript
interface ImageBlockFeatureConfig {
  // Inline image configuration
  inlineUploadButton?: string
  inlineImageIcon?: string
  inlineConfirmButton?: string
  inlineUploadPlaceholderText?: string
  inlineOnUpload?: (file: File) => Promise<string>

  // Block image configuration
  blockUploadButton?: string
  blockImageIcon?: string
  blockCaptionIcon?: string
  blockConfirmButton?: string
  blockCaptionPlaceholderText?: string
  blockUploadPlaceholderText?: string
  blockOnUpload?: (file: File) => Promise<string>
  // `false` hides the resize handle and keeps the alt as plain text,
  // with no ratio in it. Defaults to `true`.
  resizable?: boolean

  // Common configuration
  onUpload?: (file: File) => Promise<string>
  proxyDomURL?: string
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.ImageBlock]: true,
  },
  featureConfigs: {
    [Crepe.Feature.ImageBlock]: {
      inlineUploadButton: 'Upload Image',
      blockCaptionPlaceholderText: 'Add image caption...',
      onUpload: async (file) => {
        // Handle file upload
        return 'https://example.com/image.jpg'
      },
    },
  },
}
```

> **Note**: The `onUpload` callback is used for both the click-to-upload button and drag-and-drop file uploads.
> Crepe has a built-in upload plugin (`@milkdown/plugin-upload`) that handles drag-and-drop and paste image uploads.
> When the `ImageBlock` feature is enabled, the upload plugin will use the `onUpload` from the image block configuration to process files and create `image-block` nodes.
> If no custom `onUpload` is provided, files will be converted to local blob URLs by default.

#### BlockEdit Feature

```typescript
interface BlockEditFeatureConfig {
  // Block handle icons
  handleAddIcon?: string
  handleDragIcon?: string

  // Accessible name of the button that adds a block, for localization
  handleAddLabel?: string // Default: 'Add block'

  // Block handle configuration
  blockHandle?: {
    // A function to determine whether the block handle should be shown.
    shouldShow?: (view: EditorView) => boolean
    // A function to configure the offset of the block handle.
    getOffset?: (deriveContext: DeriveContext) => {
      mainAxis?: number
      crossAxis?: number
    }
    // A function to get the position of the block handle.
    getPosition?: (deriveContext: DeriveContext) => DOMRect
    // A function to get the placement of the block handle.
    getPlacement?: (
      deriveContext: DeriveContext
    ) => 'top' | 'bottom' | 'left' | 'right'
    // An array of floating-ui middlewares.
    middleware?: unknown[]
    // Additional options for floating-ui.
    floatingUIOptions?: unknown
    // The root element for the block handle.
    root?: HTMLElement
  }

  // Menu configuration
  buildMenu?: (builder: GroupBuilder<SlashMenuItem>) => void
  // Render the slash menu with the UI of the host, see below.
  renderMenu?: (context: SlashMenuRenderContext) => SlashMenuRenderer

  // Text group configuration
  textGroup?: {
    label?: string
    text?: {
      label?: string
      icon?: string
    } | null
    h1?: {
      label?: string
      icon?: string
    } | null
    h2?: {
      label?: string
      icon?: string
    } | null
    h3?: {
      label?: string
      icon?: string
    } | null
    h4?: {
      label?: string
      icon?: string
    } | null
    h5?: {
      label?: string
      icon?: string
    } | null
    h6?: {
      label?: string
      icon?: string
    } | null
    quote?: {
      label?: string
      icon?: string
    } | null
    divider?: {
      label?: string
      icon?: string
    } | null
  } | null

  // List group configuration
  listGroup?: {
    label?: string
    bulletList?: {
      label?: string
      icon?: string
    } | null
    orderedList?: {
      label?: string
      icon?: string
    } | null
    taskList?: {
      label?: string
      icon?: string
    } | null
  } | null

  // Advanced group configuration
  advancedGroup?: {
    label?: string
    image?: {
      label?: string
      icon?: string
    } | null
    codeBlock?: {
      label?: string
      icon?: string
    } | null
    table?: {
      label?: string
      icon?: string
    } | null
    math?: {
      label?: string
      icon?: string
    } | null
    // Adds a frontmatter. It is there when the Frontmatter feature is on
    // and the document has no frontmatter yet.
    frontmatter?: {
      label?: string
      icon?: string
    } | null
  } | null

  // The group of the MDX components. It is there when the Mdx feature is
  // on and has components.
  componentGroup?: {
    label?: string // Default: 'Components'
  } | null
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.BlockEdit]: true,
  },
  featureConfigs: {
    [Crepe.Feature.BlockEdit]: {
      handleAddIcon: customAddIcon,
      handleDragIcon: customDragIcon,
      blockHandle: {
        getPlacement: () => 'left-start',
      },
      textGroup: {
        label: 'Text Blocks',
        text: {
          label: 'Normal Text',
          icon: customTextIcon,
        },
        h1: {
          label: 'Heading 1',
          icon: customH1Icon,
        },
        h2: null,
        h3: null,
        h4: null,
        h5: null,
        h6: null,
      },
      listGroup: {
        label: 'Lists',
        bulletList: {
          label: 'Bullet List',
          icon: customBulletIcon,
        },
        orderedList: null,
        taskList: null,
      },
      advancedGroup: {
        label: 'Advanced',
        image: {
          label: 'Image',
          icon: customImageIcon,
        },
        codeBlock: null,
        table: null,
        math: null,
        diagram: null,
      },
      buildMenu: (builder) => {
        // Custom menu building logic
      },
    },
  },
}
```

> **Note**: Setting any group or item to `null` will prevent it from being displayed in the menu. This is useful for customizing which options are available to users. For example, setting `h2: null` will hide the H2 heading option, and setting `textGroup: null` will hide the entire text group.

When the [Mdx feature](#mdx-feature) is on, the menu has a group with the key `component` and an item for each component, in the order of the config. An item shows the `label` and the `icon` of the component, or its name and a default icon. It inserts the component with `insertMdxJsxCommand`, so `content` says where it goes. Set `componentGroup` to `null` to hide the group, or change it in `buildMenu`.

##### Rendering the slash menu yourself

With `renderMenu`, the host draws the slash menu with its own framework,
in place of the menu of Crepe. Crepe still decides when the menu opens,
where it is, and which items it has: `buildMenu` and the group
configuration apply as before. The host renders into `container`, and
gets a new state every time the menu opens, closes or is filtered.

```typescript
import type {
  SlashMenuRenderContext,
  SlashMenuState,
} from '@milkdown/crepe/feature/block-edit'

const config: CrepeConfig = {
  featureConfigs: {
    [Crepe.Feature.BlockEdit]: {
      renderMenu: ({ container, run, hide }: SlashMenuRenderContext) => {
        let state: SlashMenuState | undefined
        let active = 0

        const render = () => {
          container.replaceChildren(
            ...(state?.groups ?? []).flatMap((group) =>
              group.items.map((item) => {
                const button = document.createElement('button')
                button.textContent = item.label
                button.classList.toggle('active', item.index === active)
                // Keep the focus in the editor.
                button.onpointerdown = (event) => event.preventDefault()
                button.onclick = () => run(item)
                return button
              })
            )
          )
        }

        // The editor keeps the focus while the menu is open, so the keys
        // are read from the window.
        const onKeydown = (event: KeyboardEvent) => {
          if (!state?.show) return
          const items = state.groups.flatMap((group) => group.items)
          if (event.key === 'ArrowDown')
            active = Math.min(active + 1, items.length - 1)
          else if (event.key === 'ArrowUp') active = Math.max(active - 1, 0)
          else if (event.key === 'Enter') run(items[active]!)
          else if (event.key === 'Escape') hide()
          else return
          event.preventDefault()
          render()
        }
        window.addEventListener('keydown', onKeydown, { capture: true })

        return {
          update: (next) => {
            state = next
            active = Math.min(active, Math.max(next.size - 1, 0))
            render()
          },
          destroy: () =>
            window.removeEventListener('keydown', onKeydown, { capture: true }),
        }
      },
    },
  },
}
```

#### Toolbar Feature

```typescript
interface ToolbarFeatureConfig {
  boldIcon?: string
  codeIcon?: string
  italicIcon?: string
  linkIcon?: string
  strikethroughIcon?: string
  latexIcon?: string
  footnoteIcon?: string
  aiIcon?: string // Override only the toolbar's AI button (only renders when AI is enabled and a provider is configured)
  commentIcon?: string // The comment button (only renders when the Comment feature is enabled)
  // Accessible names, for localization. Each defaults to its English label.
  boldLabel?: string
  codeLabel?: string
  italicLabel?: string
  linkLabel?: string
  strikethroughLabel?: string
  latexLabel?: string
  footnoteLabel?: string
  aiLabel?: string
  commentLabel?: string
  buildToolbar?: (builder: GroupBuilder<ToolbarItem>) => void
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Toolbar]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Toolbar]: {
      boldIcon: customBoldIcon,
      italicIcon: customItalicIcon,
      boldLabel: 'Fett',
      buildToolbar: (builder) => {
        // Custom toolbar building logic
      },
    },
  },
}
```

Each toolbar button is rendered with an accessible name and a stable key:

```typescript
type ToolbarItem = {
  active: (ctx: Ctx) => boolean
  icon: string
  label?: string // title + aria-label
  keymap?: KeymapRef // where the shortcut is bound; both fields below derive from it
  shortcut?: string // display only, appended to the title
  ariaKeyshortcuts?: string // aria-keyshortcuts, in ARIA grammar
}
```

`label` is what gives the button a name — its only other content is an SVG.

A shortcut has two readers. `shortcut` is what a human reads in the tooltip, so
it is `⌘B` or `Ctrl+B`. `ariaKeyshortcuts` goes into the `aria-keyshortcuts`
attribute, which has a defined grammar: `+`-joined modifiers from `Alt`,
`Control`, `Shift`, `Meta` and `AltGraph`, plus a `KeyboardEvent.key` value.
Display glyphs and the abbreviation `Ctrl` are both invalid there, so one field
cannot serve both.

You should not spell either by hand. A shortcut is bound in exactly one place —
its keymap — so point the item at that keymap with `keymap` and both strings are
derived for you, per platform, and stay correct when the host rebinds the key.
The built-in formatting buttons already do this, and a custom button for a
command that has a keymap does the same:

```typescript
import { keymapRef } from '@milkdown/crepe/feature/toolbar'
import { strongKeymap } from '@milkdown/kit/preset/commonmark'

// A second entry for an existing command reuses the one binding — no need to
// re-spell ⌘B here or anywhere else it appears.
builder.addGroup('custom', 'Custom').addItem('bold', {
  icon: boldIcon,
  label: 'Bold',
  keymap: keymapRef(strongKeymap.key, 'ToggleBold'),
  active: (ctx) => isBoldActive(ctx),
  onRun: (ctx) => toggleBold(ctx),
})
```

`shortcut` / `ariaKeyshortcuts`, when set explicitly, win over the derived
values — the escape hatch for a shortcut that is not backed by a milkdown
keymap:

```typescript
builder.addGroup('custom', 'Custom').addItem('highlight', {
  icon: highlightIcon,
  label: 'Highlight',
  shortcut: isMac ? '⌘⇧H' : 'Ctrl+Shift+H', // shown to the user
  ariaKeyshortcuts: isMac ? 'Meta+Shift+H' : 'Control+Shift+H', // for AT
  active: (ctx) => isHighlightActive(ctx),
  onRun: (ctx) => toggleHighlight(ctx),
})
```

Buttons also carry `data-toolbar-item="<key>"`, so consumers can target a
specific one without relying on its position.

#### TopBar Feature

A fixed toolbar at the top of the editor with heading selector, formatting buttons, insert actions, and block commands. Unlike the Toolbar feature (which appears as a floating tooltip on text selection), the TopBar is always visible. This feature is **disabled by default**.

```typescript
interface TopBarFeatureConfig {
  // Heading selector options
  headingOptions?: HeadingOption[]

  // Icon overrides
  boldIcon?: string
  italicIcon?: string
  strikethroughIcon?: string
  codeIcon?: string
  linkIcon?: string
  imageIcon?: string
  tableIcon?: string
  footnoteIcon?: string
  codeBlockIcon?: string
  mathIcon?: string
  diagramIcon?: string
  quoteIcon?: string
  hrIcon?: string
  bulletListIcon?: string
  orderedListIcon?: string
  taskListIcon?: string
  chevronDownIcon?: string

  // Accessible names (rendered as `title` and `aria-label`).
  // Each defaults to its English label, e.g. 'Bold', 'Bullet list'.
  boldLabel?: string
  italicLabel?: string
  strikethroughLabel?: string
  codeLabel?: string
  bulletListLabel?: string
  orderedListLabel?: string
  taskListLabel?: string
  linkLabel?: string
  imageLabel?: string
  tableLabel?: string
  footnoteLabel?: string
  codeBlockLabel?: string
  mathLabel?: string
  diagramLabel?: string
  quoteLabel?: string
  hrLabel?: string

  // Custom toolbar building
  buildTopBar?: (builder: GroupBuilder<TopBarItem>) => void
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.TopBar]: true,
  },
  featureConfigs: {
    [Crepe.Feature.TopBar]: {
      // Customize heading options
      headingOptions: [
        { label: 'Text', level: null },
        { label: 'H1', level: 1 },
        { label: 'H2', level: 2 },
        { label: 'H3', level: 3 },
      ],
    },
  },
}
```

The TopBar supports configurable dropdown selectors. The heading selector is built-in, but you can add custom dropdowns via `buildTopBar`:

```typescript
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.TopBar]: true,
  },
  featureConfigs: {
    [Crepe.Feature.TopBar]: {
      buildTopBar: (builder) => {
        builder.addGroup('custom', 'Custom').addItem('font-size', {
          icon: '',
          active: () => false,
          selector: {
            chevronIcon: '<svg>...</svg>',
            activeLabel: (ctx) => '16px',
            options: [
              {
                label: '12px',
                onSelect: (ctx) => {
                  /* set font size */
                },
              },
              {
                label: '14px',
                onSelect: (ctx) => {
                  /* set font size */
                },
              },
              {
                label: '16px',
                onSelect: (ctx) => {
                  /* set font size */
                },
              },
            ],
          },
        })
      },
    },
  },
}
```

An item added with `buildTopBar` takes a `label`, its accessible name, and an optional `disabled` check. A disabled item renders as a disabled button. Both checks run again on every editor update:

```typescript
builder.getGroup('insert').addItem('signature', {
  icon: signatureIcon,
  label: 'Insert signature',
  active: () => false,
  disabled: (ctx) => !ctx.get(editorViewCtx).state.selection.empty,
  onRun: (ctx) => {
    /* insert the signature */
  },
})
```

The default toolbar groups are:

1. **Heading** - Dropdown selector for Paragraph/H1-H6
2. **Formatting** - Bold, Italic, Strikethrough, Inline Code
3. **List** - Bullet list, Ordered list, Task list
4. **Insert** - Link, Image, Table
5. **Block** - Code block, Math (LaTeX)
6. **More** - Quote, Horizontal rule

#### CodeMirror Feature

```typescript
interface CodeMirrorFeatureConfig {
  extensions?: Extension[] // Custom CodeMirror extensions
  languages?: LanguageDescription[] // Available languages
  theme?: Extension | ((name: string | undefined) => Extension) // CodeMirror theme

  // UI customization
  expandIcon?: string
  searchIcon?: string
  clearSearchIcon?: string
  searchPlaceholder?: string
  noResultText?: string
  noLanguageText?: string // Language button of a block with no language, default: 'Text'

  // Copy button customization
  copyIcon?: string // Custom copy button icon
  copyText?: string // Custom copy button text
  onCopy?: (content: string) => void // Callback when code is copied

  // Rendering customization
  renderLanguage?: (language: string, selected: boolean) => string
  renderPreview?: (
    language: string,
    content: string
  ) => string | HTMLElement | null
  previewToggleIcon?: (previewOnlyMode: boolean) => string
  previewToggleText?: (previewOnlyMode: boolean) => string
  previewLabel?: () => string
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.CodeMirror]: true,
  },
  featureConfigs: {
    [Crepe.Feature.CodeMirror]: {
      searchPlaceholder: 'Search programming language...',
      noResultText: 'No matching language found',
      theme: oneDark, // Import from @codemirror/theme-one-dark
    },
  },
}
```

It's also possible to configure the language list and theme:

```typescript
import { markdown } from '@codemirror/lang-markdown'
import { LanguageDescription } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'

const config: CrepeConfig = {
  features: {
    [Crepe.Feature.CodeMirror]: true,
  },
  featureConfigs: {
    [Crepe.Feature.CodeMirror]: {
      theme: oneDark,
      languages: [
        // Only load markdown language
        LanguageDescription.of({
          name: 'Markdown',
          extensions: ['md', 'markdown'],
          load() {
            return import('@codemirror/lang-markdown').then((m) => m.markdown())
          },
        }),
      ],
    },
  },
}
```

To learn which languages are available, you can refer to the [CodeMirror language data](https://github.com/codemirror/language-data).

To switch the theme after the editor is created, e.g. when the page switches between light and dark mode, use `setCodeMirrorTheme`. Pass `[]` to drop the theme.

```typescript
import { oneDark } from '@codemirror/theme-one-dark'
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror'

crepe.editor.action(setCodeMirrorTheme(isDark ? oneDark : []))
```

To make the code blocks follow the [theme of the editor](#switching-themes), pass a function as `theme`. It gets the name of the theme when the editor is created, and again each time `setTheme` changes it. It gets `undefined` when the editor has no theme.

```typescript
import { oneDark } from '@codemirror/theme-one-dark'

const crepe = new Crepe({
  theme: 'nord',
  featureConfigs: {
    [Crepe.Feature.CodeMirror]: {
      theme: (name) => (name?.endsWith('-dark') ? oneDark : []),
    },
  },
})
```

With a function, the next change of the theme of the editor replaces a theme that `setCodeMirrorTheme` set. A `setTheme` with the name that the editor has already does not change it. A theme that is an extension does not change with `setTheme`.

The CodeMirror theme colors the code editor, including its background, gutters and panels. `Crepe` uses `oneDark` by default. Without a theme, the editor, its gutters and its panels use `--crepe-color-surface` as the background, and panel text uses `--crepe-color-on-surface`. A theme that isn't dark gets these colors for the parts it leaves unset. A dark theme gets CodeMirror's own dark colors there.

#### Latex Feature

```typescript
interface LatexFeatureConfig {
  katexOptions?: KatexOptions // KaTeX rendering options
  inlineEditConfirm?: string // Custom confirm icon for inline math
  inlineEditConfirmLabel?: string // Name of the confirm button for inline math
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Latex]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Latex]: {
      katexOptions: {
        throwOnError: false,
        displayMode: true,
      },
    },
  },
}
```

#### Mermaid Feature

Draw a [Mermaid](https://mermaid.js.org/) diagram in a code block with the language `mermaid`. The feature is off by default. It needs the CodeMirror feature.

```typescript
interface MermaidFeatureConfig {
  // The config of Mermaid for each diagram, such as `theme`,
  // `themeVariables` or `securityLevel`.
  mermaidConfig?: InitializeConfig
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Mermaid]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Mermaid]: {
      mermaidConfig: { securityLevel: 'strict' },
    },
  },
}
```

The diagram shows in the preview of the code block, below the code. It is drawn again when the code changes. When the code is not valid, the preview shows the error of Mermaid.

Mermaid is large. The feature loads it with a dynamic `import('mermaid')` at the first diagram, so a bundler puts it in a chunk of its own, and a document with no diagram does not load it.

The slash menu has a `Diagram` item, and the top bar has one when it is on. They add an empty `mermaid` code block. The language picker lists `Mermaid`, unless the `languages` of the CodeMirror feature already have a language with the alias `mermaid`.

The code of a diagram is highlighted by the language service of Mermaid (`@mermaid-js/language-service`). It uses the parser that draws the diagram, so it knows every type of diagram, and it tells a node from the text of its label. The colors come from the CodeMirror theme. The service is loaded at the first diagram, and the support of each type of diagram when a block first has that type. Until then, a simple highlighter marks the comments, the keywords and the arrows.

When `mermaidConfig` sets no `theme`, the diagram uses the `base` theme of Mermaid, and the Crepe theme sets its colors from the `--crepe-color-*` variables. So a diagram follows the Crepe theme, also a dark one, and it changes with the theme without a new render. Set `theme` to use a theme of Mermaid instead. To change only some colors, set the `--mermaid-*` variables on `.milkdown-mermaid-themed`:

```css
.milkdown .milkdown-mermaid-themed {
  --mermaid-primaryColor: #e8f0fe;
  --mermaid-lineColor: #5f6368;
}
```

#### Emoji Feature

Replace emoji shortcodes, such as `:smile:`, with emoji characters. It uses the plugin of `@milkdown/kit/plugin/emoji`. See [@milkdown/plugin-emoji](./plugin-emoji.md) for the names.

```typescript
interface EmojiFeatureConfig {
  // Replace the shortcodes in the markdown that the editor reads, also in
  // plain text that is pasted. Default: true
  parse?: boolean
  // Show a list of suggestions after a `:`. Default: true
  suggestion?: boolean
  // Find the emoji for the text typed after the `:`. The list shows the
  // first 8. Default: `searchEmoji` of `@milkdown/kit/plugin/emoji`
  search?: (keyword: string) => EmojiSuggestion[]
}

// Example:
const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Emoji]: true,
  },
}
```

This feature is **disabled by default**, because it can change text that is not meant as a shortcode. A shortcode is replaced also inside a word, so `a:b:c` becomes `a🅱️c` and `http://a.com/:id:/x` becomes `http://a.com/🆔/x`. The editor writes the emoji character to the markdown, not the shortcode. Set `parse` to `false` to keep the text of the documents: then only a shortcode that the user types is replaced.

Code and math are not changed.

##### The list of suggestions

The list opens under the cursor when the user types a `:` and two more characters, such as `:sm`. More text filters the emoji by their names and tags.

- `ArrowDown` and `ArrowUp` move in the list.
- `Enter`, `Tab` or a click replaces the typed text with the emoji.
- `Escape` closes the list. It does not open again for the same `:`.

The list does not open in code, after a letter or a digit such as in `10:30`, after another `:`, or in a block that starts with `/`, where the slash menu can be open.

The names and the tags are in English. To search in another language, give a `search` function. This example adds the Chinese data of [emojibase-data](https://emojibase.dev/). `search` is synchronous, so the example loads the data at the first call, and uses `searchEmoji` until the data is there:

```typescript
import { searchEmoji, type EmojiSuggestion } from '@milkdown/kit/plugin/emoji'

type Entry = { unicode: string; label: string; tags?: string[] }
let entries: Entry[] | undefined
let loading: Promise<void> | undefined

function search(keyword: string): EmojiSuggestion[] {
  loading ??= import('emojibase-data/zh/compact.json').then((data) => {
    entries = data.default
  })
  const found = (entries ?? [])
    .filter(({ label, tags = [] }) =>
      [label, ...tags].some((text) => text.includes(keyword))
    )
    .map(({ unicode, label }) => ({ emoji: unicode, name: label }))
  return [...found, ...searchEmoji(keyword)]
}
```

With `CrepeBuilder`, add the feature with `emoji` from `@milkdown/crepe/feature/emoji`, and its styles with `@milkdown/crepe/theme/common/emoji.css`.

#### Mdx Feature

Read and write [MDX](https://mdxjs.com/): JSX components, `import` and `export` statements, and expressions in braces. It uses the plugin of `@milkdown/kit/plugin/mdx`. See [@milkdown/plugin-mdx](./plugin-mdx.md) for the nodes, the views and the commands.

This feature is **disabled by default**. MDX is not markdown, and with this feature on, Crepe reads every document as MDX:

- HTML is read as JSX. A tag that is not closed, such as `<br>`, is an error.
- `{` and `<` are syntax. The editor escapes them in the text it writes.
- Autolinks such as `<https://example.com>` and indented code are not read.
- Text that is not valid MDX is kept as it is, in a block that shows the error.

Turn it on only for documents that are MDX.

```typescript
import type { MdxComponentSpec } from '@milkdown/crepe/feature/mdx'

interface MdxFeatureConfig {
  // The components that the editor knows, by name.
  components?: Record<string, MdxComponentSpec>
  // The view of a component that is not in `components`.
  fallback?: MdxComponentRender
  // The message of a piece that is not valid MDX.
  formatMessage?: (error: MdxInvalidError) => string
  // The icon and the texts of the panel for the props of an element.
  propsPanel?: {
    editIcon?: string // The icon of the button that opens the form
    editLabel?: string // Default: 'Edit props'
    invalidText?: string // Default: 'This expression is not valid.'
    placeText?: string // Default: 'This value does not fit where the element is.'
    requiredText?: string // Default: 'This prop is required.'
    mismatchText?: string // Default: 'This value does not fit the type. It is kept as written.'
  }
  // The texts of the code editors. Used only with the CodeMirror feature.
  codeEditor?: {
    esmLabel?: string // Default: 'import / export'
    expressionLabel?: string // Default: 'Expression', for assistive technology
    invalidLabel?: string // Default: 'Invalid MDX', for assistive technology
  }
  // The icon and the texts of the tooltip for an expression in a line.
  expressionTooltip?: {
    confirmIcon?: string // The icon of the button that writes the expression
    confirmLabel?: string // Default: 'Confirm'
    invalidText?: string // Default: 'This expression is not valid.'
  }
}

const Callout: MdxComponentSpec = {
  content: 'block',
  label: 'Callout',
  props: {
    type: { type: 'enum', options: ['info', 'warning'], default: 'info' },
  },
}

const Chart: MdxComponentSpec = { content: 'none' }

const crepe = new Crepe({
  features: {
    [Crepe.Feature.Mdx]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Mdx]: {
      components: { Callout, Chart },
    },
  },
})
```

The components are added to `mdxComponentsConfig`, and the slash menu lists them in the "Components" group. A component without `render` is shown with its tag and its content. The editor never runs the code of a document.

##### The props panel

When the selection is in an element of a component that has `props`, or the element is selected, a small bar shows at the top end corner of the element. It has the label of the component and a button that opens a form for the props. The closest element wins, so in an element that is in another one, the bar is for the inner one. A component that is not in `components`, or that has no `props`, has no bar, and neither has an editor that is read-only.

The bar does not take the focus, so typing goes on in the element. The form has one field for each prop, in the order of `props`, with the `label` of the prop or its name:

| Type         | Field        | Written as                                 |
| ------------ | ------------ | ------------------------------------------ |
| `string`     | text input   | `title="Hello"`                            |
| `number`     | number input | `count={3}`                                |
| `boolean`    | checkbox     | `open` when checked, nothing when not      |
| `enum`       | select       | `tone="info"`                              |
| `expression` | text input   | `onClick={() => go()}`, without the braces |

- A text field is written when it loses the focus and on `Enter`. A checkbox and a select are written at once. Each change is one step of the history.
- An empty field takes the attribute out. A `required` string keeps an empty string, and a `required` number or expression stays as it was, and the field shows that it is required. A `required` enum has no empty choice.
- When the attribute is not there, the `default` of the prop is shown as a placeholder. It is not written.
- An expression is checked with the parser of the editor before it is written. One that is not valid, such as `a +`, is not written, and the field shows that it is not valid.
- A value is also checked against the place of the element in the document, and one that does not fit is not written. An element in a line of text can not have a value with an empty line in it, one in a heading or in a table can not have a value with lines, and one in a table can not have a `|` in an expression. The markdown would not be read back as the same document. `isValidMdxExpression` from `@milkdown/crepe/feature/mdx` does this check.
- A value that does not fit the type, such as `title={t('x')}` for a `string` prop, is kept as it is. Its field shows its source, as an expression, until it is changed. A literal that fits the type, such as `"x"` for a `string` prop, is then written the way of the type.
- The attributes that are not in `props`, and the spreads, stay as they are.
- `Escape` closes the form and gives the focus back to the editor.

With `propsPanel`, change the icon and the texts of the panel, for example to put them in the language of the app:

```typescript
const crepe = new Crepe({
  features: { [Crepe.Feature.Mdx]: true },
  featureConfigs: {
    [Crepe.Feature.Mdx]: {
      components: { Callout },
      propsPanel: {
        editLabel: 'Component settings',
        invalidText: 'Check the code of this value.',
      },
    },
  },
})
```

##### The code editors

When the CodeMirror feature is on too, which it is by default, the code of MDX is edited in CodeMirror, like a code block:

- `import` and `export` statements, with a label above them.
- An expression in braces on its own between blocks, such as `{props.footer}`. The braces are shown around the editor, and are not part of the text you edit.
- Text that is not valid MDX, with the message of the parser above it.

The editors get the extensions and the theme of the CodeMirror feature, and follow `setCodeMirrorTheme`. Statements and expressions are highlighted as JSX, or as JavaScript, when that language is in the `languages` of the CodeMirror feature. The language is loaded when the first editor needs it. Without it, there is no highlighting. Text that is not valid MDX has no highlighting.

The keys work as in a code block. The arrow keys leave an editor at its first and last line, `Mod-Enter` leaves it downward with a new paragraph, and undo and redo go to the history of the editor. `Backspace` in an empty editor removes it. A statement with no text is not written to the markdown. An editor is created when it comes close to the screen, so a document with many of them stays fast.

Text that is not valid MDX becomes MDX again once it is valid and the cursor leaves it, or the focus leaves the editor. It does not change while you type in it, as it does without CodeMirror. See `upgradeWhileTyping` of `mdxInvalidConfig` in [@milkdown/plugin-mdx](./plugin-mdx.md).

When the CodeMirror feature is off, these nodes are plain text blocks, and there is no error.

With `codeEditor`, change the texts of the editors:

```typescript
const crepe = new Crepe({
  features: { [Crepe.Feature.Mdx]: true },
  featureConfigs: {
    [Crepe.Feature.Mdx]: {
      codeEditor: {
        esmLabel: 'Imports',
        expressionLabel: 'JavaScript expression',
      },
    },
  },
})
```

##### The expression tooltip

An expression in a line of text, such as `{1 + 1}`, is one piece of the text. A click on it selects it, and a tooltip opens below it with an editor that holds the expression without its braces. It works like the tooltip of inline math in the Latex feature:

- `Enter` or the confirm button writes the expression and gives the focus back to the editor. The expression stays selected. Each write is one step of the history, and an expression that did not change writes nothing.
- The expression is checked with the parser of the editor before it is written, as in the props panel. One that is not valid, such as `a +`, is not written. It stays in the tooltip, which shows `invalidText` and marks the editor as invalid for assistive technology. The mark goes away when you type.
- An empty expression is valid, and is written as `{}`.
- Type the expression without its braces. Braces that you type are part of the expression: `{a}` is written as `{{a}}`, which is an object in JavaScript.
- `Escape` closes the tooltip without writing and gives the focus back to the editor, with the expression still selected. A click on the expression opens the tooltip again.

The tooltip does not show in an editor that is read-only.

With `expressionTooltip`, change the icon and the texts of the tooltip:

```typescript
const crepe = new Crepe({
  features: { [Crepe.Feature.Mdx]: true },
  featureConfigs: {
    [Crepe.Feature.Mdx]: {
      expressionTooltip: {
        confirmLabel: 'Apply',
        invalidText: 'Check the code of this expression.',
      },
    },
  },
})
```

With `CrepeBuilder`, add the feature with `mdx` from `@milkdown/crepe/feature/mdx`, and its styles with `@milkdown/crepe/theme/common/mdx.css`. Add the CodeMirror feature too to get the code editors.

#### Frontmatter Feature

Read and write the frontmatter of a document: the YAML between the `---` fences at its start. It uses the plugin of `@milkdown/kit/plugin/frontmatter`. See [@milkdown/plugin-frontmatter](./plugin-frontmatter.md) for the node, the commands and `getFrontmatter`.

This feature is **enabled by default**. Without it, the fences are thematic breaks and the YAML is text, so the frontmatter is lost when the document is written. Disable it when your documents can start with a thematic break that is followed by another `---` line later: with the feature on, the editor reads the text between them as a frontmatter, as GitHub does.

```typescript
interface FrontmatterFeatureConfig {
  // The formats that the editor reads. The first one is the format of a
  // new frontmatter. Default: ['yaml']
  formats?: Array<'yaml' | 'toml'>
  // The label above the frontmatter, and the name of its table.
  // Default: the 'block.frontmatter' text of the locale, 'Frontmatter'
  label?: string
  // The view that a YAML frontmatter shows first: 'properties' (a table)
  // or 'source'. Default: 'properties'
  defaultView?: 'properties' | 'source'
}

const crepe = new Crepe({
  featureConfigs: {
    [Crepe.Feature.Frontmatter]: {
      formats: ['yaml', 'toml'],
      defaultView: 'source',
    },
  },
})
```

The frontmatter is a block at the start of the document. The document keeps its text as it is. Read it with `getFrontmatter` and change it with `setFrontmatterCommand`, both from `@milkdown/kit/plugin/frontmatter`.

- To add one, type `---` in the first paragraph of a document that has no frontmatter, or use the "Frontmatter" item of the slash menu. The item is not there when the document has a frontmatter. It is one step of the history, and it removes the empty block of the slash.
- The frontmatter has no block handle: it cannot move.

##### The table and the source

A YAML frontmatter has two views. The **table** shows one row for each property: a handle that moves it, a button with the icon of its type, its key, a field for its value and a button that removes it. A button under the rows adds a property. The **source** shows the text. The button at the right of the header switches between them. The editor keeps the view of each frontmatter while it is open; the view is not in the document. A TOML frontmatter has only the source, and no button.

The table shows these types:

| Type     | YAML                                                 | Field                                                 |
| -------- | ---------------------------------------------------- | ----------------------------------------------------- |
| Text     | a string, `null` or an empty value, a block scalar   | a text box. `Shift-Enter` makes a line                |
| Number   | an integer or a float                                | a number field                                        |
| Checkbox | `true` or `false`                                    | a checkbox                                            |
| Date     | a plain `2026-01-15`                                 | a date field                                          |
| Datetime | a plain `2026-01-15T09:30`. With a time zone, a text | a date and time field                                 |
| List     | a list of strings, numbers, booleans or nulls        | an item for each value, a remove button, an add field |

The table cannot show some YAML. Then the frontmatter shows the source, and the header tells why: an error in the YAML, a key that is there more than once, more than one document, a root that is not a map, a key that is not text, a value that is a map, a list with lists or maps in it, an anchor, an alias, a tag, or a value that has no field, such as `.inf` or an item of a list with lines. The button is disabled until the text can show as a table again. When it can, the table shows again, but not while the source has the focus: the view does not change under your caret. It changes when the focus leaves the source, or at once for a change from elsewhere, such as `setMarkdown`, an undo or a collaborator. A source that you chose with the button stays. An empty frontmatter is an empty table, with only the button that adds a property.

The table changes the values, adds, removes, renames and moves properties, and changes their types. The items of a list do not move in the table: use the source.

- **Add**: the "Add property" button shows a row with a field for the name, with the focus, and a button for the type, which is Text first. `Enter` or `Tab` adds the property with one change, and the focus goes to its value. When the focus leaves the name for another place, the property is added too, and the focus stays where it went. `Escape`, also on the button of the type, or an empty name adds nothing. Spaces at the ends of the name go. A name that another property has, or a name of more than 1024 characters, shows an error, and nothing is written.
- **Rename**: click the key, or press `Enter` or `F2` on it. The key becomes a field. `Enter` writes the new name, and the focus goes back to the key. `Tab` writes it, and the focus goes to the value. When the focus leaves the field for another place, the new name is written too, and the focus stays where it went. `Escape` keeps the old name. An empty name shows an error on `Enter`, and keeps the old name on `Tab` and when the focus leaves. A name that another property has shows an error. The same name writes nothing.
- **Type**: the button of the type opens a menu of the six types, with the current one checked. The arrow keys, `Home` and `End` move in the menu, `Enter` chooses, and `Escape` closes it, also right after it opens. In a new row, `Escape` closes the menu first, and then drops the property.
- **Remove**: the button at the end of the row removes the property. The focus goes to the key of the next row, or of the row before it, or to the "Add property" button.
- **Move**: drag the handle at the start of the row, with the mouse, a pen or a finger. A line shows where the row goes, and a small copy of the key follows the pointer. Near the top or the bottom of the area that scrolls, the area scrolls. `Escape` cancels the drag, and a drop at the same place writes nothing. The handle shows on the row under the pointer or with the focus, and always on a touch screen. Its area for a press is 24px wide. A long press on it opens no menu. With the focus on the handle, `Alt-ArrowUp` and `Alt-ArrowDown` move the row by one place, and the focus stays on its handle. Each of these moves is one step of the history. Or press `Space` or `Enter` to pick the row up, `ArrowUp` and `ArrowDown` to choose its place, and `Space` or `Enter` to drop it: the drop is one step of the history. The handle of a row that is picked up is pressed (`aria-pressed`). `Escape`, or a focus that leaves the handle, puts it back. A screen reader says each place, as "Moved title to position 2 of 5", and says when the row is first or last and cannot go further. A drag does not show the handle of blocks or the drop cursor of the editor.
- A move keeps the text that you typed and did not write yet, in its row and in the other rows, and a rename that is in progress. A press on a handle closes an open menu of types. A new property that has no name yet has no handle, and stays last. When the text changes elsewhere during a move, the move stays while its key is there, and goes to the place that it shows; a screen reader says the new place of a row that is picked up. When the key goes, when the source shows, when the editor becomes read-only or when the editor is destroyed, the move stops and writes nothing.
- When the table draws its rows again, for a move or for a change of the text from outside, a field that has the focus keeps it, with its text and its selection, and does not write. The focus of another editor on the page stays there.
- A change of a whole property that cannot be written exactly shows an error in its row, at the field of the name, the handle, the button of the type or the remove button. The table stays, the text does not change, and the name that you typed stays in its field.
- A screen reader says when a property is added, removed or moved.
- In a read-only editor, the table has no "Add property" button, no handles, no remove buttons and no menus of types, and the keys cannot be renamed. A field of a name that has text keeps it, disabled, until the editor is editable again.
- When the text changes elsewhere while you type a name or a menu is open, they stay while the key that they are for is still there. A new property stays.

- A text field, a number field and a date field write on `Enter` and when they lose the focus. `Escape` drops what you typed. A checkbox, and the add and remove of an item, write at once. An item with no text is removed.
- A value that does not fit its type, such as a date that is not complete or `3e` in a number field, shows an error and is not written. The field keeps it with the error. A blur, a press of the mouse in the body or new views do not write it, until you type in the field again.
- Each change is one step of the history. `Mod-z` and `Mod-Shift-z` in the table undo and redo the changes of the editor, unless the field has text that is not written yet: then they undo the typing in the field.
- A field writes the type that it shows. When you make a number, a date or a datetime field empty, the value is empty (`key:`), and the field keeps its type and the focus until the editor is closed: a new value in it is written with that type. The type stays through an undo and a redo, and goes to the new key of a rename. The editor keeps the types of the last 100 keys that you made empty.
- A change of the text from elsewhere, such as an undo or a collaborator, shows in the table at once. A field that you edit keeps the focus and what you typed. When the value changed to another type, the field says so: `Enter` writes your text with the type of the field, and `Escape` shows the new value. The field that you edit wins for its own value. The other properties keep the change from elsewhere.
- Text that is not written yet is not lost when the views are drawn again, such as after `setLocale`: it is written once, after that. When the same update also changes the text of the frontmatter, the text that is not written is dropped, so that it does not go into a frontmatter that it is not for.
- In a read-only editor, the fields are disabled, and keep text that is not written yet. It is written when the editor is editable again. The button still shows the source.

A change in the table changes only the bytes of that value. The key, the spaces, the comments, the other values and the end of the lines stay as they are. The editor reads the YAML again after each change, and writes nothing if the result is not the change that you made. For a value, it then shows the source, with the reason. The editor also writes nothing that makes a new line start with `---` or `...`: some tools end the frontmatter at such a line.

- A text reads back as exactly what you typed. It keeps its quotes, or its block style (`|` or `>`) when the new text fits it. A text that YAML reads as another type, such as `true`, `1.0`, `2026-01-15` or `yes`, gets quotes. A text with one line break at its end gets double quotes, as `"text\n"`. New quotes are the ones that the frontmatter uses most, else double quotes. The comment of a block header stays after a value with quotes.
- A number is written in a form that YAML 1.1 readers also read as a number. An integer is in decimal, with no `+` and no leading zero, also when it was hexadecimal or octal. Integers of any size stay exact. A float is in decimal, as `1000` for `1e3` and `0.5` for `.5`, or with a `.` and a signed exponent when it is very large or very small, as `1.0e+21`.
- A datetime keeps its separator, and its seconds when it has them.
- An empty number, date or datetime is written as no value (`key:`), or as `null` in a flow map such as `{a: 1}`. An empty text is written as `""`.
- In a flow map or a flow list, a text with a `:` gets quotes: YAML 1.1 readers do not read a plain `:` there. A datetime must be plain to be a datetime, so a flow map cannot have one: the field shows an error, and nothing is written.
- A new item of a list is written in the style of the list, a flow `[a, b]` or a block of `-` lines. The first item of an empty `[]` makes a block list, unless the other lists of the frontmatter are flow lists, or a comment is after the `[]`. An item keeps its type: an item that was a number stays a number if the new text is one. When the last item of a block list goes, the list becomes `[]` after the key, and the comments stay.

The changes of whole properties follow these rules:

- A new property is a line after the lines of the last property, with the indentation of the keys. The comments and the blank lines at the end of the frontmatter stay after it. In a frontmatter with only comments, a blank line keeps it apart from them. The value is the empty value of its type: no value (`key:`) for a text, a number, a date and a datetime, `false` for a checkbox and `[]` for a list. A number, a date and a datetime with no value keep their type in the table while the editor is open. In a flow map, such as `{a: 1}`, the property goes after the last one, as `{a: 1, key}`.
- A key gets quotes when YAML, also YAML 1.1, would not read it as the same text, such as `a: b`, `#x`, ` x`, `true`, `1`, `null`, `yes`, or a key that starts with `---` or `...`. In a flow map, a key with a `:` gets quotes too. The quotes are the ones that the keys use most, else the ones of the values, else double quotes. A key of more than 1024 characters is not written: YAML does not allow it.
- The lines that belong to a property are the lines of its key and value, the comment at their ends, the comment lines directly above the key with no blank line between, and the comment lines after the value that are more indented than the key. A comment block on the first line of the frontmatter belongs to no property: it is about the whole frontmatter.
- Removing a property removes its lines. A blank line belongs to no property. When only blank lines are after the property, the blank lines before it go too, so that the frontmatter does not end with new blank lines. When only blank lines are before it, the blank lines after it go, so that the frontmatter does not start with new blank lines. When blank lines are on its two sides, the ones after it go, and one group stays between its neighbours. When the last property goes, the frontmatter stays, with the comments that belong to no property.
- A move takes the lines that belong to the property to the new place, in one piece. The lines that do not belong to it stay. A move adds no blank line: blank lines go only by the rules of a removal. Moved down, the lines go directly after the property before the new place. Moved up, they go directly before the property after it. So when blank lines make groups of properties, a property joins the group of the last property that it passes, and the blank lines and the comments of no property between two groups stay between them. A comment block on the first line of the frontmatter stays first, and the comments and the blank lines at its end stay at the end. The line breaks (also `\r\n`) and the line break at the end of the text, or its absence, stay as they are.
- When a move or a removal would put comment lines that belong to a property directly after the comment block of the first line, with no blank line between, the change writes one line break between the block and those lines. This is the only blank line that a change adds. So `# H`, `a: 1`, `# about b`, `b: 2` with `a` moved down gives `# H`, a blank line, `# about b`, `b: 2`, `a: 1`, and `a` moved back gives `# H`, a blank line, `a: 1`, `# about b`, `b: 2`. From there, a move and a move back give the text back.
- A move and a move back give the text back, except in these cases:
  - A property that passes a group of blank lines (or of comments of no property) directly above it or below it comes back on the other side of the group.
  - The line break that keeps the comments of a property apart from the comment block of the first line stays after the move back.
  - In a frontmatter that does not start with a comment block, comment lines that come to the first line, such as the comments above a property that moves to the first place, belong to the frontmatter from then on, and stay first. A move back does not take them.
- A block scalar that keeps its line breaks (`|+` or `>+`) takes all the blank lines after it into its value. So with such a block:
  - A move that would put the block directly before blank lines puts it on the other side of them.
  - A property that goes from directly after the block takes the blank lines after it, which would join the value of the block else. These blank lines are lost.
- Some changes are not written, and the row shows why:
  - A move that makes a block that keeps its line breaks the last value, when the frontmatter ends with no line break, or when blank lines follow the last property. The block would lose the line break, or get the blank lines.
  - The removal of the last property, when a block that keeps its line breaks is directly before it and blank lines end the frontmatter.
  - In a flow map such as `{a: 1, b: 2}`, the pairs change places and the commas and spaces stay. A flow map with a comment between its pairs cannot move its pairs, because a comment cannot go with its pair.
- A rename changes only the key. Quotes that the old key did not need are your choice, and stay when they can hold the new name. Quotes that the old key needed go when the new name does not need them, so a rename and a rename back give the text back.
- A change of type converts the value when it can: `"12"` and `12`, `"true"` and `true`, a text and a date or a datetime of that form, a date and a datetime (at `00:00`, or with the time removed). Any value becomes the text of its source, such as `"0x1F"`, `"1.0"` or `"2026-01-15 09:30"`. A list becomes the text of its items, apart by `, `, and a list with one item becomes the type of that item. A value becomes a list of one item, and a text with lines becomes an item for each line. A value that does not convert becomes the empty value of the new type: no value (`key:`), `false` for a checkbox, `[]` for a list. A new list is a block list, unless the other lists of the frontmatter are flow lists and no item has a `:`. The comment on the line of the key stays.
- Some changes of type lose data, and an undo is the way back: the comments between the items of a list that becomes a value go; a value that does not convert becomes empty; a list that becomes a text and then a list again gives one item, and a list whose items have `, ` in them does not come back as the same items; a date that becomes a datetime and then a date again loses nothing, but a datetime that becomes a date loses its time.

The table reads YAML 1.2, as most tools do today. A YAML 1.1 reader, such as Psych in Jekyll, reads some values in another way. In the table, `yes`, `no`, `on` and `off` are text, `010` is the number 10 (not 8), `12:30` is text (not 750), and a datetime with no seconds, such as `2026-01-15 10:30`, is a datetime that YAML 1.1 reads as text. When you edit such a text in the table, it is written in quotes, so that all readers read it as text.

The source is edited in CodeMirror when the CodeMirror feature is on, which it is by default, with the extensions and the theme of the code blocks. It is highlighted with the language of its format from the `languages` of the CodeMirror feature, such as YAML. The header shows the format when it is not YAML. When the CodeMirror feature is off, the source is a text block.

##### A line that ends the frontmatter

The markdown has no escape for the text of a frontmatter. A line of the source that is the closing fence of its format, such as `---` for YAML or `+++` for TOML, with only spaces or tabs after it, ends the frontmatter when the document is read again. The text after that line becomes part of the body. So when you type or paste such a line in the source, the source marks it: the line has a red wavy underline and a red background, and in CodeMirror its number is red. The header shows a warning: "A marked line ends the frontmatter. The text after it becomes part of the document." The editor does not stop you, and does not change the text: remove the line, or add a character to it, such as `----`.

The header also warns about the two other parts of a text that the editor cannot keep: a lone carriage return at the end of the text, which is lost, and a U+0000 character, which becomes U+FFFD. The check is the one of `setFrontmatterCommand`: `findFrontmatterIssues` of `@milkdown/kit/plugin/frontmatter`. The table and the commands never write such a text.

- The warning and the marks change while you type, also in a read-only editor and after a change from elsewhere. They change no text and add no step to the history. When the warning makes the table go while it has the focus, such as after an undo in the table or a change from a collaborator, the focus goes to the source as for a reason: that moves the selection of the editor, and changes nothing else.
- The table cannot write such a text, so a YAML frontmatter with a warning shows the source, as for a reason, and the button is disabled. The warning takes the place of the reason: a `---` line in YAML also makes a YAML of more than one document, and the header does not say that too. When the text is correct again, the reason shows if there is one, and the table shows again when it can, by the rules above.
- The warning is a status (`role="status"`), so a screen reader says it. In CodeMirror, it also describes the text box of the source (`aria-describedby`).
- In the text block that shows the source without the CodeMirror feature, the marks do not change during a composition of an input method: they move with the text. When the composition ends, the marks show the text again.

The keys work as in a code block. The arrow keys move the caret in and out: `ArrowUp` at the start of the body goes to the last row of the table, and `ArrowDown` from the last row or `Tab` from the "Add property" button go back to the body. `Tab` goes through the handle, the type, the key, the value and the remove button of each row. `ArrowUp` and `ArrowDown` move between the rows, except in a number or date field, and in a text with lines when the caret is not on its first or last line. `Backspace` at the start of the first block of the body moves the caret to the last row of the table, or to the end of the source. In an empty source it removes the frontmatter. Right after you type `---`, `Backspace` gives the `---` back.

When the frontmatter goes while it has the focus, such as after an undo, the remove command, `setMarkdown` or a change from a collaborator, the focus goes back to the editor, so that its keys still work. The selection is the one that the change gives. When the update that removes the view also makes a new view of a frontmatter at the start of the document, such as after `setLocale`, the focus goes to the same part of the new view: the toggle, or the handle, the key, the value, the field of the same item of a list, the type or the remove button of the same row. The place of the caret in a text field is not kept. A text that you typed in a field and did not write yet is written before the focus moves. For the row of a new property, the name in its field is written, and the focus goes to the key of the new row. When the name is not written, such as when it is empty or another property has it, the focus goes to the "Add property" button. A press of the mouse in the body writes the text that is not written too, before the editor reads the place of the press, with the rules of a blur. A press with `Shift` in the body while the focus is in the table or the header, or after the focus left the table for another element, puts the caret at the press, as a press without `Shift` does: there is no selection in the text to extend. While a part of the table has the focus, an undo or a redo keeps the selection in the frontmatter, so the top bar stays off. A focus that went to another element or to another editor stays there.

The table reads the YAML with the [`yaml`](https://eemeli.org/yaml/) package. Only this feature imports it, so a `CrepeBuilder` without the feature does not bundle it. It adds about 30 KB to a bundle, minified and gzipped.

##### With the other features

- When the caret is in the frontmatter, the items of the top bar are disabled, and the heading selector shows "Frontmatter". The toolbar and the slash menu do not show there. A focus that goes into the header or the table, also with the mouse, puts the selection of the editor at the end of the frontmatter, as `ArrowUp` does, so these rules apply then too.
- A document with a frontmatter and an empty body is empty for the placeholder in `doc` mode.

With `CrepeBuilder`, add the feature with `frontmatter` from `@milkdown/crepe/feature/frontmatter`, and its styles with `@milkdown/crepe/theme/common/frontmatter.css`. Add the CodeMirror feature too to edit the source in CodeMirror.

#### AI Feature

The AI feature combines streaming input and diff review into a single
workflow. Users supply a `provider` (an async generator that yields
markdown tokens) and Crepe handles the rest: a toolbar entry point, an
instruction palette with built-in suggestions, an inline streaming
indicator, and a floating diff actions panel for accepting or rejecting
the result.

When the user has a text selection, `runAICmd` replaces the selected text
with the AI output. The provider receives the selected text in
`AIPromptContext.selection` for context-aware generation. When the
selection is empty, content is inserted at the cursor position.

By default (`mode: 'review'`), the output does not change the document. It
shows as changes from the first token, in the style of the diff review. The
user can accept or reject them after the output is complete. In a
collaborative editor, the peers see only the changes that the user accepts.
With `mode: 'direct'`, the output goes into the document while it streams,
with no review, and the peers see it at once.

In a read-only editor (`view.editable` is `false`, for example after
`crepe.setReadonly(true)`), the AI flow does not change the document.
`runAICmd` returns `false`, also in a dry run, and does not call the
provider. This is also true when the editor becomes read-only while
`runAICmd` runs, for example in `buildContext`. The toolbar does not show the AI button, the instruction
palette does not open, and an open palette closes. An AI session that
runs when the editor becomes read-only stops, and the document goes back
to its state before the session, as with `abortAICmd` without `keep`.
The streamed output is lost. `onError` is not called, because this is
not a failure. `onAbort` is called with `'readonly'` (see below). Thus a
host that makes the editor read-only for a short time during a run loses
that output. In a diff review that is open, Retry is disabled. The editor
reads `view.editable` at the time of each action, so the AI flow works
again when the editor is editable again.

`onAbort` tells the host that a running AI session was aborted before
its normal end. It is called once for each aborted session, with one of
these reasons:

- `'user'`: `abortAICmd` aborted the session. <kbd>Esc</kbd> during a
  session calls `abortAICmd`, and host code can call it too.
- `'readonly'`: the editor became read-only while the session ran.
- `'stream'`: something else ended the stream of the session while the
  provider still ran: host code, for example with `endStreamingCmd`, or a
  change of a peer that conflicts with the output.

The call comes after the abort is complete: the session is cleared, the
stream of the session is not active, and the document is restored or
keeps the partial output, as the `keep` option of the abort says. These
guarantees are for the stream of the AI session only. When host code ends
that stream, for example with `endStreamingCmd`, while the provider still
runs, the session ends too. The provider gets the abort signal, and then
`onAbort` gets `'stream'`, after the command of the host is complete. The
output of the stream stays. The AI session does
not push its output into a stream that host code starts after it, and
does not abort or end that stream. `onAbort` is not
called at the normal end of a run, for a provider error (that is
`onError`), when the editor is destroyed, for a stream that host code
starts with the streaming plugin, or for an abort when no session runs.
It has no default. A handler that throws does not break the editor: the
error is logged with `console.error`.

The callback does not get the instruction. To run the request again
after a `'readonly'` abort, keep the instruction in your code, and call
`runAICmd` when the editor is editable again. While the editor is
read-only, `runAICmd` returns `false`.

```typescript
import type { AIFeatureConfig } from '@milkdown/crepe/feature/ai'

import { Crepe } from '@milkdown/crepe'
import { runAICmd, abortAICmd } from '@milkdown/crepe/feature/ai'
import { callCommand } from '@milkdown/kit/utils'

const crepe = new Crepe({
  root: '#editor',
  features: {
    [Crepe.Feature.AI]: true,
  },
  featureConfigs: {
    [Crepe.Feature.AI]: {
      provider: async function* (context, signal) {
        // Yield markdown tokens from your LLM
      },
      mode: 'review', // or 'direct'
      diff: { acceptLabel: 'Yes', rejectLabel: 'No' },
      streaming: { throttleMs: 150 },
      onError: (error) => {
        // Handle AI errors (provider failures, buildContext errors).
        // Defaults to console.error if not provided.
        showToast(error.message)
      },
      onAbort: (reason) => {
        // 'user', 'readonly' or 'stream'. Called after the abort is complete.
      },
    } satisfies AIFeatureConfig,
  },
})
await crepe.create()

// Trigger AI programmatically:
crepe.editor.action(
  callCommand(runAICmd.key, { instruction: 'Summarize this' })
)
// Abort:
crepe.editor.action(callCommand(abortAICmd.key))
```

##### UX Surfaces

When `Crepe.Feature.AI` is enabled and a `provider` is configured, the
feature wires up four UI surfaces:

1. **Toolbar AI button** — appears in the selection toolbar's "Function"
   group. Hidden when no `provider` is configured. Override the icon via
   `AIFeatureConfig.aiIcon` (applies everywhere) or
   `ToolbarFeatureConfig.aiIcon` (toolbar only).
2. **Instruction palette** — a combobox dropdown that opens from the
   toolbar button. Users can pick a built-in suggestion, drill into a
   submenu (e.g. _Change tone…_, _Translate…_), or type a free-form
   instruction and submit it as a custom prompt.
3. **Streaming indicator** — an inline pill rendered at the streaming
   insertion point with a spinner, the active-form label (e.g. _Improving
   writing…_), and an _Esc to cancel_ hint.
4. **Diff actions panel** — a floating panel pinned to the bottom of the
   editor while diff review is active for an AI-owned session. Its buttons
   are disabled while the output still streams. Provides
   _Retry_ (re-run the same prompt on the original range), _Reject all_,
   and _Accept all_ buttons. _Accept all_ is also bound to <kbd>Mod</kbd>+<kbd>Enter</kbd>.
   The panel also shows for the review of an agent session, without
   _Retry_. See [Using an Agent Session](#using-an-agent-session).

The feature also has an indicator of the pending changes of an agent
session. It shows only when the host creates a session. See
[Using an Agent Session](#using-an-agent-session).

##### Localizing Strings & Overriding Icons

Every label and icon used by the AI surfaces is configurable. All of the
following live on `AIFeatureConfig`:

```typescript
interface AIFeatureConfig {
  // ── Instruction palette strings ───────────────────────────────────
  instructionPlaceholder?: string // Default: 'Tell AI what to do with the selection…'
  suggestionsHeaderLabel?: string // Default: 'SUGGESTIONS'
  sendAsPromptHeaderLabel?: string // Default: 'SEND AS PROMPT'
  sendAsPromptLabel?: string // Default: 'Ask AI:'
  submitButtonLabel?: string // aria-label, default: 'Send prompt'
  listboxLabel?: string // aria-label, default: 'AI suggestions'

  // ── Icon overrides ────────────────────────────────────────────────
  aiIcon?: string // Toolbar entry + palette prefix
  sendIcon?: string // Round submit button
  sendPromptIcon?: string // "Ask AI: …" entry icon
  enterKeyIcon?: string // Shared by palette shortcut chip + diff panel
  chevronLeftIcon?: string // Submenu back arrow
  chevronRightIcon?: string // Submenu indicator

  // ── Streaming indicator ───────────────────────────────────────────
  streamingIndicator?: {
    fallbackLabel?: string // Default: 'Generating' (used when runAICmd has no `label`)
    cancelHint?: string // Default: 'Esc to cancel'
  }

  // ── Diff actions panel ────────────────────────────────────────────
  diffActions?: {
    retryLabel?: string // Default: 'Retry'
    rejectAllLabel?: string // Default: 'Reject all'
    acceptAllLabel?: string // Default: 'Accept all'
    retryIcon?: string
    rejectIcon?: string
    acceptIcon?: string
    modSymbol?: string // Default: '⌘' on macOS, 'Ctrl' elsewhere
  }

  // ── Agent pending indicator (false hides it) ──────────────────────
  agentPending?:
    | false
    | {
        label?: (count: number) => string // Default: '1 pending change', '{count} pending changes'
        groupLabel?: string // aria-label, default: 'Pending changes of the agent'
        reviewLabel?: string // Default: 'Review'
        discardLabel?: string // Default: 'Discard'
        icon?: string // Default: aiIcon
        reviewIcon?: string // Default: eye icon
        discardIcon?: string // Default: 'X' icon
      }
}
```

##### Customizing Suggestions

The instruction palette ships with built-in suggestions: _Improve
writing_, _Fix grammar & spelling_, _Make shorter_, _Make longer_, plus
_Change tone…_ and _Translate…_ submenus. Their labels come from the
`locale` of the editor, under the `ai.*` keys. Customize the list via
`buildAISuggestions`. It runs again each time `setLocale` is called, on
suggestions worded by the new locale. Do not call `setLocale` in it. An
error that it throws at a change of the locale is logged, and the palette
keeps the list that it had:

```typescript
const config: AIFeatureConfig = {
  buildAISuggestions: (builder) => {
    // The builder is pre-populated with the defaults; mutate freely.
    builder.removeItem('grammar') // drop a built-in
    builder.addItem('summarize', {
      icon: '<svg>…</svg>',
      label: 'Summarize',
      streamingLabel: 'Summarizing', // shown in the streaming indicator
      prompt: 'Summarize this in one paragraph.',
    })

    // Add a new submenu with its own items
    builder.addSubmenu(
      'audience',
      {
        icon: '<svg>…</svg>',
        label: 'Rewrite for audience…',
        title: 'Rewrite for audience',
        searchPlaceholder: 'Search audiences…',
      },
      (sub) => {
        sub.addItem('beginner', {
          icon: '<svg>…</svg>',
          label: 'Beginners',
          prompt: 'Rewrite this for a beginner audience.',
        })
      }
    )

    // To start from scratch instead, call builder.clear() first.
  },
}
```

The submitted prompt is wrapped in an `AIPromptContext` (with the
serialized document and any selection) and passed to your `provider`.

##### Triggering Programmatically

```typescript
import { runAICmd, abortAICmd } from '@milkdown/crepe/feature/ai'
import { callCommand } from '@milkdown/kit/utils'

// `label` is the active-form text shown in the streaming indicator.
crepe.editor.action(
  callCommand(runAICmd.key, {
    instruction: 'Translate this to French',
    label: 'Translating to French',
  })
)

// Abort the in-flight session. `keep: true` preserves the partial
// streamed output, in the review mode as a review; `keep: false`
// (default) discards it.
crepe.editor.action(callCommand(abortAICmd.key, { keep: true }))
```

##### Built-in Providers

Crepe ships two ready-made `AIProvider` factories so you don't have to
hand-roll SSE parsing, system prompts, or auth headers. Both live under
their own subpaths and have no SDK dependencies (just `fetch`).

```typescript
import { createAnthropicProvider } from '@milkdown/crepe/llm-providers/anthropic'
import { createOpenAIProvider } from '@milkdown/crepe/llm-providers/openai'

// Server-side shape (no browser; `apiKey` reads from a real secret).
// In the browser, see "Deployment modes" below — passing an `apiKey`
// from a page or Worker throws unless you explicitly opt in.
const openai = createOpenAIProvider({
  apiKey: '<your-openai-api-key>',
  model: 'gpt-4o-mini',
})

const anthropic = createAnthropicProvider({
  apiKey: '<your-anthropic-api-key>',
  model: 'claude-sonnet-4-5',
})
```

There is no "secure" way to embed an API key in a browser bundle —
build-time substitutions like Vite's `import.meta.env.VITE_*` end up
as plain strings in the shipped JavaScript and are visible to anyone
who can open DevTools. The two safe deployment modes are:

- **BYOK**: each user provides their own key (typed into your UI,
  read from desktop-app keychain, etc.) and accepts the exposure
  for their own account. Set `dangerouslyAllowBrowser: true`.
- **Backend proxy**: omit `apiKey` entirely and point `baseURL` at
  your own server, which holds the real key and forwards requests.
  This is the recommended pattern for multi-user web apps.

`process.env` only works in Node/SSR; it won't be defined in a typical
browser build.

Both providers send a default system prompt that asks for raw markdown
output (no preambles, no surrounding code fences) and assemble the user
message from `AIPromptContext`:

```
<document>
{full markdown}
</document>

<selection>            ← only when non-empty
{selected markdown}
</selection>

<instruction>
{user instruction}
</instruction>
```

###### Deployment modes

Pick the config combination that matches where the API key actually lives:

```typescript
// 1. Desktop / BYOK (each user supplies their own key)
//    The key is in the page; opt in explicitly.
createOpenAIProvider({
  apiKey: userKey,
  model: 'gpt-4o-mini',
  dangerouslyAllowBrowser: true,
})

// 2. Production: route through your own backend.
//    No `apiKey`; your server attaches the real key. The browser
//    sends a session token instead. No `dangerouslyAllowBrowser`
//    needed because the API key never reaches the client.
createAnthropicProvider({
  baseURL: '/api/anthropic',
  headers: { Authorization: `Bearer ${sessionToken}` },
  model: 'claude-sonnet-4-5',
})

// 3. Server-side / SSR
//    No browser, so no opt-in needed.
createOpenAIProvider({
  apiKey: process.env.OPENAI_API_KEY,
  model: 'gpt-4o-mini',
})
```

Setting `apiKey` from the main browser thread or from a Worker without
`dangerouslyAllowBrowser: true` throws — the provider refuses to leak
your key into a context where any visitor could read it.

###### Shared configuration

The two providers share these fields (the actual exported types are
`OpenAIProviderConfig` and `AnthropicProviderConfig`; the interface
below is illustrative — there is no `BaseProviderConfig` public
export to import directly):

```typescript
// Shape shared by `OpenAIProviderConfig` and `AnthropicProviderConfig`
interface BaseProviderConfig {
  apiKey?: string
  baseURL?: string // defaults to the provider's official endpoint
  headers?: Record<string, string>
  model: string
  systemPrompt?: string | null // string → use as-is (incl. ''); null → omit; undefined → default
  dangerouslyAllowBrowser?: boolean
}
```

`systemPrompt` semantics: `undefined` keeps the markdown-only default,
`null` sends no system message at all, and any string (including `''`)
replaces the default verbatim.

###### Provider-specific options

```typescript
// OpenAI: any chat-completions body fields (temperature, top_p, etc.)
// can go in `body`. `buildMessages` lets you fully customize the
// messages array — the defaults are passed in so you can wrap them.
// `defaults.systemPrompt` is `string | null`: `null` means the user
// asked to omit the system message, so don't coerce it to ''.
createOpenAIProvider({
  apiKey,
  model: 'gpt-4o-mini',
  body: { temperature: 0.2 },
  buildMessages: (context, defaults) => [
    ...(defaults.systemPrompt !== null
      ? [{ role: 'system' as const, content: defaults.systemPrompt }]
      : []),
    { role: 'user', content: defaults.userMessage },
  ],
})

// Anthropic: `maxTokens` (default 4096), `anthropicVersion` (default
// '2023-06-01'), and any `/v1/messages` body fields via `body`.
// `buildMessages` returns `{ system, messages }` since Anthropic puts
// the system prompt in a top-level field rather than the messages array.
createAnthropicProvider({
  apiKey,
  model: 'claude-sonnet-4-5',
  maxTokens: 2048,
  body: { temperature: 0.5 },
})
```

###### CORS note for direct browser calls

`api.openai.com/v1/chat/completions` doesn't return the
`Access-Control-Allow-Origin` (ACAO) header that browsers require for
cross-origin requests, and
`api.anthropic.com/v1/messages` requires the
`anthropic-dangerous-direct-browser-access` header (which the Anthropic
provider sets automatically when `dangerouslyAllowBrowser: true`).
Direct browser → provider calls work in desktop apps (no CORS) but
generally fail from regular web pages. The proxy mode above (`baseURL`
pointing at your own backend) sidesteps CORS entirely and is the
recommended deployment pattern.

See [@milkdown/plugin-diff](./plugin-diff.md) and
[@milkdown/plugin-streaming](./plugin-streaming.md) for the underlying
plugin APIs.

##### Using an Agent Session

The AI feature loads the agent plugin of
[@milkdown/plugin-agent](./plugin-agent.md) (`agent` of
`@milkdown/kit/plugin/agent`). An agent session gives a model tools
that read and change the document. Your app owns the model call, the
agent loop and the chat UI. Crepe shows the changes of the agent and
lets the user accept or reject them, with no chat UI.

Create the session after `crepe.create()`. Use the `'review'` mode, so
that the user reviews the changes of the agent:

```typescript
import { Crepe } from '@milkdown/crepe'
import { createAgentSession } from '@milkdown/kit/plugin/agent'

const crepe = new Crepe({
  root: '#editor',
  features: { [Crepe.Feature.AI]: true },
  featureConfigs: {
    [Crepe.Feature.AI]: {
      // Pass-through config for `agentConfig`.
      agent: { maxReadChars: 10000 },
      agentPending: { reviewLabel: 'Show changes' },
    },
  },
})
await crepe.create()

const session = crepe.editor.action(createAgentSession({ mode: 'review' }))
```

Then run the agent loop as in [Connect a Model](./plugin-agent.md#connect-a-model):
give `session.tools` to the model, and run each tool call with
`session.call(name, input)`. When the loop ends, call `session.commit()`,
or let the user click _Review_. Call `session.dispose()` at the end of
the conversation.

What the user sees:

1. **While the agent works**, the document does not change. When the
   session has pending changes, and no diff review and no streaming is
   active, a floating indicator at the bottom of the editor shows the
   number of changes, such as _2 pending changes_, with two buttons.
   _Review_ calls `session.commit()`. _Discard_ calls
   `session.discard()`. In a read-only editor, _Review_ is hidden,
   `session.commit()` returns `locked` and keeps the pending changes,
   and _Accept all_ of the diff actions panel and the _Accept_ button of
   each change do nothing. A session in the `'direct'` mode cannot
   change a read-only editor: each write returns an `editor_locked`
   error.
2. **During the review**, the editor shows the diff of the changes, and
   the diff actions panel shows _Reject all_ and _Accept all_. _Retry_
   does not show, because your app owns the agent loop. _Accept all_ is
   also bound to <kbd>Mod</kbd>+<kbd>Enter</kbd>. While the review is
   active, each tool call returns an `editor_locked` error.
3. **When the review ends**, the session emits `review`. Use
   `formatReviewResult` to tell the model what the user accepted.

The panel knows the review of the session from `session.reviewing`, and
keeps the owner of a review until the review ends, also after
`session.dispose()` and after a change of the plugins of the editor,
such as `state.reconfigure` of a collab service. A review that `runAICmd` or other code starts does
not change: `runAICmd` shows _Retry_, and a review that
`startDiffReviewCmd` starts gets no panel. While another review is
active, `session.commit()` returns `busy`, and `runAICmd` does not run
during the review of the session. When other code starts a new review
during the review of the session, the new review takes its place: the
panel hides, and the session emits `review` with `end: 'interrupted'`.

A diff review cannot start while a stream is active, for example while
`runAICmd` runs. Then `session.commit()` returns `busy` when the stream
shows a review, or else `locked`, and keeps the pending changes. The
indicator is hidden until the stream ends.

The configuration:

| Option         | Default                   | Description                                                                                                                              |
| -------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `agent`        | `ignoreAttrs` of the diff | Pass-through config for `agentConfig`. `ignoreAttrs` is `diff.ignoreAttrs` by default, so the agent and the review see the same changes. |
| `agentPending` | the indicator             | The texts and the icons of the indicator. See the config above. Set it to `false` when your app shows the pending changes in its own UI. |

The default texts of the indicator come from the `locale` of the editor:
`ai.pendingChange`, `ai.pendingChanges`, `ai.pendingChangesGroup`,
`ai.review` and `ai.discard`. A text in `agentPending` takes the place of
the text of the locale.

For a stable selector, the indicator is `.milkdown-ai-agent-pending`,
with `data-show` and `data-count`. A screen reader hears the count
from `.milkdown-ai-agent-pending-status`. Its buttons are
`.milkdown-ai-agent-pending-btn-review` and
`.milkdown-ai-agent-pending-btn-discard`, with `data-action`. The diff
actions panel has `data-owner`: `ai` for `runAICmd`, `agent` for an
agent session.

##### Driving the AI feature from your own UI

If you replace the toolbar, two helpers let you reproduce its AI button —
one to decide whether to show it, one to run it. They are separate calls
because they happen at different moments: visibility once when you build the
toolbar, the range read on every click.

```typescript
import { CrepeFeature, useCrepeFeatures } from '@milkdown/crepe'
import {
  defaultAIIcon,
  useAIInstructionTooltipAPI,
  useAIProviderConfig,
} from '@milkdown/crepe/feature/ai'
import { editorViewCtx } from '@milkdown/kit/core'

// Visibility — evaluate once while building your toolbar. Only offer the
// action when a provider is actually configured: without one the palette
// opens but every action is rejected.
const showAIButton = crepe.editor.action((ctx) => {
  // Both helpers throw when the AI feature is disabled, so ask the feature
  // flags first.
  if (!useCrepeFeatures(ctx).get().includes(CrepeFeature.AI)) return false
  return Boolean(useAIProviderConfig(ctx).provider)
})

// Action — read the selection at click time, never earlier.
function onAIButtonClick() {
  crepe.editor.action((ctx) => {
    const { from, to } = ctx.get(editorViewCtx).state.selection
    useAIInstructionTooltipAPI(ctx).show(from, to)
  })
}
```

In a read-only editor, `show` does nothing. To hide your button there,
read `ctx.get(editorViewCtx).editable`, or a dry run of `runAICmd`, at the
time that you draw the button. The dry run needs an `instruction`, for
example `get(runAICmd.key)({ instruction: 'x' })(view.state)`. It is also
`false` while an AI session, a stream or a diff review is active.

Use `defaultAIIcon` to match the built-in button's icon. `AIFeatureConfig.aiIcon`
only overrides Crepe's own toolbar entry — it is `undefined` on
`useAIProviderConfig(ctx)` unless the host set it, so don't rely on it as
your default.

Both helpers resolve their slice by name rather than by slice object, which is
what makes them safe to import from `@milkdown/crepe/feature/ai` while `Crepe`
comes from `@milkdown/crepe`: each package entry is bundled separately, so the
two entries' slice _objects_ are not the same instance.

⚠️ `useAIProviderConfig(ctx)` returns the live config, whose `provider` is
a closure over your API key in BYOK deployments. Read the field you need; don't
log or serialize the whole object.

#### Comment Feature

Comment threads on a range of text or on one node. It is opt-in. The comments are not in the document or its markdown: the feature keeps them in a store, and marks the range of each thread in the editor.

```typescript
import type {
  CommentAuthor,
  CommentStore,
  CommentThread,
} from '@milkdown/kit/plugin/comment'

interface CommentFeatureConfig {
  // The store of the threads. Default: a store in memory, for this
  // editor only
  store?: CommentStore
  // The author of the comments that the user of this editor writes
  author?: CommentAuthor
  // The author of the comments that an agent session writes.
  // Default: { id: 'agent', name: 'AI', kind: 'agent' }
  agentAuthor?: CommentAuthor
  // Mark the range of a resolved thread. Default: false
  showResolved?: boolean
  // Called after a change of the user removed the content of a thread
  onDetach?: (thread: CommentThread) => void
  // Give the comment tools to an agent session. Default: true
  agentTools?: boolean
  // The icon of a comment of an agent and of the "Ask AI" button
  aiIcon?: string
}

const config: CrepeConfig = {
  features: {
    [Crepe.Feature.Comment]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Comment]: {
      author: { id: 'u1', name: 'Mirone' },
    },
  },
}
```

The toolbar gets a button that opens a popover to write the first comment of a thread on the selection. A click on the mark of a thread opens the popover of that thread and keeps the focus in the editor, with its comments, a field for a reply and a button that resolves the thread. With `showResolved`, the popover of a resolved thread has a button that opens it again. Enter sends the comment, Shift+Enter adds a line, and Escape closes the popover.

The feature uses [`@milkdown/plugin-comment`](./plugin-comment.md). See that page for the anchor of a thread, for detached threads and for collaboration.

##### Keeping the threads

The default store is in memory, so the threads are gone when the page closes. Give a store that implements `CommentStore` to keep them on a server or to share them between users:

```typescript
import { createMemoryCommentStore } from '@milkdown/kit/plugin/comment'

const store = createMemoryCommentStore(await loadThreads())
store.subscribe(() => saveThreads(store.list()))

const config: CrepeConfig = {
  features: { [Crepe.Feature.Comment]: true },
  featureConfigs: { [Crepe.Feature.Comment]: { store, author } },
}
```

##### With the AI feature

When the AI feature is enabled and has a provider, the popover of a thread has an "Ask AI" button. It selects the range of the thread and runs the AI with the comments of the thread as the instruction. The result comes as a stream or a diff review, by the `mode` of the AI feature. The thread stays open for the user to resolve.

An agent session of the AI feature gets four more tools: `list_comments`, `add_comment`, `reply_comment` and `resolve_comment`. See [Comment Tools](./plugin-agent.md#comment-tools). A `buildTools` of your `agent` config stays, and runs first. Set `agentTools: false` to leave the comment tools out.

##### With the Collab feature

When you add the [Collab feature](#collab-feature), the comment feature writes the range of each thread as relative positions of Yjs, so that the editors agree on the range. Keep the threads in the shared document too:

```typescript
import { collab } from '@milkdown/crepe/feature/collab'
import { createYjsCommentStore } from '@milkdown/kit/plugin/collab-comment'

const crepe = new Crepe({
  features: { [Crepe.Feature.Comment]: true },
  featureConfigs: {
    [Crepe.Feature.Comment]: {
      store: createYjsCommentStore(doc.getMap('comments')),
      author: { id: 'u1', name: 'Mirone' },
    },
  },
})
crepe.addFeature(collab, {
  fragment: doc.getXmlFragment('prosemirror'),
  awareness: provider.awareness,
})
```

##### Opening the popover from your own UI

```typescript
import { useCommentPopoverAPI } from '@milkdown/crepe/feature/comment'
import { editorViewCtx } from '@milkdown/kit/core'

crepe.editor.action((ctx) => {
  const { from, to } = ctx.get(editorViewCtx).state.selection
  useCommentPopoverAPI(ctx).compose(from, to)
})
```

`open(threadId)` opens the popover of a thread, for example from a list of threads beside the editor. `close()` closes it. The toolbar does not show in a read-only editor, but a comment does not change the document, so these calls also work there.

The range of a thread has the class `milkdown-comment`. The popover has the class `milkdown-comment-popover`. The styles are in `@milkdown/crepe/theme/common/comment.css`, which the common style sheet imports.

#### Collab Feature

Collaborative editing with [Yjs](https://yjs.dev/). It is not one of the flags of `CrepeFeature`, because it needs packages that other editors do not need. Install them first:

```sh
npm install yjs y-prosemirror y-protocols
```

Then add the feature before `create`:

```typescript
import { Crepe } from '@milkdown/crepe'
import { collab } from '@milkdown/crepe/feature/collab'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/common/collab.css'
import '@milkdown/crepe/theme/frame.css'
import { collabServiceCtx } from '@milkdown/kit/plugin/collab'
import { WebsocketProvider } from 'y-websocket'
import { Doc } from 'yjs'

const doc = new Doc()
const provider = new WebsocketProvider('<YOUR_WS_HOST>', 'room', doc)

const crepe = new Crepe({ root: '#editor' })
crepe.addFeature(collab, {
  fragment: doc.getXmlFragment('prosemirror'),
  awareness: provider.awareness,
  user: { name: 'Mirone', color: '#5e81ac' },
})
await crepe.create()

// Fill a new document, when the provider has the content of the server.
provider.once('sync', () => {
  crepe.editor.action((ctx) => {
    ctx.get(collabServiceCtx).applyTemplate('# New document')
  })
})
```

| Option      | Description                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `fragment`  | The fragment of the shared document that holds the content.                                                                        |
| `awareness` | The awareness of the document. Without it, the editor does not show the cursors of the peers.                                      |
| `user`      | The name and the color (`#rrggbb`) of the user. The feature writes them to the `user` field of the awareness.                      |
| `options`   | Options of the collab service, such as `yUndoOpts`. See [CollabServiceOptions](./plugin-collab.md#interface-collabserviceoptions). |

- The editor connects in `create`. The content of the shared document takes the place of `defaultValue`, and `defaultValue` does not go to the shared document.
- Your app makes and destroys the document and the provider.
- All editors of a document need the same features. `create` rejects with a `collabSchemaMismatch` error when the document has content that the features do not know. See [Schema of the editors](./plugin-collab.md#schema-of-the-editors).
- Undo and redo act only on the changes of this editor.
- Turn off `preserveSource`: the source of the markdown is not in the shared document.
- The AI feature works with no configuration. See [AI in a shared document](./plugin-collab.md#ai-in-a-shared-document) for what the peers see.

## Usage

### Using Crepe Editor

The `Crepe` class provides a high-level interface with all features enabled by default:

```typescript
import { Crepe } from '@milkdown/crepe'

const editor = new Crepe({
  root: '#editor', // DOM element or selector
  features: {
    [Crepe.Feature.Toolbar]: true,
    [Crepe.Feature.Latex]: true,
  },
  featureConfigs: {
    [Crepe.Feature.Placeholder]: {
      text: 'Start writing...',
      mode: 'block',
    },
  },
  defaultValue: '# Hello World',
})

// Get markdown content
const markdown = editor.getMarkdown()

// Set markdown content. Only the parts that differ change.
editor.setMarkdown('# Hello Milkdown', { origin: 'host' })

// Set readonly mode
editor.setReadonly(true)

// Listen to editor events
editor.on((listener) => {
  listener.markdownUpdated((ctx, markdown, prevMarkdown) => {
    // Handle updates
  })
})
```

### Using CrepeBuilder

The `CrepeBuilder` class provides a more flexible way to build your editor by manually adding features. This approach is particularly useful for optimizing bundle size since you only include the features you actually need:

```typescript
import { CrepeBuilder } from '@milkdown/crepe/builder'
import { blockEdit } from '@milkdown/crepe/feature/block-edit'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { topBar } from '@milkdown/crepe/feature/top-bar'
// You may also want to import styles by feature
import '@milkdown/crepe/theme/common/prosemirror.css'
import '@milkdown/crepe/theme/common/reset.css'
import '@milkdown/crepe/theme/common/block-edit.css'
import '@milkdown/crepe/theme/common/toolbar.css'
import '@milkdown/crepe/theme/common/top-bar.css'
// And introduce the theme
import '@milkdown/crepe/theme/classic.css'

const builder = new CrepeBuilder({
  root: '#editor',
  defaultValue: '# Hello World',
})

// Add features manually
builder.addFeature(blockEdit).addFeature(toolbar).addFeature(topBar)

// Create the editor
const editor = await builder.create()

// Get markdown content
const markdown = builder.getMarkdown()

// Set readonly mode
builder.setReadonly(true)

// Listen to editor events
builder.on((listener) => {
  listener.markdownUpdated((ctx, markdown, prevMarkdown) => {
    // Handle updates
  })
})
```

The `CrepeBuilder` is useful when you want to:

- Reduce bundle size by only including the features you need
- Have more control over which features are added and in what order
- Add custom features or plugins
- Configure features individually with their specific configurations

This approach allows for better tree-shaking and results in a smaller bundle size compared to using the full `Crepe` editor with all features enabled.

## Themes

Crepe comes with several built-in themes that can be imported:

```typescript
// Light themes
import '@milkdown/crepe/theme/classic.css'
import '@milkdown/crepe/theme/nord.css'
import '@milkdown/crepe/theme/frame.css'
// Dark themes
import '@milkdown/crepe/theme/classic-dark.css'
import '@milkdown/crepe/theme/nord-dark.css'
import '@milkdown/crepe/theme/frame-dark.css'
```

When you import one theme, it applies to every editor. When you import more than one and set no `theme`, the theme that was loaded last applies.

### Switching themes

To switch themes at runtime, import each theme that the editor can use, and give the name of the theme with the `theme` option. The name is the name of the file: `classic`, `classic-dark`, `nord`, `nord-dark`, `frame` or `frame-dark`.

```typescript
import '@milkdown/crepe/theme/nord.css'
import '@milkdown/crepe/theme/nord-dark.css'

const crepe = new Crepe({ root: '#editor', theme: 'nord' })
await crepe.create()

crepe.setTheme('nord-dark')
crepe.theme // 'nord-dark'
```

The name is set as the `data-crepe-theme` attribute of the `.milkdown` container, and only the theme with that name applies to the editor. The order in which the themes were loaded does not matter then. Each editor has its own theme, so two editors on one page can have different themes. The menus and the tooltips are in the container, so they get the theme too.

`setTheme` works at any time. Before the editor is created, the editor is created with the theme. After that, the editor shows the theme right away, and nothing is drawn again. `setTheme(undefined)` takes the attribute off, and the theme that was loaded last applies again.

Crepe does not load the CSS of a theme. A name of a theme that is not loaded leaves the editor without the variables of a theme, so it has no colors.

The code blocks use a CodeMirror theme, which does not read the CSS variables. To make them follow the theme, give the [CodeMirror feature](#codemirror-feature) a function as its `theme`.

To follow the light or dark mode of the system, set the theme from a media query:

```typescript
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const themeFor = (isDark: boolean) => (isDark ? 'nord-dark' : 'nord')

const crepe = new Crepe({ root: '#editor', theme: themeFor(dark.matches) })
dark.addEventListener('change', (event) => {
  crepe.setTheme(themeFor(event.matches))
})
```

A plugin reads the theme with `useCrepeTheme(ctx)`, and gets each change with `onCrepeTheme(ctx, fn)`. The theme is set by a config, so call them in the runner of the plugin, after `ConfigReady`:

```typescript
import { onCrepeTheme, useCrepeTheme } from '@milkdown/crepe'
import { ConfigReady } from '@milkdown/kit/core'

const plugin: MilkdownPlugin = (ctx) => async () => {
  await ctx.wait(ConfigReady)
  const isDark = (name?: string) => name?.endsWith('-dark') ?? false
  let dark = isDark(useCrepeTheme(ctx))
  onCrepeTheme(ctx, (name) => {
    dark = isDark(name)
  })
}
```

To add a theme of your own, write a rule for its name that sets every variable. It does not need to be registered:

```css
.milkdown[data-crepe-theme='mine'] {
  --crepe-color-background: #ffffff;
  /* ... every other variable of a theme */
}
```

```typescript
crepe.setTheme('mine')
```

### Customizing theme variables

Every theme exposes CSS custom properties on the `.milkdown` element, so you can
override them without touching the source. For example, to scale the whole editor's
font size (default `16px`) in a single line:

```css
.milkdown {
  --crepe-base-font-size: 14px;
}
```

Other variables follow the same pattern, e.g. `--crepe-font-default`,
`--crepe-font-title`, `--crepe-font-code` and the `--crepe-color-*` palette.

The menus and tooltips that float over the editor (the toolbar, the link
tooltip, the slash menu and the other panels of the features) use
`--crepe-z-index-floating`, which defaults to `10`. Raise it when the editor sits
in a layer of your app, such as a dialog, that other elements of the app cover:

```css
.milkdown {
  --crepe-z-index-floating: 1500;
}
```

### Narrow screens

On a viewport of `720px` or narrower, the themes lay the editor out for a
phone:

- The editable area has a padding of `24px 16px` instead of `60px 120px`.
- The block handle is hidden, since it sits in the left margin. A typed `/`
  still opens the slash menu.
- The slash menu, the toolbar, the link tooltip and the AI instruction panel
  are never wider than the viewport. The tabs of the slash menu scroll and the
  items of the toolbar wrap when they do not fit, and the slash menu is at
  most half the viewport tall.

The rules follow the width of the viewport, not the width of the editor. An
editor in a narrow column of a wide page keeps the wide layout, so set the
padding yourself there:

```css
.milkdown .ProseMirror {
  padding: 24px 16px;
}
```

To keep the block handle on a narrow screen, leave room for it and show it
again:

```css
@media (max-width: 720px) {
  .milkdown .ProseMirror {
    padding-left: 88px;
  }
  .milkdown .milkdown-block-handle {
    display: flex;
  }
}
```

## API Reference

@CrepeFeature

@Crepe

@CrepeConfig

@CrepeBuilder

@CrepeBuilderConfig

@CrepeFormat

@CrepeLocale

@defaultLocale

@SetMarkdownOptions

@useCrepe

@useCrepeFeatures

@useCrepeLocale

@CrepeThemeName

@useCrepeTheme

@onCrepeTheme
