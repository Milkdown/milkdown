import type { Node, NodeType } from '@milkdown/prose/model'

import { findParentNodeType } from '@milkdown/prose'
import {
  type EditorState,
  NodeSelection,
  Selection,
  TextSelection,
} from '@milkdown/prose/state'
import { $command } from '@milkdown/utils'

import { withMeta } from '../../__internal__'
import { footnoteDefinitionSchema } from './definition'
import { footnoteReferenceSchema } from './reference'
import {
  appendFootnoteDefinition,
  findFootnoteDefinitions,
  findFootnoteReferences,
  footnoteKey,
  isFootnoteLabel,
  nextFootnoteLabel,
} from './utils'

/// A command that inserts a footnote at the end of the selection. It
/// keeps the selected text.
///
/// The payload is the label of the footnote. Without a payload, the label
/// is the first number that no footnote has.
///
/// - When the label has no definition, the command adds an empty
///   definition and moves the cursor into it. See the input rule of the
///   reference for the position of the definition.
/// - When the label has a definition, the cursor goes after the new
///   reference.
///
/// The command does nothing, and returns `false`:
///
/// - When the selection is in a block that cannot have a reference, such
///   as a code block.
/// - When the payload cannot be a label in markdown: a label has no
///   whitespace and no bracket, and it has 1 to 999 characters.
export const insertFootnoteCommand = $command(
  'InsertFootnote',
  (ctx) => (label?: string) => (state, dispatch) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)

    const { $to } = state.selection
    const index = $to.index()
    if (
      !$to.parent.inlineContent ||
      !$to.parent.canReplaceWith(index, index, referenceType)
    )
      return false
    if (label != null && !isFootnoteLabel(label)) return false

    if (!dispatch) return true

    const name =
      label ?? nextFootnoteLabel(state.doc, referenceType, definitionType)
    const tr = state.tr.insert($to.pos, referenceType.create({ label: name }))

    if (findFootnoteDefinitions(tr.doc, definitionType, name).length > 0) {
      tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1))
    } else {
      const pos = appendFootnoteDefinition(tr, definitionType, name)
      tr.setSelection(Selection.near(tr.doc.resolve(pos + 1), 1))
    }

    dispatch(tr.scrollIntoView())
    return true
  }
)

withMeta(insertFootnoteCommand, {
  displayName: 'Command<insertFootnoteCommand>',
  group: 'Footnote',
})

// The label of the reference at the selection: the selected reference,
// or the reference directly before the cursor.
function referenceLabelAt(
  state: EditorState,
  type: NodeType
): string | undefined {
  const { selection } = state
  const node =
    selection instanceof NodeSelection
      ? selection.node
      : selection.empty
        ? selection.$from.nodeBefore
        : null
  return node?.type === type ? String(node.attrs.label) : undefined
}

/// A command that moves the cursor to the end of the definition of a
/// footnote.
///
/// The payload is the label of the footnote. Without a payload, it is the
/// label of the selected reference, or of the reference directly before
/// the cursor.
///
/// The command does nothing, and returns `false`, when the label has no
/// definition, or when the definition has no content of its own. Without
/// a payload, it also does so when there is no such reference. With a
/// payload, the label needs no reference.
export const goToFootnoteDefinitionCommand = $command(
  'GoToFootnoteDefinition',
  (ctx) => (label?: string) => (state, dispatch) => {
    const name =
      label ?? referenceLabelAt(state, footnoteReferenceSchema.type(ctx))
    if (name == null) return false

    const definitionType = footnoteDefinitionSchema.type(ctx)
    const [definition] = findFootnoteDefinitions(
      state.doc,
      definitionType,
      name
    )
    if (!definition) return false

    // After the last block with text, or without content, that is not in
    // a definition in this one, so that the cursor stays in the content
    // of this footnote. The selection is then found backward: the end of
    // the text of that block, or the block when it has no text.
    let end: number | undefined
    definition.node.descendants((child, offset) => {
      if (child.type === definitionType) return false
      if (!child.isTextblock && !child.isLeaf) return true
      end = definition.pos + 1 + offset + child.nodeSize
      return false
    })
    // The definition has only definitions in it.
    if (end == null) return false
    dispatch?.(
      state.tr
        .setSelection(Selection.near(state.doc.resolve(end), -1))
        .scrollIntoView()
    )
    return true
  }
)

