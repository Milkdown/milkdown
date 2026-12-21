import type { Node, NodeType } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

// The largest number of characters that markdown reads as one label.
const footnoteLabelMaxLength = 999

// The name of the reference node. The schema of the reference is not
// imported here, because it is a plugin and this file has no context.
const footnoteReferenceId = 'footnote_reference'

/// The characters of a footnote label, as a part of a regular expression.
/// A label has no whitespace and no bracket, and markdown reads a label
/// of 999 characters at most. U+FFFC is the text of an inline node
/// without content, so it is not a part of a label.
export const footnoteLabelPattern = `[^\\s[\\]\\uFFFC]{1,${footnoteLabelMaxLength}}`

const footnoteLabel = new RegExp(`^${footnoteLabelPattern}$`)

/// @internal
/// Whether markdown can write `label` and read it again as the label of
/// a footnote.
export function isFootnoteLabel(label: unknown): label is string {
  return typeof label === 'string' && footnoteLabel.test(label)
}

/// The key that connects a reference to its definition. Markdown compares
/// the labels without their case.
///
/// The key is in lower case. It goes through upper case first, as
/// markdown does, so that `ß` and `SS` have the same key.
export function footnoteKey(label: unknown): string {
  return String(label ?? '')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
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
/// The number after the largest number in `labels`, or `1`. A label that
/// is not a number is ignored.
///
/// The numbers are strings of digits, because a label can be a number
/// that is too large for `Number`.
///
/// When that number is too long for a label, the result is the smallest
/// number that is not in `labels`.
export function nextNumericLabel(labels: Iterable<string>): string {
  const numbers = new Set<string>()
  let max = '0'
  for (const label of labels) {
    if (!/^\d+$/.test(label)) continue
    const value = label.replace(/^0+(?=\d)/, '')
    numbers.add(value)
    if (
      value.length > max.length ||
      (value.length === max.length && value > max)
    )
      max = value
  }

  // Add one: the digits 9 at the end become 0, and the digit before them
  // goes up.
  let nines = 0
  while (nines < max.length && max[max.length - 1 - nines] === '9') nines += 1
  const head = max.slice(0, max.length - nines)
  const last = head.length > 0 ? Number(head[head.length - 1]) + 1 : 1
  const next = head.slice(0, -1) + String(last) + '0'.repeat(nines)
  if (next.length <= footnoteLabelMaxLength) return next

  let free = 1
  while (numbers.has(String(free))) free += 1
  return String(free)
}

/// @internal
/// The first numeric label that no reference and no definition has: the
/// largest numeric label plus one.
export function nextFootnoteLabel(
  doc: Node,
  referenceType: NodeType,
  definitionType: NodeType
): string {
  const labels: string[] = []
  doc.descendants((node) => {
    if (node.type === referenceType || node.type === definitionType)
      labels.push(String(node.attrs.label))
  })
  return nextNumericLabel(labels)
}

/// @internal
/// Add an empty definition of `label` to the document of `tr`, and return
/// its position.
///
/// The definitions at the top level stay together and in the order of
/// the first references to their footnotes:
///
/// - The definition goes before the first definition at the top level
///   whose footnote has its first reference after the one of `label`.
/// - Without such a definition, it goes after the last definition at the
///   top level.
/// - Without a definition at the top level, it goes to the end of the
///   document. An empty paragraph at the end stays the last block.
///
/// A definition that is in the document already does not move.
export function appendFootnoteDefinition(
  tr: Transaction,
  type: NodeType,
  label: string
): number {
  const { doc } = tr
  let pos = doc.content.size

  // The footnotes in the order of their first reference.
  const order: string[] = []
  const referenceType = type.schema.nodes[footnoteReferenceId]
  doc.descendants((node) => {
    if (node.type !== referenceType) return
    const key = footnoteKey(node.attrs.label)
    if (!order.includes(key)) order.push(key)
  })
  const rank = order.indexOf(footnoteKey(label))

  let nextDefinitionStart: number | undefined
  let lastDefinitionEnd: number | undefined
  doc.forEach((node, offset) => {
    if (node.type !== type) return
    lastDefinitionEnd = offset + node.nodeSize
    if (
      nextDefinitionStart == null &&
      rank >= 0 &&
      order.indexOf(footnoteKey(node.attrs.label)) > rank
    )
      nextDefinitionStart = offset
  })

  if (nextDefinitionStart != null) {
    pos = nextDefinitionStart
  } else if (lastDefinitionEnd != null) {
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

/// @internal
/// Find the references to `label`, in document order.
export function findFootnoteReferences(
  doc: Node,
  type: NodeType,
  label: string
): FoundDefinition[] {
  const key = footnoteKey(label)
  const found: FoundDefinition[] = []
  doc.descendants((node, pos) => {
    if (node.type === type && footnoteKey(node.attrs.label) === key)
      found.push({ node, pos })
  })
  return found
}
