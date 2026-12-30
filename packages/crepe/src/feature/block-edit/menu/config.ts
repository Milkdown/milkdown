import type { Ctx } from '@milkdown/kit/ctx'
import type {
  InsertMdxJsxPayload,
  MdxComponentsConfig,
} from '@milkdown/kit/plugin/mdx'

import { imageBlockSchema } from '@milkdown/kit/component/image-block'
import { commandsCtx, editorStateCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  addBlockTypeCommand,
  blockquoteSchema,
  bulletListSchema,
  clearTextInCurrentBlockCommand,
  codeBlockSchema,
  headingSchema,
  hrSchema,
  listItemSchema,
  orderedListSchema,
  paragraphSchema,
  selectTextNearPosCommand,
  setBlockTypeCommand,
  wrapInBlockTypeCommand,
} from '@milkdown/kit/preset/commonmark'
import { createTable } from '@milkdown/kit/preset/gfm'
import { type Transaction, TextSelection } from '@milkdown/kit/prose/state'

import type { BlockEditFeatureConfig } from '../index'
import type { SlashMenuItem } from './utils'

import { useCrepeFeatures, useCrepeLocale } from '../../../core/slice'
import { CrepeFeature } from '../../../feature'
import {
  bulletListIcon,
  codeIcon,
  componentIcon,
  dataObjectIcon,
  diagramIcon,
  dividerIcon,
  functionsIcon,
  h1Icon,
  h2Icon,
  h3Icon,
  h4Icon,
  h5Icon,
  h6Icon,
  imageIcon,
  orderedListIcon,
  quoteIcon,
  tableIcon,
  textIcon,
  todoListIcon,
} from '../../../icons'
import { dropEmptyGroups, inSchema } from '../../../utils/checker'
import { GroupBuilder, type MenuItemGroup } from '../../../utils/group-builder'

/// An element with no content has no place for the cursor. The cursor goes
/// to the paragraph after it, as it does when the tag of the element is
/// typed. A paragraph is added when there is none.
function moveCursorAfter(ctx: Ctx, start: number) {
  const view = ctx.get(editorViewCtx)
  const { state } = view
  const element = state.doc.nodeAt(start)
  if (element?.type.name !== 'mdx_jsx_flow' || element.childCount > 0) return

  const after = start + element.nodeSize
  const $after = state.doc.resolve(after)
  const tr = state.tr
  if (!$after.nodeAfter?.isTextblock) {
    const paragraph = paragraphSchema.type(ctx)
    const index = $after.index()
    if (!$after.parent.canReplaceWith(index, index, paragraph)) return
    tr.insert(after, paragraph.create())
  }
  view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView()
  )
}

/// Whether the document starts with a frontmatter. The node is found by
/// its name, so this needs no import of the frontmatter plugin.
function hasFrontmatter(ctx: Ctx) {
  // The view has the current state, also after a host gave it a new one.
  // The menu of a host can ask for the items while the view is made. The
  // view is not in the ctx then, but the state is.
  const view = ctx.use(editorViewCtx)
  const state = view.hasValue ? view.get().state : ctx.get(editorStateCtx)
  return state.doc.firstChild?.type.name === 'frontmatter'
}

