import type { DOMOutputSpec, Node, Schema } from '../../model'

import { DOMSerializer } from '../../model'

/// A function that a node spec can have as `finishDOM`. It gets the DOM of
/// the node after the content of the node is in it, and can change it.
/// Use it to show in the HTML what the document does not store in each
/// child, such as the alignment of a table column.
export type FinishDOM = (dom: HTMLElement, node: Node) => void

/// Create a DOM serializer for HTML that leaves the editor, or that shows
/// a document outside the editor view. It is the serializer of the schema,
/// and it also calls the `finishDOM` of the node specs. The editor view
/// does not call `finishDOM`. A plugin shows the same with decorations.
export function createDOMSerializer(schema: Schema): DOMSerializer {
  const nodes = DOMSerializer.nodesFromSchema(schema)
  const serializer = new DOMSerializer(
    nodes,
    DOMSerializer.marksFromSchema(schema)
  )

  for (const [name, type] of Object.entries(schema.nodes)) {
    const finishDOM = type.spec.finishDOM as FinishDOM | undefined
    const toDOM = nodes[name]
    if (!finishDOM || !toDOM) continue

    nodes[name] = (node): DOMOutputSpec => {
      const { dom, contentDOM } = DOMSerializer.renderSpec(
        document,
        toDOM(node)
      )
      if (contentDOM) serializer.serializeFragment(node.content, {}, contentDOM)
      finishDOM(dom as HTMLElement, node)
      // Without a `contentDOM`, the serializer does not add the content again.
      return { dom }
    }
  }

  return serializer
}