withMeta(goToFootnoteDefinitionCommand, {
  displayName: 'Command<goToFootnoteDefinitionCommand>',
  group: 'Footnote',
})

/// A command that moves the cursor after the first reference to a
/// footnote.
///
/// The payload is the label of the footnote. Without a payload, it is the
/// label of the definition around the selection.
///
/// The command does nothing, and returns `false`, when the label has no
/// reference. Without a payload, it also does so when the selection is
/// in no definition. With a payload, the selection can be anywhere.
export const goToFootnoteReferenceCommand = $command(
  'GoToFootnoteReference',
  (ctx) => (label?: string) => (state, dispatch) => {
    const name =
      label ??
      findParentNodeType(
        state.selection.$from,
        footnoteDefinitionSchema.type(ctx)
      )?.node.attrs.label
    if (name == null) return false

    const [reference] = findFootnoteReferences(
      state.doc,
      footnoteReferenceSchema.type(ctx),
      String(name)
    )
    if (!reference) return false

    const after = reference.pos + reference.node.nodeSize
    dispatch?.(
      state.tr
        .setSelection(TextSelection.create(state.doc, after))
        .scrollIntoView()
    )
    return true
  }
)

withMeta(goToFootnoteReferenceCommand, {
  displayName: 'Command<goToFootnoteReferenceCommand>',
  group: 'Footnote',
})

/// A command that adds an empty definition for a reference that has none,
/// and moves the cursor into the definition.
///
/// The payload is the label of the footnote. Without a payload, it is the
/// label of the selected reference, or of the reference directly before
/// the cursor.
///
/// The command does nothing, and returns `false`, when there is no such
/// reference, when the label has a definition, or when the label cannot
/// be a label in markdown.
export const addFootnoteDefinitionCommand = $command(
  'AddFootnoteDefinition',
  (ctx) => (label?: string) => (state, dispatch) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)
    const name = label ?? referenceLabelAt(state, referenceType)
    if (!name || !isFootnoteLabel(name)) return false
    if (findFootnoteReferences(state.doc, referenceType, name).length === 0)
      return false
    if (findFootnoteDefinitions(state.doc, definitionType, name).length > 0)
      return false

    if (dispatch) {
      const tr = state.tr
      const pos = appendFootnoteDefinition(tr, definitionType, name)
      tr.setSelection(Selection.near(tr.doc.resolve(pos + 1), 1))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
)

withMeta(addFootnoteDefinitionCommand, {
  displayName: 'Command<addFootnoteDefinitionCommand>',
  group: 'Footnote',
})