/// Add a frontmatter for the slash item, in one transaction, so that one
/// undo takes it back. The text of the slash goes away. The empty block of
/// the slash goes away too, with the containers that hold only that
/// block, when their parent can be without them. Else it stays.
function insertFrontmatterFromSlash(ctx: Ctx) {
  // The document can get a frontmatter while the menu is open. The
  // command would then only move the caret, so the item does nothing.
  if (hasFrontmatter(ctx)) return
  const view = ctx.get(editorViewCtx)
  const { state } = view
  const { $from, to } = state.selection
  const tr = state.tr.delete($from.start(), to)
  const block = $from.before()

  // The command is read by its string key, so the slash menu does not
  // bundle the frontmatter plugin. It runs on the state after the text is
  // gone, and its steps go into the same transaction.
  const insert = ctx.get(commandsCtx).get('InsertFrontmatter')()
  let inserted: Transaction | null = null
  const ok = insert(state.apply(tr), (result) => {
    inserted = result
  })
  if (!ok || !inserted) return
  const { steps, selection } = inserted as Transaction
  steps.forEach((step) => tr.step(step))
  const caret = selection.from

  const $block = tr.doc.resolve(tr.mapping.map(block) + 1)
  if ($block.parent.content.size === 0) {
    let depth = $block.depth
    // A cell of a table stays, also when it is empty. Without it, the
    // cells after it move to the wrong column.
    while (
      depth > 1 &&
      $block.node(depth - 1).childCount === 1 &&
      !$block.node(depth - 1).type.spec.tableRole
    )
      depth--
    const index = $block.index(depth - 1)
    if ($block.node(depth - 1).canReplace(index, index + 1))
      tr.delete($block.before(depth), $block.after(depth))
  }
  // The caret is in the frontmatter, before the deleted block.
  tr.setSelection(TextSelection.create(tr.doc, caret))
  view.dispatch(tr.scrollIntoView())
}

