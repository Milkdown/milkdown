import type { Node, NodeType } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { Fragment, Slice } from '@milkdown/prose/model'
import { $pasteRule } from '@milkdown/utils'

import { withMeta } from '../../__internal__'
import { footnoteDefinitionSchema } from './definition'
import { footnoteReferenceSchema } from './reference'
import { footnoteKey, isFootnoteLabel, nextNumericLabel } from './utils'

// How deep a fragment can be open at its start or at its end.
function openDepth(fragment: Fragment, atStart: boolean): number {
  let depth = 0
  let node = atStart ? fragment.firstChild : fragment.lastChild
  while (node && !node.isLeaf) {
    depth += 1
    if (node.isTextblock) break
    node = atStart ? node.firstChild : node.lastChild
  }
  return depth
}

// A label that is not taken. A number gives the next free number, and
// another label gets a number at its end. When that label is too long for
// markdown, the result is a free number.
function freeLabel(label: string, taken: Set<string>): string {
  if (/^\d+$/.test(label)) return nextNumericLabel(taken)
  let index = 2
  while (taken.has(footnoteKey(`${label}-${index}`))) index += 1
  const next = `${label}-${index}`
  return isFootnoteLabel(next) ? next : nextNumericLabel(taken)
}

// The nodes that are open at the start or at the end of a slice. Such a
// node is a part of the place that the content was copied from. It is not
// a node that was copied in full.
function openNodes(slice: Slice): Set<Node> {
  const open = new Set<Node>()
  let node = slice.content.firstChild
  for (let depth = 0; node && depth < slice.openStart; depth++) {
    open.add(node)
    node = node.firstChild
  }
  node = slice.content.lastChild
  for (let depth = 0; node && depth < slice.openEnd; depth++) {
    open.add(node)
    node = node.lastChild
  }
  return open
}

// prosemirror-view keeps an optional `node` on `view.dragging`: the
// selection of the node that is dragged. The published types do not have
// it.
type Dragging = NonNullable<EditorView['dragging']> & {
  node?: { from: number; to: number }
}

// The range that the paste or the drop removes from the document. A drop
// that copies removes nothing.
function removedRange(view: EditorView): { from: number; to: number } | null {
  const dragging: Dragging | null = view.dragging
  if (!dragging) return view.state.selection
  if (!dragging.move) return null
  return dragging.node ?? view.state.selection
}

// Map each node of a fragment. A node that `fn` gives `null` for is left
// out. A node of the type `filled` always keeps content: when all its
// content is left out, it gets the content that its type needs. Another
// node whose content is fully left out is left out too.
function mapFragment(
  fragment: Fragment,
  fn: (node: Node) => Node | null,
  filled: NodeType
): Fragment {
  const nodes: Node[] = []
  fragment.forEach((child) => {
    const mapped = fn(child)
    if (!mapped) return
    if (mapped.isLeaf || mapped.isText) {
      nodes.push(mapped)
      return
    }
    const content = mapFragment(mapped.content, fn, filled)
    if (content.size > 0 || mapped.content.size === 0) {
      nodes.push(mapped.copy(content))
      return
    }
    // A definition whose only block was a definition that is left out
    // stays, because a reference can point to it.
    const empty =
      mapped.type === filled ? mapped.type.createAndFill(mapped.attrs) : null
    if (empty) nodes.push(empty)
  })
  return Fragment.fromArray(nodes)
}

function isFootnote(node: Node, types: readonly NodeType[]) {
  return types.includes(node.type)
}

