import type { Ctx } from '@milkdown/kit/ctx'
import type { Selection } from '@milkdown/kit/prose/state'

import { schemaCtx } from '@milkdown/kit/core'
import { NodeSelection } from '@milkdown/kit/prose/state'

export function isInCodeBlock(selection: Selection) {
  const type = selection.$from.parent.type
  return type.name === 'code_block'
}

/// Whether the selection starts in the frontmatter, or is a node
/// selection of the frontmatter. The node is found by its name, so this
/// works without the frontmatter feature too.
export function isInFrontmatter(selection: Selection) {
  const node =
    selection instanceof NodeSelection ? selection.node : selection.$from.parent
  return node.type.name === 'frontmatter'
}

/// Whether the range of the selection covers a part of the frontmatter,
/// such as after select-all. The node is found by its name, so this works
/// without the frontmatter feature too.
export function touchesFrontmatter(selection: Selection) {
  const first = selection.$from.doc.firstChild
  return first?.type.name === 'frontmatter' && selection.from < first.nodeSize
}

export function isInList(selection: Selection) {
  const type = selection.$from.node(selection.$from.depth - 1)?.type
  return type?.name === 'list_item'
}

/// Whether the schema of the editor has the node or the mark of a schema
/// plugin, as in `inSchema(ctx, headingSchema)`. It has not when the
/// format is excluded from the editor.
export function inSchema(ctx: Ctx, { id }: { id: string }) {
  const { nodes, marks } = ctx.get(schemaCtx)
  return Boolean(nodes[id] ?? marks[id])
}

type Group = { key: string; items: unknown[] }

/// Take out the groups that the editor left with no item: all of their
/// items are of formats that are excluded, or of features that are off.
/// Call it before the host changes the groups. The function it gives back
/// then takes those groups out, unless the host gave them an item. A group
/// that the host emptied stays.
export function dropEmptyGroups(before: Group[]) {
  const empty = new Set(
    before.filter((group) => group.items.length === 0).map(({ key }) => key)
  )
  return <T extends Group>(groups: T[]) =>
    groups.filter((group) => group.items.length > 0 || !empty.has(group.key))
}