export function getGroups(
  filter: string | undefined,
  config: BlockEditFeatureConfig | undefined,
  ctx: Ctx
) {
  const locale = useCrepeLocale(ctx)
  const flags = useCrepeFeatures(ctx).get()
  const isLatexEnabled = flags.includes(CrepeFeature.Latex)
  const isMermaidEnabled = flags.includes(CrepeFeature.Mermaid)
  const isImageBlockEnabled = flags.includes(CrepeFeature.ImageBlock)
  const isTableEnabled = flags.includes(CrepeFeature.Table)
  const isMdxEnabled = flags.includes(CrepeFeature.Mdx)
  const isFrontmatterEnabled = flags.includes(CrepeFeature.Frontmatter)

  // An item of a format that is excluded from the editor is left out.
  const hasHeading = inSchema(ctx, headingSchema)
  const hasBlockquote = inSchema(ctx, blockquoteSchema)
  const hasHr = inSchema(ctx, hrSchema)
  const hasCodeBlock = inSchema(ctx, codeBlockSchema)

  const groupBuilder = new GroupBuilder<SlashMenuItem>()
  if (config?.textGroup !== null) {
    const textGroup = groupBuilder.addGroup(
      'text',
      config?.textGroup?.label ?? locale['slashMenu.textGroup']
    )
    if (config?.textGroup?.text !== null) {
      textGroup.addItem('text', {
        label: config?.textGroup?.text?.label ?? locale['slashMenu.text'],
        icon: config?.textGroup?.text?.icon ?? textIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const paragraph = paragraphSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: paragraph,
          })
        },
      })
    }

    if (config?.textGroup?.h1 !== null && hasHeading) {
      textGroup.addItem('h1', {
        label: config?.textGroup?.h1?.label ?? locale['block.heading1'],
        icon: config?.textGroup?.h1?.icon ?? h1Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 1,
            },
          })
        },
      })
    }

    if (config?.textGroup?.h2 !== null && hasHeading) {
      textGroup.addItem('h2', {
        label: config?.textGroup?.h2?.label ?? locale['block.heading2'],
        icon: config?.textGroup?.h2?.icon ?? h2Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 2,
            },
          })
        },
      })
    }

    if (config?.textGroup?.h3 !== null && hasHeading) {
      textGroup.addItem('h3', {
        label: config?.textGroup?.h3?.label ?? locale['block.heading3'],
        icon: config?.textGroup?.h3?.icon ?? h3Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 3,
            },
          })
        },
      })
    }

    if (config?.textGroup?.h4 !== null && hasHeading) {
      textGroup.addItem('h4', {
        label: config?.textGroup?.h4?.label ?? locale['block.heading4'],
        icon: config?.textGroup?.h4?.icon ?? h4Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 4,
            },
          })
        },
      })
    }

    if (config?.textGroup?.h5 !== null && hasHeading) {
      textGroup.addItem('h5', {
        label: config?.textGroup?.h5?.label ?? locale['block.heading5'],
        icon: config?.textGroup?.h5?.icon ?? h5Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 5,
            },
          })
        },
      })
    }

    if (config?.textGroup?.h6 !== null && hasHeading) {
      textGroup.addItem('h6', {
        label: config?.textGroup?.h6?.label ?? locale['block.heading6'],
        icon: config?.textGroup?.h6?.icon ?? h6Icon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const heading = headingSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: heading,
            attrs: {
              level: 6,
            },
          })
        },
      })
    }

    if (config?.textGroup?.quote !== null && hasBlockquote) {
      textGroup.addItem('quote', {
        label: config?.textGroup?.quote?.label ?? locale['block.quote'],
        icon: config?.textGroup?.quote?.icon ?? quoteIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const blockquote = blockquoteSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(wrapInBlockTypeCommand.key, {
            nodeType: blockquote,
          })
        },
      })
    }

    if (config?.textGroup?.divider !== null && hasHr) {
      textGroup.addItem('divider', {
        label: config?.textGroup?.divider?.label ?? locale['block.divider'],
        icon: config?.textGroup?.divider?.icon ?? dividerIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const hr = hrSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(addBlockTypeCommand.key, {
            nodeType: hr,
          })
        },
      })
    }
  }

  if (config?.listGroup !== null) {
    const listGroup = groupBuilder.addGroup(
      'list',
      config?.listGroup?.label ?? locale['slashMenu.listGroup']
    )
    if (config?.listGroup?.bulletList !== null) {
      listGroup.addItem('bullet-list', {
        label:
          config?.listGroup?.bulletList?.label ??
          locale['slashMenu.bulletList'],
        icon: config?.listGroup?.bulletList?.icon ?? bulletListIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const bulletList = bulletListSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(wrapInBlockTypeCommand.key, {
            nodeType: bulletList,
          })
        },
      })
    }

    if (config?.listGroup?.orderedList !== null) {
      listGroup.addItem('ordered-list', {
        label:
          config?.listGroup?.orderedList?.label ??
          locale['slashMenu.orderedList'],
        icon: config?.listGroup?.orderedList?.icon ?? orderedListIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const orderedList = orderedListSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(wrapInBlockTypeCommand.key, {
            nodeType: orderedList,
          })
        },
      })
    }

    if (config?.listGroup?.taskList !== null) {
      listGroup.addItem('task-list', {
        label:
          config?.listGroup?.taskList?.label ?? locale['slashMenu.taskList'],
        icon: config?.listGroup?.taskList?.icon ?? todoListIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const listItem = listItemSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(wrapInBlockTypeCommand.key, {
            nodeType: listItem,
            attrs: { checked: false },
          })
        },
      })
    }
  }

  if (config?.advancedGroup !== null) {
    const advancedGroup = groupBuilder.addGroup(
      'advanced',
      config?.advancedGroup?.label ?? locale['slashMenu.advancedGroup']
    )

    if (config?.advancedGroup?.image !== null && isImageBlockEnabled) {
      advancedGroup.addItem('image', {
        label: config?.advancedGroup?.image?.label ?? locale['block.image'],
        icon: config?.advancedGroup?.image?.icon ?? imageIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const imageBlock = imageBlockSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(addBlockTypeCommand.key, {
            nodeType: imageBlock,
          })
        },
      })
    }

    if (config?.advancedGroup?.codeBlock !== null && hasCodeBlock) {
      advancedGroup.addItem('code', {
        label:
          config?.advancedGroup?.codeBlock?.label ??
          locale['slashMenu.codeBlock'],
        icon: config?.advancedGroup?.codeBlock?.icon ?? codeIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const codeBlock = codeBlockSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(setBlockTypeCommand.key, {
            nodeType: codeBlock,
          })
        },
      })
    }

    if (config?.advancedGroup?.table !== null && isTableEnabled) {
      advancedGroup.addItem('table', {
        label: config?.advancedGroup?.table?.label ?? locale['block.table'],
        icon: config?.advancedGroup?.table?.icon ?? tableIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const view = ctx.get(editorViewCtx)

          commands.call(clearTextInCurrentBlockCommand.key)

          // record the position before the table is inserted
          const { from } = view.state.selection
          commands.call(addBlockTypeCommand.key, {
            nodeType: createTable(ctx, 3, 3),
          })

          commands.call(selectTextNearPosCommand.key, {
            pos: from,
          })
        },
      })
    }

    if (config?.advancedGroup?.math !== null && isLatexEnabled) {
      advancedGroup.addItem('math', {
        label: config?.advancedGroup?.math?.label ?? locale['slashMenu.math'],
        icon: config?.advancedGroup?.math?.icon ?? functionsIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const codeBlock = codeBlockSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(addBlockTypeCommand.key, {
            nodeType: codeBlock,
            attrs: { language: 'LaTeX' },
          })
        },
      })
    }

    if (config?.advancedGroup?.diagram !== null && isMermaidEnabled) {
      advancedGroup.addItem('diagram', {
        label: config?.advancedGroup?.diagram?.label ?? locale['block.diagram'],
        icon: config?.advancedGroup?.diagram?.icon ?? diagramIcon,
        onRun: (ctx) => {
          const commands = ctx.get(commandsCtx)
          const codeBlock = codeBlockSchema.type(ctx)

          commands.call(clearTextInCurrentBlockCommand.key)
          commands.call(addBlockTypeCommand.key, {
            nodeType: codeBlock,
            attrs: { language: 'mermaid' },
          })
        },
      })
    }

    // A document has one frontmatter at most. When it has one, the item
    // is left out. The command is called by its string key, so the slash
    // menu does not bundle the frontmatter plugin.
    if (
      config?.advancedGroup?.frontmatter !== null &&
      isFrontmatterEnabled &&
      !hasFrontmatter(ctx)
    ) {
      advancedGroup.addItem('frontmatter', {
        label:
          config?.advancedGroup?.frontmatter?.label ??
          locale['block.frontmatter'],
        icon: config?.advancedGroup?.frontmatter?.icon ?? dataObjectIcon,
        onRun: insertFrontmatterFromSlash,
      })
    }
  }

  // The slice and the command are read by their string keys, so the slash
  // menu does not bundle the MDX plugin. They are there when the MDX
  // feature is on.
  if (
    config?.componentGroup !== null &&
    isMdxEnabled &&
    ctx?.isInjected('mdxComponentsConfig')
  ) {
    const { components } = ctx.get<MdxComponentsConfig, 'mdxComponentsConfig'>(
      'mdxComponentsConfig'
    )
    const names = Object.keys(components)
    if (names.length > 0) {
      const componentGroup = groupBuilder.addGroup(
        'component',
        config?.componentGroup?.label ?? locale['slashMenu.componentGroup']
      )
      names.forEach((name) => {
        const spec = components[name]!
        componentGroup.addItem(`component-${name}`, {
          label: spec.label ?? name,
          icon: spec.icon ?? componentIcon,
          onRun: (ctx) => {
            const commands = ctx.get(commandsCtx)
            const view = ctx.get(editorViewCtx)

            commands.call(clearTextInCurrentBlockCommand.key)
            const start = view.state.selection.$from.before()
            const payload: InsertMdxJsxPayload = { name }
            if (!commands.call('InsertMdxJsx', payload)) return
            if (spec.content === 'none') moveCursorAfter(ctx, start)
          },
        })
      })
    }
  }

  const dropEmpty = dropEmptyGroups(groupBuilder.build())
  config?.buildMenu?.(groupBuilder)

  let groups = dropEmpty(groupBuilder.build())

  if (filter) {
    groups = groups
      .map((group) => {
        const items = group.items.filter((item) =>
          item.label.toLowerCase().includes(filter.toLowerCase())
        )

        return {
          ...group,
          items,
        }
      })
      .filter((group) => group.items.length > 0)
  }

  const items = groups.flatMap((groups) => groups.items)
  items.forEach((item, index) => {
    Object.assign(item, { index })
  })

  groups.reduce((acc, group) => {
    const end = acc + group.items.length
    Object.assign(group, {
      range: [acc, end],
    })
    return end
  }, 0)

  return {
    groups: groups as MenuItemGroup<SlashMenuItem>[],
    size: items.length,
  }
}
