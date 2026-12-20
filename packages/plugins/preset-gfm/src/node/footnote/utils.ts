import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

/// The characters of a footnote label, as a part of a regular expression.
/// A label has no whitespace and no bracket.
export const footnoteLabelPattern = '[^\\s[\\]^]+'

/// The key that connects a reference to its definition. Markdown compares
/// the labels without their case.
export function footnoteKey(label: unknown): string {
  return String(label ?? '').toLowerCase()
}

/// @internal
/// A footnote definition in a document, with its position.
export interface FoundDefinition {
  node: Node
  pos: number
}

/// @internal
/// Find the definitions of `label`, in document order.
export function findFootnoteDefinitions(
  doc: Node,
  type: NodeType,
  label: string
): FoundDefinition[] {
  const key = footnoteKey(label)
  const found: FoundDefinition[] = []
  doc.descendants((node, pos) => {
    if (node.type === type && footnoteKey(node.attrs.label) === key)
      found.push({ node, pos })
    // A definition is a block, so there is none in a text block.
    return !node.isTextblock
  })
  return found
}

/// @internal
/// Whether a definition has no content: one empty text block.
export function isEmptyFootnoteDefinition(node: Node): boolean {
  return (
    node.childCount === 1 &&
    node.firstChild!.isTextblock &&
    node.firstChild!.content.size === 0
  )
}

/// @internal
/// The first numeric label that no reference and no definition has: the
/// largest numeric label plus one.
export function nextFootnoteLabel(
  doc: Node,
  referenceType: NodeType,
  definitionType: NodeType
): string {
  let max = 0
  doc.descendants((node) => {
    if (node.type !== referenceType && node.type !== definitionType) return
    const label = String(node.attrs.label)
    if (!/^\d+$/.test(label)) return
    const value = Number(label)
    if (Number.isSafeInteger(value)) max = Math.max(max, value)
  })
  return String(max + 1)
}

/// @internal
/// Add an empty definition of `label` to the document of `tr`, and return
/// its position.
///
/// The definition goes after the last definition at the top level, so
/// that the definitions stay together. Without one, it goes to the end of
/// the document. An empty paragraph at the end stays the last block.
export function appendFootnoteDefinition(
  tr: Transaction,
  type: NodeType,
  label: string
): number {
  const { doc } = tr
  let pos = doc.content.size

  let lastDefinitionEnd: number | undefined
  doc.forEach((node, offset) => {
    if (node.type === type) lastDefinitionEnd = offset + node.nodeSize
  })

  if (lastDefinitionEnd != null) {
    pos = lastDefinitionEnd
  } else {
    const last = doc.lastChild
    if (
      last &&
      doc.childCount > 1 &&
      last.type.name === 'paragraph' &&
      last.content.size === 0
    )
      pos -= last.nodeSize
  }

  tr.insert(pos, type.createAndFill({ label })!)
  return pos
}
