import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { orderedListSchema } from '../node/ordered-list'

interface ListOrderState {
  labels: ReadonlyMap<number, string>
  decorations: DecorationSet
}

const listOrderPluginKey = new PluginKey<ListOrderState>(
  'MILKDOWN_KEEP_LIST_ORDER'
)

/// Get the label of each item of an ordered list, such as `2.`. The key is
/// the position of the item. An item of a bullet list is not in the map.
///
/// The labels come from `syncListOrderPlugin`. Without that plugin, the map
/// is empty.
export function getListItemLabels(
  state: EditorState
): ReadonlyMap<number, string> {
  return listOrderPluginKey.getState(state)?.labels ?? new Map()
}

/// Get the label of a list item from the decorations that its node view
/// gets. It returns `undefined` for an item of a bullet list.
///
/// ProseMirror updates a node view when its decorations change. Thus a node
/// view that reads the label here also shows the new label when only an
/// item before it changes.
export function getListItemLabel(
  decorations: readonly Decoration[]
): string | undefined {
  return decorations.find((deco) => deco.spec.listItemLabel != null)?.spec
    .listItemLabel
}

/// This plugin gives each item of an ordered list its label. The element of
/// the item gets the attributes `data-label` and `data-list-type`.
///
/// The label is a decoration. It is not in the document, so it makes no
/// transaction, and a peer in collaboration does not get it. The HTML of
/// `getHTML` and of the clipboard also does not have it. Use
/// `getListItemLabels` to read the labels.
export const syncListOrderPlugin = $prose((ctx) => {
  // `previous` is the set of the last document, mapped to `doc`. Only the
  // decorations that change are made again.
  const compute = (doc: Node, previous: DecorationSet): ListOrderState => {
    const type = orderedListSchema.type(ctx)
    const labels = new Map<number, string>()
    const old = new Map(previous.find().map((deco) => [deco.from, deco]))
    const added: Decoration[] = []

    doc.descendants((node, pos, parent, index) => {
      if (parent?.type === type) {
        const label = `${(parent.attrs.order ?? 1) + index}.`
        labels.set(pos, label)

        const to = pos + node.nodeSize
        const deco = old.get(pos)
        if (deco?.to === to && deco.spec.listItemLabel === label)
          old.delete(pos)
        else
          added.push(
            Decoration.node(
              pos,
              to,
              { 'data-label': label, 'data-list-type': 'ordered' },
              { listItemLabel: label }
            )
          )
      }
      return !node.isTextblock
    })

    const decorations = previous.remove([...old.values()]).add(doc, added)
    return { labels, decorations }
  }

  return new Plugin<ListOrderState>({
    key: listOrderPluginKey,
    state: {
      init: (_, { doc }) => compute(doc, DecorationSet.empty),
      apply: (tr, value) =>
        tr.docChanged
          ? compute(tr.doc, value.decorations.map(tr.mapping, tr.doc))
          : value,
    },
    props: {
      decorations: (state) => listOrderPluginKey.getState(state)?.decorations,
    },
  })
})

withMeta(syncListOrderPlugin, {
  displayName: 'Prose<syncListOrderPlugin>',
  group: 'Prose',
})
