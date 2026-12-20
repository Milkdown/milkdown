import type { Node, NodeType } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { footnoteDefinitionSchema, footnoteReferenceSchema } from '../node'
import { footnoteKey } from '../node/footnote/utils'

/// The footnotes of a document. Read it with
/// [getFootnoteState](#getfootnotestate).
///
/// A key is a label in lower case, because markdown compares the labels
/// without their case. Get the key of a label with `footnoteKey`.
export interface FootnoteState {
  /// The number of each footnote that has a reference and a definition,
  /// by key. The numbers start at 1, in the order of the first reference
  /// to each footnote.
  numbers: ReadonlyMap<string, number>
  /// The keys of the references that have no definition.
  orphans: ReadonlySet<string>
  /// The keys of the definitions that have no reference.
  unreferenced: ReadonlySet<string>
}

interface PluginState {
  footnotes: FootnoteState
  decorations: DecorationSet
}

const footnoteKeyOf = new PluginKey<PluginState>('MILKDOWN_FOOTNOTE')

function build(
  doc: Node,
  referenceType: NodeType,
  definitionType: NodeType
): PluginState {
  const references: { key: string; pos: number; size: number }[] = []
  const definitions: { key: string; pos: number; size: number }[] = []
  doc.descendants((node, pos) => {
    const found =
      node.type === referenceType
        ? references
        : node.type === definitionType
          ? definitions
          : null
    found?.push({
      key: footnoteKey(node.attrs.label),
      pos,
      size: node.nodeSize,
    })
  })

  const defined = new Set(definitions.map(({ key }) => key))
  const numbers = new Map<string, number>()
  const orphans = new Set<string>()
  for (const { key } of references) {
    if (!defined.has(key)) orphans.add(key)
    else if (!numbers.has(key)) numbers.set(key, numbers.size + 1)
  }
  const unreferenced = new Set([...defined].filter((key) => !numbers.has(key)))

  const decorations = [
    ...references.map(({ key, pos, size }) =>
      Decoration.node(
        pos,
        pos + size,
        numbers.has(key)
          ? { 'data-footnote-number': String(numbers.get(key)) }
          : { 'data-footnote-orphan': 'true' }
      )
    ),
    ...definitions.map(({ key, pos, size }) =>
      Decoration.node(
        pos,
        pos + size,
        numbers.has(key)
          ? { 'data-footnote-number': String(numbers.get(key)) }
          : { 'data-footnote-unreferenced': 'true' }
      )
    ),
  ]

  return {
    footnotes: { numbers, orphans, unreferenced },
    decorations: DecorationSet.create(doc, decorations),
  }
}

/// Read the [footnotes](#footnotestate) of a document. It is `undefined`
/// when the editor does not have `footnotePlugin`.
export function getFootnoteState(
  state: EditorState
): FootnoteState | undefined {
  return footnoteKeyOf.getState(state)?.footnotes
}

/// A prosemirror plugin that numbers the footnotes. It does not change
/// the document: a label stays as it is in markdown.
///
/// The plugin sets these attributes on the DOM of a reference and of a
/// definition, for the host to style:
///
/// - `data-footnote-number`: the number of the footnote, when it has a
///   reference and a definition.
/// - `data-footnote-orphan="true"`: on a reference without a definition.
/// - `data-footnote-unreferenced="true"`: on a definition without a
///   reference.
///
/// Read the same data with [getFootnoteState](#getfootnotestate).
export const footnotePlugin = $prose((ctx) => {
  const init = (doc: Node) =>
    build(
      doc,
      footnoteReferenceSchema.type(ctx),
      footnoteDefinitionSchema.type(ctx)
    )

  return new Plugin<PluginState>({
    key: footnoteKeyOf,
    state: {
      init: (_config, state) => init(state.doc),
      apply: (tr, value) => (tr.docChanged ? init(tr.doc) : value),
    },
    props: {
      decorations: (state) => footnoteKeyOf.getState(state)?.decorations,
    },
  })
})

withMeta(footnotePlugin, {
  displayName: 'Prose<footnotePlugin>',
  group: 'Footnote',
})
