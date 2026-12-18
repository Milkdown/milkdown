import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { editorViewCtx } from '@milkdown/core'
import {
  bulletListSchema,
  getCommonmarkFormat,
  listItemSchema,
  toggleList,
  type CommonmarkFormat,
} from '@milkdown/preset-commonmark'
import { findParentNodeType, isMarkActive } from '@milkdown/prose'
import { $command } from '@milkdown/utils'

import { withMeta } from './__internal__'
import { strikethroughSchema } from './mark'

/// A command that toggles a task list on the selected blocks.
///
/// - Blocks in no list are wrapped in a bullet list of unchecked tasks.
/// - Tasks are lifted out of their list.
/// - Other list items become unchecked tasks. Their list stays as it is,
///   so the items of an ordered list become numbered tasks.
export const toggleTaskListCommand = $command(
  'ToggleTaskList',
  (ctx) => () =>
    toggleList(listItemSchema.type(ctx), {
      listType: bulletListSchema.type(ctx),
      convertList: false,
      isKind: (item) => item.attrs.checked != null,
      itemAttrs: (item) => ({
        ...item.attrs,
        checked: item.attrs.checked ?? false,
      }),
    })
)

withMeta(toggleTaskListCommand, {
  displayName: 'Command<toggleTaskListCommand>',
  group: 'ListItem',
})

/// The format at a selection, for the nodes and marks of the commonmark
/// and GFM presets. Read it with [getGfmFormat](#getgfmformat).
export interface GfmFormat extends Omit<CommonmarkFormat, 'list'> {
  /// Whether the strikethrough mark is active.
  strikethrough: boolean
  /// The kind of the innermost list around the start of the selection, or
  /// `null`. It is `task` when the list item at the selection is a task,
  /// in a bullet list and in an ordered list alike.
  list: 'bullet' | 'ordered' | 'task' | null
}

/// Read the [format](#gfmformat) at the selection. It is
/// [getCommonmarkFormat](/preset-commonmark#getcommonmarkformat) with the
/// additions of GFM.
///
/// `state` is the state to read. Default: the state of the editor view.
export function getGfmFormat(
  ctx: Ctx,
  state: EditorState = ctx.get(editorViewCtx).state
): GfmFormat {
  const format = getCommonmarkFormat(ctx, state)
  const { nodes, marks } = state.schema
  const item = findParentNodeType(
    state.selection.$from,
    nodes[listItemSchema.id]!
  )
  // The strikethrough can be left out of the preset with `withoutGroups`.
  const strikethrough = marks[strikethroughSchema.id]

  return {
    ...format,
    strikethrough: !!strikethrough && isMarkActive(state, strikethrough),
    list: item && item.node.attrs.checked != null ? 'task' : format.list,
  }
}
