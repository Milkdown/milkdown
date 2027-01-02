import type { Mark } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { commandsCtx } from '@milkdown/core'
import { toggleMark } from '@milkdown/prose/commands'
import { InputRule } from '@milkdown/prose/inputrules'
import {
  $command,
  $inputRule,
  $markAttr,
  $markSchema,
  $useKeymap,
} from '@milkdown/utils'

import { withMeta } from '../__internal__'

/// HTML attributes for the strikethrough mark.
export const strikethroughAttr = $markAttr('strike_through')

withMeta(strikethroughAttr, {
  displayName: 'Attr<strikethrough>',
  group: 'Strikethrough',
})

/// Strikethrough mark schema.
export const strikethroughSchema = $markSchema('strike_through', (ctx) => ({
  parseDOM: [
    { tag: 'del' },
    {
      style: 'text-decoration',
      getAttrs: (value) => (value === 'line-through') as false,
    },
  ],
  toDOM: (mark) => ['del', ctx.get(strikethroughAttr.key)(mark)],
  parseMarkdown: {
    match: (node) => node.type === 'delete',
    runner: (state, node, markType) => {
      if (state.hasMark(markType)) {
        state.next(node.children)
        return
      }
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'strike_through',
    runner: (state, mark) => {
      state.withMark(mark, 'delete')
    },
  },
}))

withMeta(strikethroughSchema.mark, {
  displayName: 'MarkSchema<strikethrough>',
  group: 'Strikethrough',
})

withMeta(strikethroughSchema.ctx, {
  displayName: 'MarkSchemaCtx<strikethrough>',
  group: 'Strikethrough',
})

/// A command to toggle the strikethrough mark.
export const toggleStrikethroughCommand = $command(
  'ToggleStrikeThrough',
  (ctx) => () => {
    return toggleMark(strikethroughSchema.type(ctx))
  }
)

withMeta(toggleStrikethroughCommand, {
  displayName: 'Command<ToggleStrikethrough>',
  group: 'Strikethrough',
})

// As in GFM, a delimiter is a whole run of one or two tildes, and the text
// between the delimiters does not start or end with a space. A run that can
// open a strikethrough in that text is the opening delimiter instead, so the
// closing delimiter pairs with the nearest opening delimiter.
//
// The lookbehind before each delimiter counts the backslashes. An odd number
// escapes the delimiter. The text can end with an escaped tilde.
const strikethroughRegexp =
  /(?<![\w:/~])(?<=(?<!\\)(?:\\\\)*)(~{1,2})(?![\s~])((?:(?![^\w:/~](?<=(?<!\\)(?:\\\\)*)\1[^\s~]).)+?)(?<!\s|(?<=(?<!\\)(?:\\\\)*)~)(?<=(?<!\\)(?:\\\\)*)\1(?!\w|\/)$/

// The input rule gets the text of an inline code span as plain text. A
// character in the span is literal, so it is replaced with a backtick, which is
// not a delimiter and is not a space. Only the document range from `start` to
// `end` is masked. The typed text after it is not in the document yet.
function maskCodeText(
  state: EditorState,
  text: string,
  start: number,
  end: number
) {
  if (start >= end) return text

  const chars = text.split('')
  state.doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isInline || !hasCodeMark(node.marks)) return
    const from = Math.max(pos, start)
    const to = Math.min(pos + node.nodeSize, end)
    for (let i = from; i < to; i++) chars[i - start] = '`'
  })
  return chars.join('')
}

function hasCodeMark(marks: readonly Mark[]) {
  return marks.some((mark) => mark.type.spec.code)
}

// A delimiter typed inside an inline code span is literal.
function typedCharInCodeSpan(state: EditorState, pos: number) {
  return hasCodeMark(state.storedMarks ?? state.doc.resolve(pos).marks())
}

/// Input rule to create the strikethrough mark.
export const strikethroughInputRule = $inputRule((ctx) => {
  // Match all the text before the caret, so that the handler can find the
  // characters that have a code mark.
  return new InputRule(/[\s\S]*~$/, (state, match, start, end, typed) => {
    if (typedCharInCodeSpan(state, end)) return null

    // The input rule gets at most 500 characters before the caret. Add the
    // character before them, so that the regex can see a tilde run that starts
    // before the window.
    const textblockStart = state.doc.resolve(start).start()
    const windowStart = Math.max(textblockStart, start - 1)
    const prefix = state.doc.textBetween(
      windowStart,
      start,
      undefined,
      '\uFFFC'
    )
    const text = maskCodeText(state, prefix + match[0], windowStart, end)
    const found = strikethroughRegexp.exec(text)
    if (!found || found.index < prefix.length) return null

    const [, delimiter = '', content = ''] = found
    const openStart = windowStart + found.index
    const textStart = openStart + delimiter.length
    const textEnd = textStart + content.length
    // Content that is part of the typed text is not in the document yet.
    if (textEnd > start + match[0].length - typed.length) return null

    const { tr } = state
    const storedMarks = tr.storedMarks ?? []
    if (textEnd < end) tr.delete(textEnd, end)
    tr.delete(openStart, textStart)
    tr.addMark(
      openStart,
      openStart + content.length,
      strikethroughSchema.type(ctx).create()
    )
    tr.setStoredMarks(storedMarks)
    return tr
  })
})

withMeta(strikethroughInputRule, {
  target: 'strikethrough',
  group: 'Strikethrough',
})

/// Keymap for the strikethrough mark.
/// - `Mod-Alt-x` - Toggle the strikethrough mark.
export const strikethroughKeymap = $useKeymap('strikeThroughKeymap', {
  ToggleStrikethrough: {
    shortcuts: 'Mod-Alt-x',
    command: (ctx) => {
      const commands = ctx.get(commandsCtx)
      return () => commands.call(toggleStrikethroughCommand.key)
    },
  },
})

withMeta(strikethroughKeymap.ctx, {
  displayName: 'KeymapCtx<strikethrough>',
  group: 'Strikethrough',
})

withMeta(strikethroughKeymap.shortcuts, {
  displayName: 'Keymap<strikethrough>',
  group: 'Strikethrough',
})
