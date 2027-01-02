import type { MarkType } from '@milkdown/prose/model'

import { commandsCtx } from '@milkdown/core'
import { isMarkActive, markRule } from '@milkdown/prose'
import {
  $command,
  $inputRule,
  $markAttr,
  $markSchema,
  $useKeymap,
} from '@milkdown/utils'

import { maskCodeBackslash, withMeta } from '../__internal__'

/// HTML attributes for the inlineCode mark.
export const inlineCodeAttr = $markAttr('inlineCode')

withMeta(inlineCodeAttr, {
  displayName: 'Attr<inlineCode>',
  group: 'InlineCode',
})

/// InlineCode mark schema.
export const inlineCodeSchema = $markSchema('inlineCode', (ctx) => ({
  priority: 100,
  code: true,
  // A code span has a closed end. Text typed after it stays outside it,
  // and typing is the only way to leave a span that ends a block. A code
  // mark on a delimiter also stays meaningful, because the delimiter
  // then sits inside the span. The mark input rules read that state.
  inclusive: false,
  parseDOM: [{ tag: 'code' }],
  toDOM: (mark) => ['code', ctx.get(inlineCodeAttr.key)(mark)],
  parseMarkdown: {
    match: (node) => node.type === 'inlineCode',
    runner: (state, node, markType) => {
      state.openMark(markType)
      state.addText(node.value as string)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'inlineCode',
    runner: (state, mark, node) => {
      // A code span holds text only. Let every other node, such as an image
      // or a soft break, write itself outside the span.
      if (!node.isText) return false

      state.withMark(mark, 'inlineCode', node.text)
      return true
    },
  },
}))

withMeta(inlineCodeSchema.mark, {
  displayName: 'MarkSchema<inlineCode>',
  group: 'InlineCode',
})

withMeta(inlineCodeSchema.ctx, {
  displayName: 'MarkSchemaCtx<inlineCode>',
  group: 'InlineCode',
})

/// A command to toggle the inlineCode mark. With a caret, it toggles the
/// mark for the next typed character.
export const toggleInlineCodeCommand = $command(
  'ToggleInlineCode',
  (ctx) => () => (state, dispatch) => {
    const { selection, tr } = state
    const { from, to, $from } = selection
    if (selection.empty) {
      const type = inlineCodeSchema.type(ctx)
      if (!$from.parent.type.allowsMarkType(type)) return false
      // A caret has no text to mark. Set the mark for the next typed
      // character instead. Code takes no other mark, as below.
      dispatch?.(
        isMarkActive(state, type)
          ? tr.removeStoredMark(type)
          : tr.setStoredMarks([type.create()])
      )
      return true
    }

    const has = state.doc.rangeHasMark(from, to, inlineCodeSchema.type(ctx))
    // remove exists inlineCode mark if have
    if (has) {
      dispatch?.(tr.removeMark(from, to, inlineCodeSchema.type(ctx)))
      return true
    }

    const restMarksName = Object.keys(state.schema.marks).filter(
      (x) => x !== inlineCodeSchema.type.name
    )

    restMarksName
      .map((name) => state.schema.marks[name] as MarkType)
      .forEach((t) => {
        tr.removeMark(from, to, t)
      })

    dispatch?.(tr.addMark(from, to, inlineCodeSchema.type(ctx).create()))
    return true
  }
)

withMeta(toggleInlineCodeCommand, {
  displayName: 'Command<toggleInlineCodeCommand>',
  group: 'InlineCode',
})

/// Input rule for create inlineCode mark.
export const inlineCodeInputRule = $inputRule((ctx) => {
  // An odd number of backslashes escapes the opening backtick. A backslash
  // before the closing backtick is literal, as in CommonMark.
  return markRule(
    /(?<=(?<!\\)(?:\\\\)*)(?:`)([^`]+)(?:`)$/,
    inlineCodeSchema.type(ctx),
    { transformText: maskCodeBackslash }
  )
})

withMeta(inlineCodeInputRule, {
  target: 'inlineCodeInputRule',
  group: 'InlineCode',
})

/// Keymap for the inlineCode mark.
/// - `Mod-e` - Toggle the inlineCode mark.
export const inlineCodeKeymap = $useKeymap('inlineCodeKeymap', {
  ToggleInlineCode: {
    shortcuts: 'Mod-e',
    command: (ctx) => {
      const commands = ctx.get(commandsCtx)
      return () => commands.call(toggleInlineCodeCommand.key)
    },
  },
})

withMeta(inlineCodeKeymap.ctx, {
  displayName: 'KeymapCtx<inlineCode>',
  group: 'InlineCode',
})

withMeta(inlineCodeKeymap.shortcuts, {
  displayName: 'Keymap<inlineCode>',
  group: 'InlineCode',
})
