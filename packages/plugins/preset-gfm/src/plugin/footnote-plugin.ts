import type { Node, NodeType, Schema } from '@milkdown/prose/model'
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
  referenceType: NodeType | undefined,
  definitionType: NodeType | undefined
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
  const referenced = new Set(references.map(({ key }) => key))
  const orphans = new Set([...referenced].filter((key) => !defined.has(key)))
  const unreferenced = new Set(
    [...defined].filter((key) => !referenced.has(key))
  )

  const decorations = [
    ...references
      .filter(({ key }) => orphans.has(key))
      .map(({ pos, size }) =>
        Decoration.node(pos, pos + size, { 'data-footnote-orphan': 'true' })
      ),
    ...definitions
      .filter(({ key }) => unreferenced.has(key))
      .map(({ pos, size }) =>
        Decoration.node(pos, pos + size, {
          'data-footnote-unreferenced': 'true',
        })
      ),
  ]

  return {
    footnotes: { orphans, unreferenced },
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

/// A prosemirror plugin that finds the footnotes that are not complete.
/// It does not change the document.
///
/// The plugin sets these attributes on the DOM of a reference and of a
/// definition, for the host to style:
///
/// - `data-footnote-orphan="true"`: on a reference without a definition.
/// - `data-footnote-unreferenced="true"`: on a definition without a
///   reference.
///
/// Read the same data with [getFootnoteState](#getfootnotestate).
export const footnotePlugin = $prose(() => {
  // The schema can be without the footnote nodes: the preset is made of
  // parts, and an editor can use this plugin without them. The plugin
  // then finds nothing.
  const init = (doc: Node, schema: Schema) =>
    build(
      doc,
      schema.nodes[footnoteReferenceSchema.id],
      schema.nodes[footnoteDefinitionSchema.id]
    )

  return new Plugin<PluginState>({
    key: footnoteKeyOf,
    state: {
      init: (_config, state) => init(state.doc, state.schema),
      apply: (tr, value, _oldState, state) =>
        tr.docChanged ? init(tr.doc, state.schema) : value,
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
