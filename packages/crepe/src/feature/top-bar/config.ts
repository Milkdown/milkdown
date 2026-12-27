import type { Ctx } from '@milkdown/kit/ctx'

import { imageBlockSchema } from '@milkdown/kit/component/image-block'
import { toggleLinkCommand } from '@milkdown/kit/component/link-tooltip'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  addBlockTypeCommand,
  blockquoteSchema,
  codeBlockSchema,
  emphasisSchema,
  headingSchema,
  hrSchema,
  inlineCodeSchema,
  paragraphSchema,
  selectTextNearPosCommand,
  setBlockTypeCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  linkSchema,
  strongSchema,
} from '@milkdown/kit/preset/commonmark'
import {
  createTable,
  footnoteReferenceSchema,
  getGfmFormat,
  insertFootnoteCommand,
  strikethroughSchema,
  toggleStrikethroughCommand,
  toggleTaskListCommand,
} from '@milkdown/kit/preset/gfm'
import { isMarkActive } from '@milkdown/kit/prose'

import type { TopBarFeatureConfig } from '.'
import type { CrepeLocale } from '../../core/locale'

import { useCrepeFeatures, useCrepeLocale } from '../../core/slice'
import { CrepeFeature } from '../../feature'
import {
  boldIcon,
  bulletListIcon,
  chevronDownIcon,
  codeBlockIcon,
  codeIcon,
  diagramIcon,
  dividerIcon,
  footnoteIcon,
  functionsIcon,
  imageIcon,
  italicIcon,
  linkIcon,
  orderedListIcon,
  quoteIcon,
  strikethroughIcon,
  tableIcon,
  todoListIcon,
} from '../../icons'
import {
  dropEmptyGroups,
  inSchema,
  isInFrontmatter,
  touchesFrontmatter,
} from '../../utils/checker'
import { GroupBuilder } from '../../utils/group-builder'

export interface TopBarSelectorOption {
  label: string
  onSelect: (ctx: Ctx) => void
}

export interface TopBarSelector {
  options: TopBarSelectorOption[]
  activeLabel: (ctx: Ctx) => string
  chevronIcon?: string
}

export type TopBarItem = {
  active: (ctx: Ctx) => boolean
  icon: string
  /// Accessible name for the button, rendered as `title` and
  /// `aria-label`. Without it the button exposes no name, because its
  /// only content is an SVG.
  label?: string
  /// Whether the item cannot run at the current selection. A disabled
  /// button is rendered with the `disabled` attribute, so it ignores
  /// presses and leaves the tab order. A disabled selector also closes
  /// its dropdown. It is checked again on every editor update.
  disabled?: (ctx: Ctx) => boolean
  selector?: TopBarSelector
}

export type HeadingOption = {
  label: string
  level: number | null
}

export const defaultHeadingOptions: HeadingOption[] = [
  { label: 'Paragraph', level: null },
  { label: 'Heading 1', level: 1 },
  { label: 'Heading 2', level: 2 },
  { label: 'Heading 3', level: 3 },
  { label: 'Heading 4', level: 4 },
  { label: 'Heading 5', level: 5 },
  { label: 'Heading 6', level: 6 },
]

/// The options of the heading selector, worded by the locale.
function localizedHeadingOptions(locale: CrepeLocale): HeadingOption[] {
  return [
    { label: locale['block.paragraph'], level: null },
    { label: locale['block.heading1'], level: 1 },
    { label: locale['block.heading2'], level: 2 },
    { label: locale['block.heading3'], level: 3 },
    { label: locale['block.heading4'], level: 4 },
    { label: locale['block.heading5'], level: 5 },
    { label: locale['block.heading6'], level: 6 },
  ]
}

export function getCurrentHeading(
  ctx: Ctx,
  options?: HeadingOption[]
): HeadingOption {
  const headingOptions = options ?? defaultHeadingOptions
  const view = ctx.get(editorViewCtx)
  const { $from } = view.state.selection
  const node = $from.parent

  const paragraphOption =
    headingOptions.find((o) => o.level === null) ?? headingOptions[0]!

  if (node.type === headingSchema.type(ctx)) {
    const level = node.attrs.level as number
    return headingOptions.find((o) => o.level === level) ?? paragraphOption
  }

  return paragraphOption
}

export function setHeading(ctx: Ctx, level: number | null) {
  const commands = ctx.get(commandsCtx)
  if (level === null || level === undefined) {
    const paragraph = paragraphSchema.type(ctx)
    commands.call(setBlockTypeCommand.key, { nodeType: paragraph })
  } else {
    const heading = headingSchema.type(ctx)
    commands.call(setBlockTypeCommand.key, {
      nodeType: heading,
      attrs: { level },
    })
  }
}

