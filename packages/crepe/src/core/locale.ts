import { createSlice } from '@milkdown/kit/ctx'

/// The English texts of Crepe, by key. They are the defaults of every
/// text of the UI. A key names what the text says, not the feature that
/// shows it: the toolbar and the top bar both read `format.bold`.
/// The object is frozen: every editor reads it, so a text is changed
/// with the `locale` of an editor, not here.
export const defaultLocale = Object.freeze({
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

  'emoji.menu': 'Emoji',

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
})

/// The texts of Crepe, by key. See `defaultLocale` for the keys.
export type CrepeLocale = {
  -readonly [Key in keyof typeof defaultLocale]: string
}

/// @internal
/// The texts of the editor: `defaultLocale` with the texts of
/// `CrepeBuilderConfig.locale` over it.
/// ⚠️ Call `useCrepeLocale` to read it. A feature that imports this slice
/// would carry a copy of the English texts in its bundle entry.
export const LocaleCtx = createSlice(
  { ...defaultLocale } as CrepeLocale,
  'CrepeLocaleCtx'
)

/// @internal
/// Put the texts that `locale` gives over the English ones. A key that
/// is `undefined` keeps its English text.
export function resolveLocale(locale: Partial<CrepeLocale> = {}): CrepeLocale {
  const resolved: Record<string, string> = { ...defaultLocale }
  Object.entries(locale).forEach(([key, value]) => {
    if (value !== undefined) resolved[key] = value
  })
  return resolved as CrepeLocale
}
