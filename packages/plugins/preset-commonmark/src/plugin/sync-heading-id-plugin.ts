import type { Node } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { headingIdGenerator, headingSchema } from '../node/heading'

interface HeadingIdState {
  ids: ReadonlyMap<number, string>
  decorations: DecorationSet
}

const headingIdPluginKey = new PluginKey<HeadingIdState>('MILKDOWN_HEADING_ID')

/// Get the id of each heading in the document. The key is the position of
/// the heading. A heading with no text has no id. When two headings give
/// the same id, the later one gets a suffix, such as `-#2`.
///
/// The ids come from `syncHeadingIdPlugin`. Without that plugin, the map is
/// empty.
export function getHeadingIds(state: EditorState): ReadonlyMap<number, string> {
  return headingIdPluginKey.getState(state)?.ids ?? new Map()
}

/// This plugin gives each heading element an id. It uses the
/// `headingIdGenerator` to make the id from the heading.
///
/// The id is a decoration. It is not in the document, so it makes no
/// transaction, and a peer in collaboration does not get it. The HTML of
/// `getHTML` and of the clipboard also does not have it. Use
/// `getHeadingIds` or the `outline` macro to read the ids.
export const syncHeadingIdPlugin = $prose((ctx) => {
  // `previous` is the set of the last document, mapped to `doc`. A new set
  // for all headings costs the number of headings times the number of
  // blocks, so only the decorations that change are made again.
  const compute = (doc: Node, previous: DecorationSet): HeadingIdState => {
    const getId = ctx.get(headingIdGenerator.key)
    const type = headingSchema.type(ctx)
    const ids = new Map<number, string>()
    const counts = new Map<string, number>()
    const old = new Map(previous.find().map((deco) => [deco.from, deco]))
    const added: Decoration[] = []

    doc.descendants((node, pos) => {
      if (node.type !== type) return !node.isTextblock
      if (node.textContent.trim().length === 0) return false

      let id = getId(node)
      const count = (counts.get(id) ?? 0) + 1
      counts.set(id, count)
      if (count > 1) id += `-#${count}`
      ids.set(pos, id)

      const to = pos + node.nodeSize
      const deco = old.get(pos)
      if (deco?.to === to && deco.spec.id === id) old.delete(pos)
      else added.push(Decoration.node(pos, to, { id }, { id }))
      return false
    })

    const decorations = previous.remove([...old.values()]).add(doc, added)
    return { ids, decorations }
  }

  return new Plugin<HeadingIdState>({
    key: headingIdPluginKey,
    // The `outline` macro of `@milkdown/utils` reads this property.
    headingIds: getHeadingIds,
    state: {
      init: (_, { doc }) => compute(doc, DecorationSet.empty),
      apply: (tr, value) =>
        tr.docChanged
          ? compute(tr.doc, value.decorations.map(tr.mapping, tr.doc))
          : value,
    },
    props: {
      decorations: (state) => headingIdPluginKey.getState(state)?.decorations,
    },
  })
})

withMeta(syncHeadingIdPlugin, {
  displayName: 'Prose<syncHeadingIdPlugin>',
  group: 'Heading',
})