export function buildHeadingSelector(
  headingOptions?: HeadingOption[],
  chevronIcon?: string
): TopBarItem {
  const options = headingOptions ?? defaultHeadingOptions
  return {
    icon: '',
    active: () => false,
    selector: {
      chevronIcon: chevronIcon ?? chevronDownIcon,
      activeLabel: (ctx) => getCurrentHeading(ctx, options).label,
      options: options.map((opt) => ({
        label: opt.label,
        onSelect: (ctx) => setHeading(ctx, opt.level),
      })),
    },
  }
}

function inFrontmatter(ctx: Ctx) {
  return isInFrontmatter(ctx.get(editorViewCtx).state.selection)
}

function touchesMatter(ctx: Ctx) {
  return touchesFrontmatter(ctx.get(editorViewCtx).state.selection)
}

// Whether the item turns the selected blocks into other blocks.
function isBlockItem(key: string) {
  switch (key) {
    case 'heading-selector':
    case 'bullet-list':
    case 'ordered-list':
    case 'task-list':
    case 'code-block':
    case 'quote':
      return true
    default:
      return false
  }
}

export function getGroups(config: TopBarFeatureConfig | undefined, ctx: Ctx) {
  const locale = useCrepeLocale(ctx)
  const flags = useCrepeFeatures(ctx).get()
  const isLatexEnabled = flags.includes(CrepeFeature.Latex)
  const isMermaidEnabled = flags.includes(CrepeFeature.Mermaid)
  const isImageBlockEnabled = flags.includes(CrepeFeature.ImageBlock)
  const isTableEnabled = flags.includes(CrepeFeature.Table)

  const groupBuilder = new GroupBuilder<TopBarItem>()

  // An item of a format that is excluded from the editor is left out.
  const has = (type: { id: string }) => inSchema(ctx, type)

  const headingGroup = groupBuilder.addGroup('heading', 'Heading')
  if (has(headingSchema)) {
    headingGroup.addItem('heading-selector', {
      ...buildHeadingSelector(
        config?.headingOptions ?? localizedHeadingOptions(locale),
        config?.chevronDownIcon
      ),
    })
  }

  const formattingGroup = groupBuilder.addGroup('formatting', 'Formatting')
  if (has(strongSchema)) {
    formattingGroup.addItem('bold', {
      icon: config?.boldIcon ?? boldIcon,
      label: config?.boldLabel ?? locale['format.bold'],
      active: (ctx) => getGfmFormat(ctx).strong,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleStrongCommand.key)
      },
    })
  }
  if (has(emphasisSchema)) {
    formattingGroup.addItem('italic', {
      icon: config?.italicIcon ?? italicIcon,
      label: config?.italicLabel ?? locale['format.italic'],
      active: (ctx) => getGfmFormat(ctx).emphasis,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleEmphasisCommand.key)
      },
    })
  }
  if (has(strikethroughSchema)) {
    formattingGroup.addItem('strikethrough', {
      icon: config?.strikethroughIcon ?? strikethroughIcon,
      label: config?.strikethroughLabel ?? locale['format.strikethrough'],
      active: (ctx) => getGfmFormat(ctx).strikethrough,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleStrikethroughCommand.key)
      },
    })
  }
  if (has(inlineCodeSchema)) {
    formattingGroup.addItem('code', {
      icon: config?.codeIcon ?? codeIcon,
      label: config?.codeLabel ?? locale['format.inlineCode'],
      active: (ctx) => getGfmFormat(ctx).inlineCode,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleInlineCodeCommand.key)
      },
    })
  }

  groupBuilder
    .addGroup('list', 'List')
    .addItem('bullet-list', {
      icon: config?.bulletListIcon ?? bulletListIcon,
      label: config?.bulletListLabel ?? locale['block.bulletList'],
      active: (ctx) => getGfmFormat(ctx).list === 'bullet',
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleBulletListCommand.key)
      },
    })
    .addItem('ordered-list', {
      icon: config?.orderedListIcon ?? orderedListIcon,
      label: config?.orderedListLabel ?? locale['block.orderedList'],
      active: (ctx) => getGfmFormat(ctx).list === 'ordered',
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleOrderedListCommand.key)
      },
    })
    .addItem('task-list', {
      icon: config?.taskListIcon ?? todoListIcon,
      label: config?.taskListLabel ?? locale['block.taskList'],
      active: (ctx) => getGfmFormat(ctx).list === 'task',
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleTaskListCommand.key)
      },
    })

  const insertGroup = groupBuilder.addGroup('insert', 'Insert')
  if (has(linkSchema) && flags.includes(CrepeFeature.LinkTooltip)) {
    insertGroup.addItem('link', {
      icon: config?.linkIcon ?? linkIcon,
      label: config?.linkLabel ?? locale['format.link'],
      active: (ctx) =>
        isMarkActive(ctx.get(editorViewCtx).state, linkSchema.type(ctx)),
      onRun: (ctx) => {
        const view = ctx.get(editorViewCtx)
        const { state } = view
        const markType = linkSchema.type(ctx)

        // When cursor is inside a link with empty selection,
        // remove the stored link mark so next input won't be a link
        if (state.selection.empty && isMarkActive(state, markType)) {
          view.dispatch(state.tr.removeStoredMark(markType))
          return
        }

        const commands = ctx.get(commandsCtx)
        commands.call(toggleLinkCommand.key)
      },
    })
  }

  if (isImageBlockEnabled) {
    insertGroup.addItem('image', {
      icon: config?.imageIcon ?? imageIcon,
      label: config?.imageLabel ?? locale['block.image'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const imageBlock = imageBlockSchema.type(ctx)
        commands.call(addBlockTypeCommand.key, { nodeType: imageBlock })
      },
    })
  }

  if (isTableEnabled) {
    insertGroup.addItem('table', {
      icon: config?.tableIcon ?? tableIcon,
      label: config?.tableLabel ?? locale['block.table'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const view = ctx.get(editorViewCtx)
        const { from } = view.state.selection
        commands.call(addBlockTypeCommand.key, {
          nodeType: createTable(ctx, 3, 3),
        })
        commands.call(selectTextNearPosCommand.key, { pos: from })
      },
    })
  }

  if (has(footnoteReferenceSchema)) {
    insertGroup.addItem('footnote', {
      icon: config?.footnoteIcon ?? footnoteIcon,
      label: config?.footnoteLabel ?? locale['format.footnote'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(insertFootnoteCommand.key)
      },
    })
  }

  const blockGroup = groupBuilder.addGroup('block', 'Block')
  if (has(codeBlockSchema)) {
    blockGroup.addItem('code-block', {
      icon: config?.codeBlockIcon ?? codeBlockIcon,
      label: config?.codeBlockLabel ?? locale['block.codeBlock'],
      active: (ctx) =>
        getGfmFormat(ctx).block === codeBlockSchema.type(ctx).name,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const codeBlock = codeBlockSchema.type(ctx)
        commands.call(setBlockTypeCommand.key, { nodeType: codeBlock })
      },
    })
  }

  if (isLatexEnabled) {
    blockGroup.addItem('math', {
      icon: config?.mathIcon ?? functionsIcon,
      label: config?.mathLabel ?? locale['block.mathBlock'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const codeBlock = codeBlockSchema.type(ctx)
        commands.call(addBlockTypeCommand.key, {
          nodeType: codeBlock,
          attrs: { language: 'LaTeX' },
        })
      },
    })
  }

  if (isMermaidEnabled) {
    blockGroup.addItem('diagram', {
      icon: config?.diagramIcon ?? diagramIcon,
      label: config?.diagramLabel ?? locale['block.diagram'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const codeBlock = codeBlockSchema.type(ctx)
        commands.call(addBlockTypeCommand.key, {
          nodeType: codeBlock,
          attrs: { language: 'mermaid' },
        })
      },
    })
  }

  const moreGroup = groupBuilder.addGroup('more', 'More')
  if (has(blockquoteSchema)) {
    moreGroup.addItem('quote', {
      icon: config?.quoteIcon ?? quoteIcon,
      label: config?.quoteLabel ?? locale['block.quote'],
      active: (ctx) => getGfmFormat(ctx).blockquote,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(toggleBlockquoteCommand.key)
      },
    })
  }
  if (has(hrSchema)) {
    moreGroup.addItem('hr', {
      icon: config?.hrIcon ?? dividerIcon,
      label: config?.hrLabel ?? locale['block.divider'],
      active: () => false,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx)
        const hr = hrSchema.type(ctx)
        commands.call(addBlockTypeCommand.key, { nodeType: hr })
      },
    })
  }

  // The frontmatter is not a block of the body. An item of Crepe would
  // turn it into another block, or put a block or a mark in it, so every
  // one of them is disabled there. An item that turns blocks into other
  // blocks is also disabled when the selection covers a part of the
  // frontmatter, such as after select-all. The editor refuses the change
  // of the frontmatter, and with it the change of the other blocks. The
  // selector then names the frontmatter.
  groupBuilder.build().forEach((group) => {
    group.items.forEach((item) => {
      item.disabled = isBlockItem(item.key) ? touchesMatter : inFrontmatter
      const { selector } = item
      if (!selector) return
      item.selector = {
        ...selector,
        activeLabel: (ctx) =>
          touchesMatter(ctx)
            ? useCrepeLocale(ctx)['block.frontmatter']
            : selector.activeLabel(ctx),
      }
    })
  })

  const dropEmpty = dropEmptyGroups(groupBuilder.build())
  config?.buildTopBar?.(groupBuilder)

  return dropEmpty(groupBuilder.build())
}