/// A command that removes the definitions that have no reference.
///
/// The payload is the label of one footnote. Without a payload, the
/// command removes every definition without a reference.
///
/// The command does nothing, and returns `false`, when there is no such
/// definition. A document always keeps one block: when the definitions
/// are all of its blocks, an empty paragraph takes their place.
///
/// A definition can be in another definition. When the command removes
/// the outer one, an inner definition that it does not remove takes the
/// place of the outer one.
export const removeUnreferencedFootnotesCommand = $command(
  'RemoveUnreferencedFootnotes',
  (ctx) => (label?: string) => (state, dispatch) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)

    const definitions: { pos: number; size: number; key: string }[] = []
    // The number of references to each footnote.
    const counts = new Map<string, number>()
    // The references that each footnote has directly in its definitions,
    // and not in a definition in them. They go away with the definition.
    const owned = new Map<string, string[]>()
    // The definitions around the node that `descendants` is at.
    const open: { end: number; key: string }[] = []
    state.doc.descendants((node, pos) => {
      if (node.type !== referenceType && node.type !== definitionType) return
      while (open.length > 0 && open[open.length - 1]!.end <= pos) open.pop()
      const key = footnoteKey(node.attrs.label)
      if (node.type === definitionType) {
        definitions.push({ pos, size: node.nodeSize, key })
        open.push({ end: pos + node.nodeSize, key })
        return
      }
      counts.set(key, (counts.get(key) ?? 0) + 1)
      const owner = open[open.length - 1]?.key
      if (owner == null) return
      const list = owned.get(owner)
      if (list) list.push(key)
      else owned.set(owner, [key])
    })

    // A reference that goes away with its definition does not count. So
    // the removal of one definition can make one more definition a
    // target. A definition that stays keeps its references, also when it
    // is in a definition that goes away.
    const only = label == null ? null : footnoteKey(label)
    const targetKeys = new Set<string>()
    const queue = [...new Set(definitions.map(({ key }) => key))].filter(
      (key) => !counts.get(key) && (only == null || key === only)
    )
    for (let key = queue.pop(); key != null; key = queue.pop()) {
      if (targetKeys.has(key)) continue
      targetKeys.add(key)
      if (only != null) continue
      for (const referenced of owned.get(key) ?? []) {
        const count = (counts.get(referenced) ?? 0) - 1
        counts.set(referenced, count)
        if (count === 0) queue.push(referenced)
      }
    }
    const isTarget = (key: string) => targetKeys.has(key)
    const targets = definitions.filter(({ key }) => isTarget(key))
    if (targets.length === 0) return false

    if (dispatch) {
      const tr = state.tr
      // From the end, so that the positions before stay correct, and a
      // definition in a definition is done before its parent.
      for (const { pos, size } of targets.reverse()) {
        const from = tr.mapping.map(pos, 1)
        const to = tr.mapping.map(pos + size, -1)
        if (to <= from) continue

        // The definitions in this one that stay in the document.
        const kept: Node[] = []
        tr.doc.nodeAt(from)?.descendants((child) => {
          if (child.type !== definitionType) return true
          if (isTarget(footnoteKey(child.attrs.label))) return true
          kept.push(child)
          return false
        })
        if (kept.length > 0) {
          tr.replaceWith(from, to, kept)
          continue
        }

        const { parent } = tr.doc.resolve(from)
        const filler =
          parent.childCount === 1
            ? parent.type.contentMatch.defaultType?.createAndFill()
            : null
        if (filler) tr.replaceWith(from, to, filler)
        else tr.delete(from, to)
      }
      dispatch(tr)
    }
    return true
  }
)

withMeta(removeUnreferencedFootnotesCommand, {
  displayName: 'Command<removeUnreferencedFootnotesCommand>',
  group: 'Footnote',
})

/// A command that sets the label of each footnote to its number, so that
/// the markdown has the labels `1`, `2`, `3` in the order of the first
/// references. Run it before a save, for a host that wants this form.
///
/// - A footnote with a reference and a definition gets its number.
/// - A definition without a reference, and then a reference without a
///   definition, get the numbers after those, in document order.
///
/// The command does nothing, and returns `false`, when every label is its
/// number already.
export const renumberFootnotesCommand = $command(
  'RenumberFootnotes',
  (ctx) => () => (state, dispatch) => {
    const referenceType = footnoteReferenceSchema.type(ctx)
    const definitionType = footnoteDefinitionSchema.type(ctx)

    const references: { pos: number; key: string; label: string }[] = []
    const definitions: { pos: number; key: string; label: string }[] = []
    state.doc.descendants((node, pos) => {
      const found =
        node.type === referenceType
          ? references
          : node.type === definitionType
            ? definitions
            : null
      const label = String(node.attrs.label)
      found?.push({ pos, key: footnoteKey(label), label })
    })

    const defined = new Set(definitions.map(({ key }) => key))
    const labels = new Map<string, string>()
    const take = (key: string) => {
      if (!labels.has(key)) labels.set(key, String(labels.size + 1))
    }
    for (const { key } of references) if (defined.has(key)) take(key)
    for (const { key } of definitions) take(key)
    for (const { key } of references) take(key)

    const changes = [...references, ...definitions].filter(
      ({ key, label }) => labels.get(key) !== label
    )
    if (changes.length === 0) return false

    if (dispatch) {
      const tr = state.tr
      // An attribute does not move a position.
      for (const { pos, key } of changes)
        tr.setNodeAttribute(pos, 'label', labels.get(key))
      dispatch(tr)
    }
    return true
  }
)

withMeta(renumberFootnotesCommand, {
  displayName: 'Command<renumberFootnotesCommand>',
  group: 'Footnote',
})
