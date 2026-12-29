import type { Ctx } from '@milkdown/ctx'
import type { Node, Schema } from '@milkdown/prose/model'

import { parserCtx, schemaCtx, serializerCtx } from '@milkdown/core'
import {
  prosemirrorToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror'
import {
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  XmlElement,
  type XmlFragment,
  XmlText,
} from 'yjs'

/// Read the markdown of a shared document. `select` gives the fragment to
/// read, from the document that it gets. By default it is the
/// `prosemirror` fragment, which `bindDoc` of the collab service uses.
///
/// It reads a copy, so the shared document does not change. The copy does
/// not have the content of subdocuments. To read a subdocument, give it as
/// `doc`.
///
/// Use the same schema as the editors of the document. The markdown does
/// not have a node that the schema does not have, and not the text next to
/// a mark that the schema does not have.
///
/// It does not need the `collab` plugin. It also works on an editor that
/// is created with `enableView(false)`, for example on a server.
///
/// ```typescript
/// const markdown = editor.action(docToMarkdown(doc))
/// ```
export function docToMarkdown(
  doc: Doc,
  select: (doc: Doc) => XmlFragment = (doc) => doc.getXmlFragment('prosemirror')
) {
  return (ctx: Ctx): string => {
    // A read of `y-prosemirror` deletes each node that the schema does not
    // have from the document that it reads.
    const copy = new Doc()
    try {
      applyUpdate(copy, encodeStateAsUpdate(doc))
      const fragment = select(copy)
      if (fragment.doc !== copy)
        throw new TypeError(
          'docToMarkdown: select must return a fragment of the document that it gets.'
        )
      const node = yXmlFragmentToProseMirrorRootNode(
        fragment,
        ctx.get(schemaCtx)
      )
      return ctx.get(serializerCtx)(node)
    } finally {
      copy.destroy()
    }
  }
}

/// Replace the content of a fragment with the document of the markdown, in
/// one Yjs transaction. The transaction has no origin.
///
/// Use it to make a new shared document, or to overwrite a document on
/// purpose. Do not use it each time that a document loads: two peers that
/// do this give the document its content two times.
///
/// It does not need the `collab` plugin. It also works on an editor that
/// is created with `enableView(false)`, for example on a server.
///
/// ```typescript
/// editor.action(markdownToFragment('# Title', doc.getXmlFragment('prosemirror')))
/// ```
export function markdownToFragment(markdown: string, fragment: XmlFragment) {
  return (ctx: Ctx): void => {
    fillFragment(ctx.get(parserCtx)(markdown), fragment)
  }
}

/// Replace the content of a fragment with the content of `node`, in one
/// Yjs transaction when the fragment is in a document.
export function fillFragment(node: Node, fragment: XmlFragment): void {
  // An element is a fragment too. `y-prosemirror` throws when its name is
  // not the name of the node. Check it before the old content goes.
  if (fragment instanceof XmlElement && fragment.nodeName !== node.type.name)
    throw new TypeError(
      `Cannot put the content of a "${node.type.name}" node in a "${fragment.nodeName}" element. Use a fragment.`
    )
  // `prosemirrorToYXmlFragment` expects an empty fragment, so remove the
  // old content first in the same transaction.
  const fill = () => {
    fragment.delete(0, fragment.length)
    prosemirrorToYXmlFragment(node, fragment)
  }
  if (fragment.doc) fragment.doc.transact(fill)
  else fill()
}

// `y-prosemirror` adds a hash to the name of a mark that can overlap with
// itself.
const hashedMarkName = /(.*)(--[a-zA-Z0-9+/=]{8})$/

/// The names of the nodes and the marks in the fragment that the schema
/// does not have, in the order of the document.
export function unknownNamesIn(
  fragment: XmlFragment,
  schema: Schema
): string[] {
  const names = new Set<string>()
  const visit = (parent: XmlFragment) => {
    for (const child of parent.toArray()) {
      if (child instanceof XmlElement) {
        if (!schema.nodes[child.nodeName]) names.add(child.nodeName)
        visit(child)
      } else if (child instanceof XmlText) {
        for (const { attributes } of child.toDelta() as {
          attributes?: Record<string, unknown>
        }[])
          for (const attr of Object.keys(attributes ?? {})) {
            const mark = hashedMarkName.exec(attr)?.[1] ?? attr
            if (!schema.marks[mark]) names.add(mark)
          }
      }
    }
  }
  // A fragment that is not in a document has no content to read.
  if (fragment.doc) visit(fragment)
  return [...names]
}
