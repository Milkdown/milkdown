import { commandsCtx, remarkStringifyOptionsCtx } from '@milkdown/core'
import { markRule } from '@milkdown/prose'
import { toggleMark } from '@milkdown/prose/commands'
import {
  $command,
  $inputRule,
  $markAttr,
  $markSchema,
  $useKeymap,
} from '@milkdown/utils'

import { maskCodeBackslash, withMeta } from '../__internal__'

/// HTML attributes for the strong mark.
export const strongAttr = $markAttr('strong')

withMeta(strongAttr, {
  displayName: 'Attr<strong>',
  group: 'Strong',
})

/// Strong mark schema.
export const strongSchema = $markSchema('strong', (ctx) => ({
  attrs: {
    marker: {
      default: ctx.get(remarkStringifyOptionsCtx).strong || '*',
      validate: 'string',
    },
  },
  parseDOM: [
    // This works around a Google Docs misbehavior where
    // pasted content will be inexplicably wrapped in `<b>`
    // tags with a font-weight normal.
    {
      tag: 'b',
      getAttrs: (node: HTMLElement) =>
        node.style.fontWeight != 'normal' && null,
    },
    { tag: 'strong' },
    { style: 'font-style', getAttrs: (value) => (value === 'bold') as false },
    { style: 'font-weight=400', clearMark: (m) => m.type.name == 'strong' },
    {
      style: 'font-weight',
      getAttrs: (value: string) =>
        /^(bold(er)?|[5-9]\d{2,})$/.test(value) && null,
    },
  ],
  toDOM: (mark) => ['strong', ctx.get(strongAttr.key)(mark)],
  parseMarkdown: {
    match: (node) => node.type === 'strong',
    runner: (state, node, markType) => {
      if (state.hasMark(markType)) {
        state.next(node.children)
        return
      }
      state.openMark(markType, { marker: node.marker })
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'strong',
    runner: (state, mark) => {
      state.withMark(mark, 'strong', undefined, {
        marker: mark.attrs.marker,
      })
    },
  },
}))

withMeta(strongSchema.mark, {
  displayName: 'MarkSchema<strong>',
  group: 'Strong',
})

withMeta(strongSchema.ctx, {
  displayName: 'MarkSchemaCtx<strong>',
  group: 'Strong',
})

/// A command to toggle the strong mark.
export const toggleStrongCommand = $command('ToggleStrong', (ctx) => () => {
  return toggleMark(strongSchema.type(ctx))
})

withMeta(toggleStrongCommand, {
  displayName: 'Command<toggleStrongCommand>',
  group: 'Strong',
})

/// A input rule that will capture the strong mark.
export const strongInputRule = $inputRule((ctx) => {
  // An opening delimiter next to an alphanumeric character, a colon or a
  // slash must not match. That keeps the rule out of a file path, a URL
  // and an intra-word case such as `a**b**c`. The closing delimiter
  // rejects the same characters, the same as the strike-through rule.
  //
  // The lookbehind before the opening delimiter counts the backslashes. An odd
  // number escapes the delimiter, as in CommonMark. The content reads a
  // backslash and the next character as one unit, so an escaped delimiter is
  // content and does not close the mark. The content can end with one.
  return markRule(
    /(?<![\w:/])(?<=(?<!\\)(?:\\\\)*)(\*\*|__)(?![\s*_])((?:\\[\s\S]|(?!\1)[^\\])+?)(?<!\s|(?<=(?<!\\)(?:\\\\)*)[*_])\1(?![\w/])$/,
    strongSchema.type(ctx),
    {
      transformText: maskCodeBackslash,
      getAttr: (match) => {
        return {
          marker: match[0].startsWith('*') ? '*' : '_',
        }
      },
    }
  )
})

withMeta(strongInputRule, {
  target: 'strong',
  group: 'Strong',
})

/// Keymap for the strong mark.
/// - `Mod-b` - Toggle the strong mark.
export const strongKeymap = $useKeymap('strongKeymap', {
  ToggleBold: {
    shortcuts: ['Mod-b'],
    command: (ctx) => {
      const commands = ctx.get(commandsCtx)
      return () => commands.call(toggleStrongCommand.key)
    },
  },
})

withMeta(strongKeymap.ctx, {
  displayName: 'KeymapCtx<strong>',
  group: 'Strong',
})

withMeta(strongKeymap.shortcuts, {
  displayName: 'Keymap<strong>',
  group: 'Strong',
})