/// A paste rule for a footnote whose label is taken. Two documents can
/// use the same label, such as `1`, for different footnotes.
///
/// When the pasted content has a definition, and the document has a
/// definition with the same label:
///
/// - With the same content, the pasted definition is left out. The pasted
///   references then point to the definition of the document.
/// - With other content, the pasted definition and the pasted references
///   to it get a label that is not taken. A number becomes the next free
///   number, and another label gets a number at its end, as in `note-2`.
///
/// A pasted definition with the same content is still another footnote
/// when it has a reference to a footnote that gets a new label. It gets a
/// new label too.
///
/// A pasted reference without a pasted definition stays as it is. So a
/// paragraph that is cut and pasted keeps its footnotes. Text that is
/// copied from a definition is not a pasted definition.
///
/// Markdown uses the first definition of a label, so a later pasted
/// definition with the same label is left out.
export const footnotePasteRule = $pasteRule((ctx) => ({
  run: (slice, view) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)
    const types = [referenceType, definitionType]

    // A definition that is open is not a pasted footnote: it is around
    // text that was copied from a definition.
    const open = openNodes(slice)
    const pasted = new Map<string, Node>()
    const referenced = new Set<string>()
    let repeated = false
    slice.content.descendants((node) => {
      const key = footnoteKey(node.attrs.label)
      if (node.type === referenceType) referenced.add(key)
      else if (node.type === definitionType && !open.has(node)) {
        if (pasted.has(key)) repeated = true
        else pasted.set(key, node)
      }
    })
    if (pasted.size === 0) return slice

    // A footnote that the paste or the drop removes does not count. A
    // pasted reference keeps its label, so that label is taken too.
    const removed = removedRange(view)
    const taken = new Set<string>([...pasted.keys(), ...referenced])
    const existing = new Map<string, Node>()
    const edited = new Set<string>()
    view.state.doc.descendants((node, pos) => {
      if (!isFootnote(node, types)) return
      if (removed && pos >= removed.from && pos + node.nodeSize <= removed.to)
        return
      const key = footnoteKey(node.attrs.label)
      taken.add(key)
      if (node.type !== definitionType || existing.has(key)) return
      existing.set(key, node)
      // The paste changes this definition: it removes a part of it, or
      // it puts content in it. So its content is not known.
      if (removed && pos < removed.to && pos + node.nodeSize > removed.from)
        edited.add(key)
    })

    // The pasted definitions that need a new label: the ones whose
    // content is not the content of the definition in the document.
    const conflicts = new Set<string>()
    const same = new Set<string>()
    for (const [key, node] of pasted) {
      const other = existing.get(key)
      if (!other) continue
      if (!edited.has(key) && other.content.eq(node.content)) same.add(key)
      else conflicts.add(key)
    }
    // A definition with the same content is not the same footnote when
    // it has a reference to a footnote that gets a new label. It also
    // stays when such a footnote is in it, because that footnote must not
    // go away with it.
    for (let changed = true; changed;) {
      changed = false
      for (const key of same) {
        let refers = false
        pasted.get(key)!.descendants((node) => {
          if (isFootnote(node, types))
            refers ||= conflicts.has(footnoteKey(node.attrs.label))
        })
        if (!refers) continue
        same.delete(key)
        conflicts.add(key)
        changed = true
      }
    }

    const dropped = same
    const renamed = new Map<string, string>()
    for (const key of pasted.keys()) {
      if (!conflicts.has(key)) continue
      const label = freeLabel(String(pasted.get(key)!.attrs.label), taken)
      taken.add(footnoteKey(label))
      renamed.set(key, label)
    }
    if (dropped.size === 0 && renamed.size === 0 && !repeated) return slice

    const content = mapFragment(
      slice.content,
      (node) => {
        if (!isFootnote(node, types) || open.has(node)) return node
        const key = footnoteKey(node.attrs.label)
        if (node.type === definitionType) {
          if (dropped.has(key)) return null
          // Markdown uses the first definition of a label. A later one in
          // the pasted content was not shown at its source, and it is left
          // out.
          if (pasted.get(key) !== node) return null
        }
        const label = renamed.get(key)
        if (label == null) return node
        return node.type.create(
          { ...node.attrs, label },
          node.content,
          node.marks
        )
      },
      definitionType
    )

    // A definition that is left out can be the open end of the slice.
    return new Slice(
      content,
      Math.min(slice.openStart, openDepth(content, true)),
      Math.min(slice.openEnd, openDepth(content, false))
    )
  },
}))

withMeta(footnotePasteRule, {
  displayName: 'PasteRule<footnote>',
  group: 'Footnote',
})
