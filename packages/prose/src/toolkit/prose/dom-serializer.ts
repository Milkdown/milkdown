import type { DOMOutputSpec, Fragment, Node, Schema } from '../../model'

import { DOMSerializer } from '../../model'

/// A function that a node spec can have as `finishDOM`. It gets the DOM of
/// the node after the content of the node is in it, and can change it.
/// Use it to show in the HTML what the document does not store in each
/// child, such as the alignment of a table column.
export type FinishDOM = (dom: HTMLElement, node: Node) => void

type SerializeOptions = { document?: Document }

// The types of prosemirror-model leave out the last parameter. With it,
// `renderSpec` refuses an array from the attributes of the node as a DOM
// spec, which a document from outside can use for cross-site scripting.
type RenderSpec = (
  doc: Document,
  structure: DOMOutputSpec,
  xmlNS: string | null,
  blockArraysIn: Node['attrs']
) => ReturnType<typeof DOMSerializer.renderSpec>

class FinishDOMSerializer extends DOMSerializer {
  // The options of the call that runs. The functions in `nodes` do not get
  // them.
  #options: SerializeOptions = {}

  constructor(schema: Schema) {
    const nodes = DOMSerializer.nodesFromSchema(schema)
    super(nodes, DOMSerializer.marksFromSchema(schema))

    for (const [name, type] of Object.entries(schema.nodes)) {
      const finishDOM = type.spec.finishDOM as FinishDOM | undefined
      const toDOM = nodes[name]
      if (!finishDOM || !toDOM) continue

      nodes[name] = (node): DOMOutputSpec => {
        const options = this.#options
        const { dom, contentDOM } = (DOMSerializer.renderSpec as RenderSpec)(
          options.document ?? window.document,
          toDOM(node),
          null,
          node.attrs
        )
        if (contentDOM) {
          if (node.isLeaf)
            throw new RangeError('Content hole not allowed in a leaf node spec')
          this.serializeFragment(node.content, options, contentDOM)
        }
        finishDOM(dom as HTMLElement, node)
        // Without a `contentDOM`, the serializer does not add the content
        // again.
        return { dom }
      }
    }
  }

  override serializeFragment(
    fragment: Fragment,
    options: SerializeOptions = {},
    target?: HTMLElement | DocumentFragment
  ) {
    return this.#withOptions(options, () =>
      super.serializeFragment(fragment, options, target)
    )
  }

  override serializeNode(node: Node, options: SerializeOptions = {}) {
    return this.#withOptions(options, () => super.serializeNode(node, options))
  }

  #withOptions<T>(options: SerializeOptions, run: () => T): T {
    const previous = this.#options
    this.#options = options
    try {
      return run()
    } finally {
      this.#options = previous
    }
  }
}

/// Create a DOM serializer for HTML that leaves the editor, or that shows
/// a document outside the editor view. It is the serializer of the schema,
/// and it also calls the `finishDOM` of the node specs. The editor view
/// does not call `finishDOM`. A plugin shows the same with decorations.
export function createDOMSerializer(schema: Schema): DOMSerializer {
  return new FinishDOMSerializer(schema)
}
