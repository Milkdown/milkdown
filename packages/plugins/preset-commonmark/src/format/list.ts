import type { Attrs, Node, NodeType } from '@milkdown/prose/model'
import type { Command, Transaction } from '@milkdown/prose/state'

import { liftListItem, wrapRangeInList } from '@milkdown/prose/schema-list'
import { $command } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { bulletListSchema } from '../node/bullet-list'
import { listItemSchema } from '../node/list-item'
import { orderedListSchema } from '../node/ordered-list'

/// A kind of list that [toggleList](#togglelist) can turn blocks into,
/// for example a bullet list, an ordered list or a task list.
export interface ListKind {
  /// The list node of this kind. A block that is in no list is wrapped in
  /// it.
  listType: NodeType
  /// Whether this kind asks for `listType`. With `true`, a list of another
  /// node type is turned into `listType`, and all of its items become
  /// items of this kind. With `false`, the list around the selection stays
  /// as it is, and only the selected items change. That is for a kind that
  /// lives in the attributes of the items alone, such as a task list.
  convertList: boolean
  /// Whether a list item already is of this kind.
  isKind: (item: Node) => boolean
  /// The attributes that turn a list item into this kind. `index` is the
  /// index of the item in `list`.
  itemAttrs: (item: Node, index: number, list: Node) => Attrs
}

// Give the items of `list` from `start` up to `end` the attributes of a kind.
function applyItemAttrs(
  tr: Transaction,
  listPos: number,
  kind: ListKind,
  start: number,
  end: number
) {
  const list = tr.doc.nodeAt(listPos)
  if (!list) return
  list.forEach((item, offset, index) => {
    if (index < start || index >= end) return
    tr.setNodeMarkup(
      listPos + 1 + offset,
      undefined,
      kind.itemAttrs(item, index, list)
    )
  })
}

/// Make a prosemirror command that toggles a [kind of list](#listkind) on
/// the selected blocks. `itemType` is the list item node.
///
/// - Blocks in no list are wrapped in a list of the kind.
/// - Items of the kind are lifted out of their list.
/// - Items of another kind are turned into the kind. They stay where they
///   are, so a nested list stays nested.
///
/// When the command wraps blocks or turns items into the kind, it writes
/// the attributes of the items itself, and needs no plugin to complete
/// them afterwards. Items that it lifts keep their attributes, as with
/// `liftListItem`: a nested item that lands in a list of another kind is
/// not adjusted.
export function toggleList(itemType: NodeType, kind: ListKind): Command {
  return (state, dispatch) => {
    const { $from, $to } = state.selection
    const range = $from.blockRange(
      $to,
      (node) => node.firstChild?.type === itemType
    )

    if (!range) {
      const blocks = $from.blockRange($to)
      if (!blocks) return false
      const tr = state.tr
      if (!wrapRangeInList(dispatch ? tr : null, blocks, kind.listType))
        return false
      if (!dispatch) return true

      const { $from: $start, $to: $end } = tr.selection
      const wrapped = $start.blockRange(
        $end,
        (node) => node.firstChild?.type === itemType
      )
      if (wrapped)
        applyItemAttrs(
          tr,
          $start.before(wrapped.depth),
          kind,
          wrapped.startIndex,
          wrapped.endIndex
        )
      dispatch(tr.scrollIntoView())
      return true
    }

    const list = range.parent
    const convert = kind.convertList && list.type !== kind.listType
    let active = !convert
    for (let i = range.startIndex; active && i < range.endIndex; i++)
      active = kind.isKind(list.child(i))
    if (active) return liftListItem(itemType)(state, dispatch)
    if (!dispatch) return true

    const tr = state.tr
    const listPos = $from.before(range.depth)
    if (convert) {
      // The list keeps the attributes that both list nodes have.
      const attrs: Record<string, unknown> = {}
      for (const name of Object.keys(kind.listType.spec.attrs ?? {}))
        if (name in list.attrs) attrs[name] = list.attrs[name]
      tr.setNodeMarkup(listPos, kind.listType, attrs)
      applyItemAttrs(tr, listPos, kind, 0, list.childCount)
    } else {
      applyItemAttrs(tr, listPos, kind, range.startIndex, range.endIndex)
    }
    dispatch(tr.scrollIntoView())
    return true
  }
}

// The attributes of a list item that say where the item is, not what kind
// of item it is.
const PLACE_ATTRS = ['label', 'listType', 'spread']

// A plain item has no attribute that makes it another kind of item, such
// as the `checked` of a task.
function isPlainItem(item: Node) {
  const defaults = item.type.create().attrs
  return Object.keys(defaults).every(
    (name) => PLACE_ATTRS.includes(name) || item.attrs[name] === defaults[name]
  )
}

function plainItemAttrs(item: Node, listType: string, label: string): Attrs {
  return {
    ...item.type.create().attrs,
    spread: item.attrs.spread,
    listType,
    label,
  }
}

/// A command that toggles a bullet list on the selected blocks.
///
/// - Blocks in no list are wrapped in a bullet list.
/// - Items of a bullet list are lifted out of the list.
/// - An ordered list becomes a bullet list.
/// - Items of another kind, such as tasks, become plain bullet items.
export const toggleBulletListCommand = $command(
  'ToggleBulletList',
  (ctx) => () =>
    toggleList(listItemSchema.type(ctx), {
      listType: bulletListSchema.type(ctx),
      convertList: true,
      isKind: isPlainItem,
      itemAttrs: (item) => plainItemAttrs(item, 'bullet', '•'),
    })
)

withMeta(toggleBulletListCommand, {
  displayName: 'Command<toggleBulletListCommand>',
  group: 'BulletList',
})

/// A command that toggles an ordered list on the selected blocks.
///
/// - Blocks in no list are wrapped in an ordered list.
/// - Items of an ordered list are lifted out of the list.
/// - A bullet list becomes an ordered list.
/// - Items of another kind, such as tasks, become plain ordered items.
export const toggleOrderedListCommand = $command(
  'ToggleOrderedList',
  (ctx) => () =>
    toggleList(listItemSchema.type(ctx), {
      listType: orderedListSchema.type(ctx),
      convertList: true,
      isKind: isPlainItem,
      itemAttrs: (item, index, list) =>
        plainItemAttrs(
          item,
          'ordered',
          `${Number(list.attrs.order ?? 1) + index}.`
        ),
    })
)

withMeta(toggleOrderedListCommand, {
  displayName: 'Command<toggleOrderedListCommand>',
  group: 'OrderedList',
})
